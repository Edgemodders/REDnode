// Overlay windows: the registry, hit testing, focus, z-order and dragging.
//
// The host opens windows and marks drag handles; the plugin owns placement.
// Input arrives in reference pixels from input.cpp and is routed here:
//   - the frontmost window under the cursor whose pixel is not transparent
//     gets the event (transparent pixels click through to the window below);
//   - a press on a drag handle moves the window here, at the game's frame rate,
//     and is not sent to the page;
//   - a press on empty screen leaves interactive mode, giving input back to the game (to
//     hidden mode instead of passive when the host asks, ClickAwayHides);
//   - keys go to the focused window.
//
// Host -> plugin commands (JSON, "cmd"):
//   {"cmd":"window.open","window":1,"anchor":"top-left","x":448,"y":220,"width":1024,"height":640,"draggable":true}
//      anchor: top-left, top, top-right, left, center, right, bottom-left, bottom or
//      bottom-right. x and y are offsets from that point of the screen to the same
//      point of the window, so "bottom-right" with x -20 puts the window 20 px from the right edge.
//      "kind":"hud" makes a window that is drawn but never takes input or focus.
//      "hideWith":["menu","photo-mode","scene","main-menu","loading"] hides it while the game shows those.
//      "onHud":false shows it only in interactive mode, not during gameplay (passive mode).
//      HUD widgets are always on the HUD. Default true.
//      "layer":"tool" puts it in the tool layer: always above packages' windows, drawn
//      over them and hit-tested first; a click brings a window only to the front of its layer.
//   {"cmd":"window.hud","window":1,"onHud":true}   changes onHud ("Pin to HUD")
//   {"cmd":"window.layer","window":1,"layer":"tool"}   "tool" or "app", the packages' layer
//   {"cmd":"window.hidden","window":1,"hidden":true}   hidden: not drawn, takes no input (solo mode)
//   {"cmd":"pointer.lock","window":1}     the focused window holds the cursor in place and gets the
//                                         mouse's raw movement (mouseMove with dx, dy), as the web's
//                                         Pointer Lock does
//   {"cmd":"pointer.unlock","window":1}
//   {"cmd":"keys.lock","window":1,"escape":true}   the page asks for Esc (the web's Keyboard Lock
//                                         API, #34): while it has focus, Esc goes to it as a key
//                                         instead of leaving interactive mode; F10 still leaves
//   {"cmd":"window.front","window":1}     to the front of its layer, focused in interactive mode
//                                         (an app's key showed it)
//   {"cmd":"window.back","window":1,"windows":[1,2]}   to the back of their layer, in the order they
//                                         had among themselves, focus unchanged (solo mode ended, #65:
//                                         the windows it hid come back above its package's)
//   {"cmd":"window.drag","window":1,"regions":[x,y,w,h, ...]}   page pixels
//   {"cmd":"window.size","window":1,"width":800,"height":500}   a resizable window's new size; its
//                                         top-left corner stays, and "moved" answers where it is
//   {"cmd":"window.close","window":1}
//   "atlas":true on window.open: the window holds the world pins' labels (#43, pins.cpp); it is
//   uploaded like any window but never drawn whole, and never takes input
// Plugin -> host events:
//   {"event":"input","window":1,"type":"mouseMove","x":..,"y":..}   page pixels; mouse and key
//                                         input carries "mods": those of control, shift, alt held, [] for none (#33)
//   {"event":"focus","window":1}     0 when no window has focus
//   {"event":"moved","window":1,"x":..,"y":..}   after a drag, reference pixels
//   {"event":"pointer-lock","window":1,"locked":true|false,"why":".."}   the lock began or ended

#include "json.hpp"
#include "overlay.hpp"
#include "surface.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <atomic>
#include <cstring>
#include <functional>
#include <mutex>

namespace rednode::overlay::detail
{
namespace
{
constexpr uint8_t ClickThroughAlpha = 8; // alpha below this counts as transparent
constexpr float KeepOnScreen = 48.0f;    // reference pixels of a window that stay visible

struct DragRegion
{
    float x, y, w, h;
};

struct Window
{
    uint32_t id = 0;
    float x = 0, y = 0;
    float anchorX = 0, anchorY = 0;   // 0, 0.5 or 1 across and down
    float offsetX = 0, offsetY = 0;   // from the anchor, reference pixels
    bool placed = false;              // false until the screen size is known
    bool hud = false;                 // drawn, never takes input or focus
    uint32_t hideWith = 0;            // StateMenu | StatePhotoMode | ... from gamestate.cpp
    bool onHud = true;                // drawn in passive mode too, not only in interactive mode
    uint8_t layer = 0;                // 0: packages' windows; 1: tool windows, always above
    bool hidden = false;              // another package asked for the screen (solo mode)
    bool atlas = false;               // the pins' labels (#43): uploaded, never drawn whole, no input
    uint32_t width = 0, height = 0;
    bool draggable = true;
    bool wantsEscape = false;         // the page asked for Esc (keys.lock, #34)
    std::vector<DragRegion> dragRegions;

    // The whole current image, kept so changed rectangles can be merged into it.
    std::vector<uint8_t> image; // BGRA
    std::vector<uint8_t> alpha; // for hit testing
    uint32_t alphaWidth = 0, alphaHeight = 0;

    // The newest GPU-shared frame, waiting for the compositor.
    SharedFrame shared;
    bool hasShared = false;

    // Union of the rectangles changed since the compositor last took a frame.
    uint32_t dirtyX0 = 0, dirtyY0 = 0, dirtyX1 = 0, dirtyY1 = 0;
    bool hasPending = false;
};

std::mutex g_mutex;
std::vector<Window> g_windows; // back to front, the packages' layer before the tool layer
uint32_t g_focus = 0;
uint32_t g_hover = 0;
uint32_t g_capture = 0; // the window that got the mouse press, gets the release
uint32_t g_dragging = 0;
float g_dragOffsetX = 0, g_dragOffsetY = 0;
// The last press on a drag handle, to tell a double-click on a title bar.
uint32_t g_handleWindow = 0;
uint64_t g_handleTime = 0;
float g_handleX = 0, g_handleY = 0;
constexpr uint64_t DoubleClickMs = 450;
constexpr float DoubleClickSlop = 6.0f; // reference pixels the cursor may move between the clicks
uint32_t g_lock = 0;                     // the window holding the pointer lock, or 0
std::atomic_bool g_compositorActive{false}; // false until Present is hooked
float g_mouseX = 0, g_mouseY = 0;

std::mutex g_screenMutex;
Screen g_screen;

// Actions collected under the lock and run after it is released.
using Actions = std::vector<std::function<void()>>;
void Run(Actions& aActions)
{
    for (auto& a : aActions)
        a();
}

Window* Find(uint32_t aId)
{
    for (auto& w : g_windows)
    {
        if (w.id == aId)
            return &w;
    }
    return nullptr;
}

struct Hit
{
    Window* window = nullptr;
    float localX = 0, localY = 0;
    bool onDragHandle = false;
};

// #78: the faces in the world whose window takes the mouse, and the cursor in NDC. Read before the
// windows' lock (the surfaces have a lock of their own).
struct FaceProbe
{
    std::vector<SurfaceInput> faces;
    float ndcX = 0, ndcY = 0;
};

FaceProbe ProbeFaces(float aX, float aY)
{
    FaceProbe p;
    p.faces = SurfaceInputs();
    if (p.faces.empty())
        return p;
    const Screen s = GetScreen();
    if (s.width > 0 && s.height > 0)
    {
        p.ndcX = aX / s.width * 2 - 1;
        p.ndcY = 1 - aY / s.height * 2;
    }
    return p;
}

const SurfaceInput* FaceOf(const FaceProbe* aProbe, uint32_t aWindow)
{
    if (!aProbe)
        return nullptr;
    for (const auto& f : aProbe->faces)
    {
        if (f.window == aWindow)
            return &f;
    }
    return nullptr;
}

// The point of the face's picture under the cursor (0 to 1 on the face, beyond it outside).
bool FacePoint(const SurfaceInput& aFace, const FaceProbe& aProbe, float& aU, float& aV)
{
    if (!aFace.live)
        return false;
    const surface::Homography m{aFace.m[0], aFace.m[1], aFace.m[2], aFace.m[3], aFace.m[4], aFace.m[5], aFace.m[6], aFace.m[7]};
    return surface::ToFace(m, aProbe.ndcX, aProbe.ndcY, aU, aV);
}

// Where a window that holds the mouse (a press not yet let go) gets a move or the release: on its
// face's picture when it is on a face that takes the mouse and is not drawn flat, else in its flat place.
void LocalPoint(const Window& aWindow, const FaceProbe* aProbe, float aX, float aY, float& aLocalX, float& aLocalY)
{
    aLocalX = aX - aWindow.x;
    aLocalY = aY - aWindow.y;
    const SurfaceInput* f = FaceOf(aProbe, aWindow.id);
    float u, v;
    if (f && !f->flat && FacePoint(*f, *aProbe, u, v))
    {
        aLocalX = u * float(aWindow.width);
        aLocalY = v * float(aWindow.height);
    }
}

bool Opaque(const Window& aWindow, float aLocalX, float aLocalY)
{
    // No alpha map yet: nothing of the window has been drawn, so nothing of it can
    // be clicked. (An invisible window used to catch every click in its rectangle.)
    if (aWindow.alpha.empty())
        return false;
    const auto px = std::min(uint32_t(aLocalX), aWindow.alphaWidth - 1);
    const auto py = std::min(uint32_t(aLocalY), aWindow.alphaHeight - 1);
    return aWindow.alpha[size_t(py) * aWindow.alphaWidth + px] >= ClickThroughAlpha;
}

Hit HitTest(float aX, float aY, const FaceProbe* aProbe = nullptr)
{
    for (auto it = g_windows.rbegin(); it != g_windows.rend(); ++it)
    {
        Window& w = *it;
        if (!w.placed || w.hud || w.hidden || (w.hideWith & GetUiState()))
            continue; // HUD widgets and hidden windows never take input
        // #78: a window on a face that takes the mouse, not drawn flat, takes none in its flat place.
        if (const SurfaceInput* f = FaceOf(aProbe, w.id); f && !f->flat)
            continue;
        const float lx = aX - w.x;
        const float ly = aY - w.y;
        if (lx < 0 || ly < 0 || lx >= float(w.width) || ly >= float(w.height))
            continue;
        if (!Opaque(w, lx, ly))
            continue; // not drawn yet, or transparent: try the window below
        Hit hit{&w, lx, ly, false};
        if (w.draggable)
        {
            for (const auto& r : w.dragRegions)
            {
                if (lx >= r.x && ly >= r.y && lx < r.x + r.w && ly < r.y + r.h)
                    hit.onDragHandle = true;
            }
        }
        return hit;
    }
    // #78: under the flat windows, the faces in the world that take the mouse: the nearest one
    // drawn this frame, turned toward the camera, with the cursor on an opaque part of its picture.
    // A window on a face is never dragged by its title bar there.
    Hit best;
    float bestDepth = 0;
    if (aProbe)
    {
        for (const auto& f : aProbe->faces)
        {
            float u, v;
            if (!FacePoint(f, *aProbe, u, v) || u < 0 || v < 0 || u >= 1 || v >= 1)
                continue;
            Window* w = Find(f.window);
            if (!w || !w->placed || w->hud || w->hidden || (w->hideWith & GetUiState()))
                continue;
            const float lx = u * float(w->width), ly = v * float(w->height);
            if (!Opaque(*w, lx, ly))
                continue;
            if (!best.window || f.depth < bestDepth)
            {
                best = {w, lx, ly, false};
                bestDepth = f.depth;
            }
        }
    }
    return best;
}

// Which windows lie under a point, front to back, and what the plugin sees there.
// Logged on every press in interactive mode, to explain where a click went.
std::string DescribePoint(float aX, float aY)
{
    std::string out;
    for (auto it = g_windows.rbegin(); it != g_windows.rend(); ++it)
    {
        const Window& w = *it;
        const float lx = aX - w.x;
        const float ly = aY - w.y;
        if (!w.placed || lx < 0 || ly < 0 || lx >= float(w.width) || ly >= float(w.height))
            continue;
        char buf[160];
        if (w.alpha.empty())
        {
            std::snprintf(buf, sizeof(buf), " %u(%ux%u at %.0f,%.0f: no alpha map%s)", w.id, w.width, w.height, lx, ly,
                          w.hud ? ", hud" : "");
        }
        else
        {
            const auto px = std::min(uint32_t(lx), w.alphaWidth - 1);
            const auto py = std::min(uint32_t(ly), w.alphaHeight - 1);
            std::snprintf(buf, sizeof(buf), " %u(%ux%u at %.0f,%.0f: alpha %u, map %ux%u%s)", w.id, w.width, w.height,
                          lx, ly, w.alpha[size_t(py) * w.alphaWidth + px], w.alphaWidth, w.alphaHeight,
                          w.hud ? ", hud" : "");
        }
        out += buf;
    }
    return out.empty() ? " none" : out;
}

// Keeps the tool layer above the packages' layer, each in its own front-to-back order.
void SortLayers()
{
    std::stable_partition(g_windows.begin(), g_windows.end(), [](const Window& w) { return w.layer == 0; });
}

// To the back of their own layers, keeping their order among themselves and every other window's.
void SendToBack(const std::vector<double>& aIds)
{
    std::stable_partition(g_windows.begin(), g_windows.end(), [&](const Window& w) {
        return std::find(aIds.begin(), aIds.end(), double(w.id)) != aIds.end();
    });
    SortLayers();
}

// To the front of its own layer: a package's window never goes above a tool window.
void BringToFront(uint32_t aId)
{
    const auto it = std::find_if(g_windows.begin(), g_windows.end(), [&](const Window& w) { return w.id == aId; });
    if (it != g_windows.end() && it + 1 != g_windows.end())
        std::rotate(it, it + 1, g_windows.end());
    SortLayers();
}

uint8_t ParseLayer(const std::string& aJson)
{
    std::string layer;
    return json::String(aJson, "layer", layer) && layer == "tool" ? 1 : 0;
}

// The modifier keys held now, read from Windows at each event (#33): the host cannot keep them
// from key events alone, since a key let go while the game is not in front (Alt+Tab) never
// arrives. Empty when none is held.
std::string Mods()
{
    std::string mods;
    const auto add = [&](int aVk, const char* aName) {
        if (GetAsyncKeyState(aVk) & 0x8000)
            mods += std::string(mods.empty() ? "" : ",") + "\"" + aName + "\"";
    };
    add(VK_CONTROL, "control");
    add(VK_SHIFT, "shift");
    add(VK_MENU, "alt");
    // Always sent, empty too: with no "mods" the host takes the keys it heard so far, and a key
    // let go while no window had focus stayed held there (End came as Shift+End in testing).
    return ",\"mods\":[" + mods + "]";
}

std::string MouseJson(uint32_t aWindow, const char* aType, float aX, float aY, const char* aButton = nullptr,
                      int aDelta = 0)
{
    std::string json = "{\"event\":\"input\",\"window\":" + std::to_string(aWindow) + ",\"type\":\"" + aType +
                       "\",\"x\":" + std::to_string(int(aX)) + ",\"y\":" + std::to_string(int(aY));
    if (aButton)
        json += std::string(",\"button\":\"") + aButton + "\"";
    if (aDelta)
        json += ",\"delta\":" + std::to_string(aDelta);
    return json + Mods() + "}";
}

void Send(Actions& aActions, std::string aJson)
{
    aActions.push_back([json = std::move(aJson)]() mutable { SendJson(std::move(json)); });
}

// Ends the pointer lock (under g_mutex) and tells the host why.
void EndLock(Actions& aActions, const char* aWhy)
{
    if (!g_lock)
        return;
    Log("Overlay: pointer lock of window %u ended: %s", g_lock, aWhy);
    Send(aActions, "{\"event\":\"pointer-lock\",\"window\":" + std::to_string(g_lock) + ",\"locked\":false,\"why\":" +
                       JsonString(aWhy) + "}");
    g_lock = 0;
}

void SetFocus(Actions& aActions, uint32_t aId)
{
    if (g_focus == aId)
        return;
    g_focus = aId;
    Send(aActions, "{\"event\":\"focus\",\"window\":" + std::to_string(aId) + "}");
}

void SetHover(Actions& aActions, uint32_t aId)
{
    if (g_hover == aId)
        return;
    if (Window* old = Find(g_hover))
        Send(aActions, MouseJson(old->id, "mouseLeave", g_mouseX - old->x, g_mouseY - old->y));
    g_hover = aId;
}

// Turns an anchor name into fractions of the screen: "bottom-right" is (1, 1).
void ParseAnchor(const std::string& aName, float& aX, float& aY)
{
    aX = aName.find("right") != std::string::npos ? 1.0f : (aName.find("left") != std::string::npos ? 0.0f : 0.5f);
    aY = aName.find("bottom") != std::string::npos ? 1.0f : (aName.find("top") != std::string::npos ? 0.0f : 0.5f);
    if (aName.empty())
        aX = aY = 0; // no anchor: top-left
}

void Clamp(Window& aWindow);

// Places the window from its anchor once the screen size is known.
void Place(Window& aWindow, const Screen& aScreen)
{
    if (aScreen.width <= 0)
        return;
    aWindow.x = aWindow.anchorX * (aScreen.width - float(aWindow.width)) + aWindow.offsetX;
    aWindow.y = aWindow.anchorY * (aScreen.height - float(aWindow.height)) + aWindow.offsetY;
    aWindow.placed = true;
    Clamp(aWindow);
}

void Clamp(Window& aWindow)
{
    Screen s;
    {
        std::scoped_lock lock(g_screenMutex);
        s = g_screen;
    }
    if (s.width <= 0)
        return;
    aWindow.x = std::clamp(aWindow.x, KeepOnScreen - float(aWindow.width), s.width - KeepOnScreen);
    aWindow.y = std::clamp(aWindow.y, 0.0f, s.height - KeepOnScreen);
}
} // namespace

Screen GetScreen()
{
    std::scoped_lock lock(g_screenMutex);
    return g_screen;
}

// The game view's size, told to the host when it changes and when the host connects, so a
// page that covers the whole view (a manifest's "fill": "screen", #32) can follow it.
namespace
{
std::atomic<uint64_t> g_sentScreen{0};

void SendScreen(const Screen& aScreen)
{
    SendJson("{\"event\":\"screen\",\"width\":" + std::to_string(std::lround(aScreen.width)) +
             ",\"height\":" + std::to_string(std::lround(aScreen.height)) +
             ",\"backBufferWidth\":" + std::to_string(std::lround(aScreen.backBufferWidth)) +
             ",\"backBufferHeight\":" + std::to_string(std::lround(aScreen.backBufferHeight)) + "}");
}
} // namespace

void ResendScreen()
{
    const Screen s = GetScreen();
    if (s.width > 0)
        SendScreen(s);
}

bool WindowUnder(float aX, float aY)
{
    const FaceProbe probe = ProbeFaces(aX, aY); // a face that takes the mouse counts too (#78)
    std::scoped_lock lock(g_mutex);
    return HitTest(aX, aY, &probe).window != nullptr;
}

void SetScreen(const Screen& aScreen)
{
    {
        std::scoped_lock lock(g_screenMutex);
        g_screen = aScreen;
    }
    if (aScreen.width <= 0)
        return;
    const uint64_t key = (uint64_t(std::lround(aScreen.backBufferWidth)) << 32) | uint64_t(std::lround(aScreen.backBufferHeight));
    if (g_sentScreen.exchange(key) != key)
    {
        Log("Overlay: the game view is %.0f x %.0f (%.0f x %.0f reference pixels)", aScreen.backBufferWidth,
            aScreen.backBufferHeight, aScreen.width, aScreen.height);
        SendScreen(aScreen);
    }
    std::scoped_lock lock(g_mutex);
    for (auto& w : g_windows)
    {
        if (!w.placed)
            Place(w, aScreen);
    }
}

void HandleWindowCommand(const std::string& aJson)
{
    std::string cmd;
    double id = 0;
    if (!json::String(aJson, "cmd", cmd) || !json::Number(aJson, "window", id) || id <= 0)
        return;

    Actions actions;
    {
        std::scoped_lock lock(g_mutex);
        Window* w = Find(uint32_t(id));

        if (cmd == "window.open")
        {
            double x = 0, y = 0, width = 0, height = 0;
            json::Number(aJson, "x", x);
            json::Number(aJson, "y", y);
            json::Number(aJson, "width", width);
            json::Number(aJson, "height", height);
            if (width < 1 || height < 1 || width > 4096 || height > 4096)
                return;
            if (!w)
            {
                if (g_windows.size() >= MaxWindows)
                {
                    Log("Overlay: too many windows, ignored window %u", uint32_t(id));
                    // The host says so too, in its log: the window will never show.
                    // (SendJson takes only the send queue's own lock.)
                    SendJson("{\"event\":\"window-refused\",\"window\":" + std::to_string(uint32_t(id)) +
                             ",\"limit\":" + std::to_string(MaxWindows) + "}");
                    return;
                }
                g_windows.push_back({});
                w = &g_windows.back();
                w->id = uint32_t(id);
            }
            std::string anchor;
            json::String(aJson, "anchor", anchor);
            ParseAnchor(anchor, w->anchorX, w->anchorY);
            w->offsetX = float(x);
            w->offsetY = float(y);
            w->width = uint32_t(width);
            w->height = uint32_t(height);
            w->hud = [&] {
                std::string kind;
                return json::String(aJson, "kind", kind) && kind == "hud";
            }();
            w->atlas = json::Bool(aJson, "atlas", false);
            if (w->atlas)
                w->hud = true; // never takes input or focus
            w->draggable = !w->hud && json::Bool(aJson, "draggable", true);
            w->onHud = w->hud || json::Bool(aJson, "onHud", true);
            w->hideWith = 0;
            for (const auto& [name, bit] : {std::pair{"\"menu\"", StateMenu}, std::pair{"\"photo-mode\"", StatePhotoMode},
                                            std::pair{"\"scene\"", StateScene}, std::pair{"\"main-menu\"", StateMainMenu},
                                            std::pair{"\"loading\"", StateLoading}})
            {
                const auto list = aJson.find("\"hideWith\":");
                if (list != std::string::npos && aJson.find(name, list) < aJson.find(']', list))
                    w->hideWith |= bit;
            }
            w->layer = ParseLayer(aJson);
            w->hidden = json::Bool(aJson, "hidden", false);
            w->placed = false;
            Place(*w, GetScreen());
            const uint32_t opened = w->id;
            SortLayers(); // moves windows: find it again before using it
            w = Find(opened);
        }
        else if (cmd == "window.layer" && w)
        {
            // To the front of its new layer, as a window that just opened there.
            w->layer = ParseLayer(aJson);
            BringToFront(uint32_t(id));
            w = Find(uint32_t(id));
        }
        else if (cmd == "pointer.lock" && w)
        {
            // Only the window the player is using may take the cursor: the focused one,
            // or the one a button is held on, in interactive mode.
            const bool mine = w->id == g_focus || w->id == g_capture;
            if (GetMode() != Mode::Interactive || w->hidden || !w->placed || !mine)
            {
                Send(actions, "{\"event\":\"pointer-lock\",\"window\":" + std::to_string(w->id) +
                                  ",\"locked\":false,\"why\":\"" +
                                  (GetMode() != Mode::Interactive ? "the overlay is not interactive" : "the window is not in use") +
                                  "\"}");
            }
            else
            {
                if (g_lock && g_lock != w->id)
                    EndLock(actions, "another window took it");
                g_lock = w->id;
                Log("Overlay: pointer locked by window %u", w->id);
                Send(actions, "{\"event\":\"pointer-lock\",\"window\":" + std::to_string(w->id) + ",\"locked\":true}");
            }
        }
        else if (cmd == "window.front" && w)
        {
            // An app's key showed it (title-bar key binding): to the front of its layer, with the
            // keyboard. Sent after overlay.mode interactive, which leaves no window focused.
            const uint32_t front = w->id;
            BringToFront(front);
            w = Find(front);
            if (w && !w->hud && !w->hidden && GetMode() == Mode::Interactive)
                SetFocus(actions, front);
        }
        else if (cmd == "window.back" && w)
        {
            std::vector<double> ids;
            if (!json::Numbers(aJson, "windows", ids) || ids.empty())
                ids.push_back(id);
            SendToBack(ids);
            w = Find(uint32_t(id));
        }
        else if (cmd == "keys.lock" && w)
        {
            const bool escape = json::Bool(aJson, "escape", false);
            if (escape != w->wantsEscape)
                Log("Overlay: window %u %s Esc", w->id, escape ? "takes" : "gives back");
            w->wantsEscape = escape;
        }
        else if (cmd == "pointer.unlock" && w)
        {
            if (g_lock == w->id)
                EndLock(actions, "the page let go");
        }
        else if (cmd == "window.hidden" && w)
        {
            w->hidden = json::Bool(aJson, "hidden", false);
            if (w->hidden)
            {
                const uint32_t gone = w->id;
                if (g_lock == gone)
                    EndLock(actions, "the window was hidden");
                if (g_focus == gone)
                    SetFocus(actions, 0);
                if (g_hover == gone)
                    g_hover = 0;
                if (g_capture == gone)
                    g_capture = 0;
                if (g_dragging == gone)
                    g_dragging = 0;
            }
        }
        else if (cmd == "window.hud" && w)
        {
            w->onHud = w->hud || json::Bool(aJson, "onHud", true);
        }
        else if (cmd == "window.drag" && w)
        {
            std::vector<double> v;
            json::Numbers(aJson, "regions", v);
            w->dragRegions.clear();
            for (size_t i = 0; i + 3 < v.size(); i += 4)
                w->dragRegions.push_back({float(v[i]), float(v[i + 1]), float(v[i + 2]), float(v[i + 3])});
        }
        else if (cmd == "window.size" && w)
        {
            double width = 0, height = 0;
            json::Number(aJson, "width", width);
            json::Number(aJson, "height", height);
            if (width < 1 || height < 1 || width > 4096 || height > 4096)
                return;
            w->width = uint32_t(width);
            w->height = uint32_t(height);
            if (w->placed)
            {
                // From now on the window is where it is, not where its anchor would put a window of this size.
                w->anchorX = w->anchorY = 0;
                w->offsetX = w->x;
                w->offsetY = w->y;
                Clamp(*w);
                Send(actions, "{\"event\":\"moved\",\"window\":" + std::to_string(w->id) + ",\"x\":" +
                                  std::to_string(int(w->x)) + ",\"y\":" + std::to_string(int(w->y)) + "}");
            }
        }
        else if (cmd == "window.close" && w)
        {
            const uint32_t closing = w->id;
            if (w->hasShared)
            {
                CloseHandle(w->shared.handle);
                const uint32_t frameId = w->shared.frameId;
                actions.push_back([frameId]() { AckFrames({frameId}); });
            }
            g_windows.erase(g_windows.begin() + (w - g_windows.data()));
            if (g_lock == closing)
                EndLock(actions, "the window closed");
            if (g_focus == closing)
                SetFocus(actions, 0);
            if (g_hover == closing)
                g_hover = 0;
            if (g_capture == closing)
                g_capture = 0;
            if (g_dragging == closing)
                g_dragging = 0;
        }
    }
    Run(actions);
}

void SubmitRect(uint32_t aWindow, uint32_t aFullWidth, uint32_t aFullHeight, uint32_t aX, uint32_t aY, uint32_t aWidth,
                uint32_t aHeight, const uint8_t* aPixels)
{
    if (aWidth == 0 || aHeight == 0 || aX + aWidth > aFullWidth || aY + aHeight > aFullHeight)
        return;
    std::scoped_lock lock(g_mutex);
    Window* w = Find(aWindow);
    if (!w)
        return;

    // A new size starts a fresh, transparent image, all of it changed.
    if (w->alphaWidth != aFullWidth || w->alphaHeight != aFullHeight)
    {
        w->alphaWidth = aFullWidth;
        w->alphaHeight = aFullHeight;
        w->image.assign(size_t(aFullWidth) * aFullHeight * 4, 0);
        w->alpha.assign(size_t(aFullWidth) * aFullHeight, 0);
        w->dirtyX0 = 0;
        w->dirtyY0 = 0;
        w->dirtyX1 = aFullWidth;
        w->dirtyY1 = aFullHeight;
        w->hasPending = true;
    }

    for (uint32_t row = 0; row < aHeight; ++row)
    {
        const uint8_t* src = aPixels + size_t(row) * aWidth * 4;
        const size_t at = size_t(aY + row) * aFullWidth + aX;
        std::memcpy(w->image.data() + at * 4, src, size_t(aWidth) * 4);
        for (uint32_t col = 0; col < aWidth; ++col)
            w->alpha[at + col] = src[col * 4 + 3];
    }

    if (!w->hasPending)
    {
        w->dirtyX0 = aX;
        w->dirtyY0 = aY;
        w->dirtyX1 = aX + aWidth;
        w->dirtyY1 = aY + aHeight;
    }
    else
    {
        w->dirtyX0 = std::min(w->dirtyX0, aX);
        w->dirtyY0 = std::min(w->dirtyY0, aY);
        w->dirtyX1 = std::max(w->dirtyX1, aX + aWidth);
        w->dirtyY1 = std::max(w->dirtyY1, aY + aHeight);
    }
    w->hasPending = true;
}

void AckFrames(const std::vector<uint32_t>& aFrameIds)
{
    if (aFrameIds.empty())
        return;
    std::string json = "{\"event\":\"frame-done\",\"frames\":[";
    for (size_t i = 0; i < aFrameIds.size(); ++i)
        json += (i ? "," : "") + std::to_string(aFrameIds[i]);
    SendJson(json + "]}");
}

void ReportSharedFailure(const char* aWhat, long aCode)
{
    static std::atomic_bool reported{false};
    if (reported.exchange(true))
        return;
    Log("Overlay: GPU sharing failed: %s (0x%08lX). The host falls back to the CPU path.", aWhat,
        static_cast<unsigned long>(aCode));
    SendJson("{\"event\":\"shared-failed\",\"error\":" + JsonString(aWhat) + "}");
}

void SubmitShared(uint32_t aWindow, const SharedFrame& aFrame)
{
    std::vector<uint32_t> done;
    {
        std::scoped_lock lock(g_mutex);
        Window* w = Find(aWindow);
        if (!w || !g_compositorActive)
        {
            // Nothing will draw it: give the texture back to Chromium at once.
            CloseHandle(aFrame.handle);
            done.push_back(aFrame.frameId);
        }
        else
        {
            if (w->hasShared)
            {
                CloseHandle(w->shared.handle); // superseded before it was drawn
                done.push_back(w->shared.frameId);
            }
            w->shared = aFrame;
            w->hasShared = true;
        }
    }
    AckFrames(done);
}

void DropSharedExcept(const std::vector<WindowView>& aDrawn)
{
    std::vector<uint32_t> done;
    {
        std::scoped_lock lock(g_mutex);
        for (auto& w : g_windows)
        {
            if (!w.hasShared ||
                std::any_of(aDrawn.begin(), aDrawn.end(), [&](const WindowView& v) { return v.id == w.id; }))
                continue;
            CloseHandle(w.shared.handle);
            done.push_back(w.shared.frameId);
            w.hasShared = false;
        }
    }
    AckFrames(done);
}

void SetCompositorActive(bool aActive)
{
    g_compositorActive = aActive;
    if (!aActive)
        DropSharedExcept({});
    else
        // Frames that came before were given back undrawn: ask the host for new
        // ones, or a page that is not repainting would never show. (Found in the O6b test.)
        SendJson("{\"event\":\"repaint\"}");
}

bool TakeShared(uint32_t aWindow, SharedFrame& aOut)
{
    std::scoped_lock lock(g_mutex);
    Window* w = Find(aWindow);
    if (!w || !w->hasShared)
        return false;
    aOut = w->shared;
    w->hasShared = false;
    return true;
}

void SubmitAlpha(uint32_t aWindow, uint32_t aWidth, uint32_t aHeight, const uint8_t* aRows, uint32_t aRowPitch)
{
    std::scoped_lock lock(g_mutex);
    Window* w = Find(aWindow);
    if (!w)
        return;
    w->alphaWidth = aWidth;
    w->alphaHeight = aHeight;
    w->alpha.resize(size_t(aWidth) * aHeight);
    for (uint32_t y = 0; y < aHeight; ++y)
    {
        const uint8_t* row = aRows + size_t(y) * aRowPitch;
        for (uint32_t x = 0; x < aWidth; ++x)
            w->alpha[size_t(y) * aWidth + x] = row[x * 4 + 3];
    }
}

void SubmitFrame(uint32_t aWindow, uint32_t aWidth, uint32_t aHeight, std::vector<uint8_t>&& aPixels)
{
    if (aPixels.size() == size_t(aWidth) * aHeight * 4)
        SubmitRect(aWindow, aWidth, aHeight, 0, 0, aWidth, aHeight, aPixels.data());
}

void CloseAllWindows()
{
    std::scoped_lock lock(g_mutex);
    for (auto& w : g_windows)
    {
        if (w.hasShared)
            CloseHandle(w.shared.handle);
    }
    g_windows.clear();
    g_focus = g_hover = g_capture = g_dragging = 0;
}

std::vector<WindowView> SnapshotWindows()
{
    // A window on a surface in the world (#67) shows there in passive mode too, as pins do; its
    // flat copy only where the window itself would show. Read before the windows' lock.
    const std::vector<uint32_t> onSurface = SurfaceWindows();
    std::scoped_lock lock(g_mutex);
    std::vector<WindowView> out;
    out.reserve(g_windows.size());
    const uint32_t state = GetUiState();
    const bool passive = GetMode() == Mode::Passive;
    for (const auto& w : g_windows)
    {
        if (!w.placed || w.hidden || (w.hideWith & state))
            continue;
        if (w.onHud || !passive)
            out.push_back({w.id, w.x, w.y, w.width, w.height, w.atlas});
        else if (std::find(onSurface.begin(), onSurface.end(), w.id) != onSurface.end())
            out.push_back({w.id, w.x, w.y, w.width, w.height, w.atlas, true});
    }
    return out;
}

std::string WindowPlacesJson()
{
    const Screen s = GetScreen();
    const uint32_t state = GetUiState();
    const Mode mode = GetMode();
    const bool passive = mode == Mode::Passive;
    char buf[320];
    std::snprintf(buf, sizeof(buf),
                  "{\"screen\":{\"width\":%.1f,\"height\":%.1f,\"scale\":%.6f,\"backBufferWidth\":%.0f,"
                  "\"backBufferHeight\":%.0f},\"mode\":\"%s\",",
                  s.width, s.height, s.scale, s.backBufferWidth, s.backBufferHeight,
                  mode == Mode::Interactive ? "interactive" : mode == Mode::Hidden ? "hidden" : "passive");
    std::string out = buf;
    std::scoped_lock lock(g_mutex);
    out += "\"focus\":" + std::to_string(g_focus) + ",\"windows\":[";
    bool first = true;
    for (const auto& w : g_windows) // back to front
    {
        if (w.atlas)
            continue;
        // Why it is not drawn now, first reason only; null when it is drawn.
        const char* why = !w.placed                   ? "\"not placed\""
                          : w.hidden                  ? "\"hidden\""
                          : (w.hideWith & state)      ? "\"game screen\""
                          : (!w.onHud && passive)     ? "\"passive mode\""
                          : mode == Mode::Hidden      ? "\"hidden mode\""
                                                      : "null";
        std::snprintf(buf, sizeof(buf),
                      "%s{\"id\":%u,\"x\":%.1f,\"y\":%.1f,\"width\":%u,\"height\":%u,\"layer\":\"%s\",\"hud\":%s,"
                      "\"shown\":%s,\"notShown\":%s}",
                      first ? "" : ",", w.id, w.x, w.y, w.width, w.height, w.layer == 1 ? "tool" : "app",
                      w.hud ? "true" : "false", std::strcmp(why, "null") == 0 ? "true" : "false", why);
        out += buf;
        first = false;
    }
    out += "]}";
    return out;
}

bool TakeFrame(uint32_t aWindow, WindowFrame& aOut)
{
    std::scoped_lock lock(g_mutex);
    Window* w = Find(aWindow);
    if (!w || !w->hasPending)
        return false;
    aOut.fullWidth = w->alphaWidth;
    aOut.fullHeight = w->alphaHeight;
    aOut.x = w->dirtyX0;
    aOut.y = w->dirtyY0;
    aOut.width = w->dirtyX1 - w->dirtyX0;
    aOut.height = w->dirtyY1 - w->dirtyY0;
    aOut.pixels.resize(size_t(aOut.width) * aOut.height * 4);
    for (uint32_t row = 0; row < aOut.height; ++row)
    {
        std::memcpy(aOut.pixels.data() + size_t(row) * aOut.width * 4,
                    w->image.data() + (size_t(aOut.y + row) * w->alphaWidth + aOut.x) * 4, size_t(aOut.width) * 4);
    }
    w->hasPending = false;
    return true;
}

void OnMouseMove(float aX, float aY)
{
    Actions actions;
    const FaceProbe probe = ProbeFaces(aX, aY);
    {
        std::scoped_lock lock(g_mutex);
        g_mouseX = aX;
        g_mouseY = aY;

        if (Window* d = Find(g_dragging))
        {
            d->x = aX - g_dragOffsetX;
            d->y = aY - g_dragOffsetY;
            Clamp(*d);
        }
        else if (Window* c = Find(g_capture))
        {
            float lx, ly;
            LocalPoint(*c, &probe, aX, aY, lx, ly);
            Send(actions, MouseJson(c->id, "mouseMove", lx, ly));
        }
        else
        {
            const Hit hit = HitTest(aX, aY, &probe);
            SetHover(actions, hit.window ? hit.window->id : 0);
            if (hit.window)
                Send(actions, MouseJson(hit.window->id, "mouseMove", hit.localX, hit.localY));
        }
    }
    Run(actions);
}

void OnMouseButton(bool aDown, const char* aButton)
{
    Actions actions;
    bool leaveInteractive = false;
    float mouseX, mouseY;
    {
        std::scoped_lock lock(g_mutex);
        mouseX = g_mouseX;
        mouseY = g_mouseY;
    }
    const FaceProbe probe = ProbeFaces(mouseX, mouseY);
    {
        std::scoped_lock lock(g_mutex);
        if (aDown)
        {
            const Hit hit = HitTest(g_mouseX, g_mouseY, &probe);
            Log("Overlay: press at %.0f,%.0f went to window %u; under it:%s", g_mouseX, g_mouseY,
                hit.window ? hit.window->id : 0u, DescribePoint(g_mouseX, g_mouseY).c_str());
            // On a face in the world (#78): where on the face, and the page point it maps to, to see
            // why a press seems to miss (EDGEweb's phone run, 2026-12-31).
            if (hit.window)
            {
                const SurfaceInput* f = FaceOf(&probe, hit.window->id);
                float u, v;
                if (f && !f->flat && FacePoint(*f, probe, u, v))
                    Log("Overlay: that press is on window %u's face at u %.3f, v %.3f: page point %.0f,%.0f of %ux%u (cursor in NDC %.4f, %.4f)",
                        hit.window->id, u, v, u * float(hit.window->width), v * float(hit.window->height), hit.window->width,
                        hit.window->height, probe.ndcX, probe.ndcY);
            }
            const std::string place = !hit.window ? PinPlaceClick(aButton, (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0) : std::string();
            const uint32_t pin = place.empty() && !hit.window && std::string_view(aButton) == "left" ? PinAt(g_mouseX, g_mouseY) : 0;
            if (!place.empty())
            {
                // Drop where I click: the press drops the pin (or ends it) and the overlay stays
                // interactive.
                SetFocus(actions, 0);
                Send(actions, place);
            }
            else if (pin)
            {
                // WP3: a pin's label or post, with clicks switched on in the Pins window. The
                // overlay stays interactive; the host decides what the click does.
                SetFocus(actions, 0);
                Send(actions, "{\"event\":\"pin-click\",\"pin\":" + std::to_string(pin) + "}");
            }
            else if (!hit.window)
            {
                // Empty screen: give input back to the game. In immersive mode (0.107.4) nothing
                // changes: the app keeps the keyboard and the overlay stays interactive.
                if (!ClickAwayStays())
                {
                    SetFocus(actions, 0);
                    leaveInteractive = true;
                }
            }
            else
            {
                const uint32_t id = hit.window->id;
                BringToFront(id); // invalidates hit.window
                Window* w = Find(id);
                SetFocus(actions, id);
                if (hit.onDragHandle && std::string_view(aButton) == "left")
                {
                    // A second press on the same title bar, quickly and in place: a
                    // double-click, which the page uses to roll the window up.
                    const uint64_t now = NowMs();
                    const bool twice = g_handleWindow == id && now - g_handleTime <= DoubleClickMs &&
                                       std::abs(g_mouseX - g_handleX) <= DoubleClickSlop &&
                                       std::abs(g_mouseY - g_handleY) <= DoubleClickSlop;
                    if (twice)
                    {
                        g_handleWindow = 0;
                        Send(actions, "{\"event\":\"title-dblclick\",\"window\":" + std::to_string(id) +
                                          ",\"x\":" + std::to_string(int(hit.localX)) +
                                          ",\"y\":" + std::to_string(int(hit.localY)) + "}");
                    }
                    else
                    {
                        g_handleWindow = id;
                        g_handleTime = now;
                        g_handleX = g_mouseX;
                        g_handleY = g_mouseY;
                    }
                    g_dragging = id;
                    g_dragOffsetX = g_mouseX - w->x;
                    g_dragOffsetY = g_mouseY - w->y;
                }
                else
                {
                    g_capture = id;
                    Send(actions, MouseJson(id, "mouseDown", hit.localX, hit.localY, aButton));
                }
            }
        }
        else if (Window* d = Find(g_dragging))
        {
            g_dragging = 0;
            Send(actions, "{\"event\":\"moved\",\"window\":" + std::to_string(d->id) +
                              ",\"x\":" + std::to_string(int(d->x)) + ",\"y\":" + std::to_string(int(d->y)) + "}");
        }
        else if (Window* c = Find(g_capture))
        {
            g_capture = 0;
            float lx, ly;
            LocalPoint(*c, &probe, g_mouseX, g_mouseY, lx, ly);
            Send(actions, MouseJson(c->id, "mouseUp", lx, ly, aButton));
        }
    }
    Run(actions);
    if (leaveInteractive && !ClickAwayStays())
        SetMode(ClickAwayHides() ? Mode::Hidden : Mode::Passive);
}

void OnWheel(int aDelta)
{
    Actions actions;
    float mouseX, mouseY;
    {
        std::scoped_lock lock(g_mutex);
        mouseX = g_mouseX;
        mouseY = g_mouseY;
    }
    const FaceProbe probe = ProbeFaces(mouseX, mouseY);
    {
        std::scoped_lock lock(g_mutex);
        const Hit hit = HitTest(g_mouseX, g_mouseY, &probe);
        if (hit.window)
            Send(actions, MouseJson(hit.window->id, "mouseWheel", hit.localX, hit.localY, nullptr, aDelta));
    }
    Run(actions);
}

void OnKey(bool aDown, UINT aVk)
{
    uint32_t focus;
    {
        std::scoped_lock lock(g_mutex);
        focus = g_focus;
    }
    if (focus)
        SendJson("{\"event\":\"input\",\"window\":" + std::to_string(focus) + ",\"type\":\"" +
                 (aDown ? "keyDown" : "keyUp") + "\",\"vk\":" + std::to_string(aVk) + Mods() + "}");
}

void OnChar(wchar_t aChar)
{
    if (aChar < 0x20 && aChar != L'\r' && aChar != L'\b' && aChar != L'\t')
        return;
    uint32_t focus;
    {
        std::scoped_lock lock(g_mutex);
        focus = g_focus;
    }
    if (focus)
        SendJson("{\"event\":\"input\",\"window\":" + std::to_string(focus) + ",\"type\":\"char\",\"code\":" +
                 std::to_string(unsigned(aChar)) + "}");
}

bool PointerLocked()
{
    std::scoped_lock lock(g_mutex);
    return g_lock != 0;
}

bool FocusWantsEscape()
{
    std::scoped_lock lock(g_mutex);
    const Window* w = Find(g_focus);
    return w && w->wantsEscape && !w->hidden;
}

void OnMouseDelta(float aDx, float aDy)
{
    std::string json;
    {
        std::scoped_lock lock(g_mutex);
        const Window* w = Find(g_lock);
        if (!w)
            return;
        // Where the lock began stays the position; the movement is in dx and dy.
        json = MouseJson(w->id, "mouseMove", g_mouseX - w->x, g_mouseY - w->y);
        json.pop_back();
        json += ",\"dx\":" + std::to_string(int(aDx)) + ",\"dy\":" + std::to_string(int(aDy)) + "}";
    }
    SendJson(std::move(json));
}

void UnlockPointer(const char* aWhy)
{
    Actions actions;
    {
        std::scoped_lock lock(g_mutex);
        EndLock(actions, aWhy);
    }
    Run(actions);
}

void OnLeaveInteractive()
{
    Actions actions;
    {
        std::scoped_lock lock(g_mutex);
        if (Window* c = Find(g_capture))
            Send(actions, MouseJson(c->id, "mouseUp", g_mouseX - c->x, g_mouseY - c->y, "left"));
        if (Window* d = Find(g_dragging))
            Send(actions, "{\"event\":\"moved\",\"window\":" + std::to_string(d->id) +
                              ",\"x\":" + std::to_string(int(d->x)) + ",\"y\":" + std::to_string(int(d->y)) + "}");
        g_capture = g_dragging = 0;
        EndLock(actions, "the overlay left interactive mode");
        SetHover(actions, 0);
        // Input goes back to the game, so no window keeps keyboard focus. Without
        // this, clicking the same window again changed nothing and it stayed dimmed.
        SetFocus(actions, 0);
    }
    Run(actions);
}
} // namespace rednode::overlay::detail
