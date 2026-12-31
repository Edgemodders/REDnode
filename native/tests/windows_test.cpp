// Tests for the overlay window manager (src/overlay/windows.cpp): hit testing,
// click-through, focus, z-order, dragging and keyboard routing.
// Runs without the game: the plugin functions windows.cpp calls are stubbed here.
//
//   .\tools\build-native.ps1 builds and runs it.

#include "../src/overlay/overlay.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

namespace rednode::overlay
{
std::vector<std::string> g_sent;
void SendJson(std::string aJson)
{
    g_sent.push_back(std::move(aJson));
}
std::string JsonString(std::string_view aText)
{
    return "\"" + std::string(aText) + "\"";
}

namespace detail
{
Mode g_mode = Mode::Interactive;
Mode GetMode()
{
    return g_mode;
}
void SetMode(Mode aMode)
{
    g_mode = aMode;
}
const char* ModeName(Mode)
{
    return "";
}
void Log(const char*, ...)
{
}
uint32_t g_uiState = 0;
uint32_t GetUiState()
{
    return g_uiState;
}
uint64_t g_now = 1000;
uint64_t NowMs()
{
    return g_now;
}
uint32_t PinAt(float, float)
{
    return 0; // no world pins here (pins.cpp, #43)
}
std::string PinPlaceClick(const char*, bool)
{
    return {}; // no pin being placed with the mouse
}
std::vector<uint32_t> g_surfaceWindows;
std::vector<uint32_t> SurfaceWindows()
{
    return g_surfaceWindows; // surfaces.cpp: windows on a surface in the world (#67)
}
std::vector<SurfaceInput> g_surfaceInputs;
std::vector<SurfaceInput> SurfaceInputs()
{
    return g_surfaceInputs; // surfaces.cpp: faces whose window takes the mouse there (#78)
}
bool g_clickAwayHides = false;
bool ClickAwayHides()
{
    return g_clickAwayHides; // input.cpp: the launcher's Hide on a click in the game
}
bool g_clickAwayStays = false;
bool ClickAwayStays()
{
    return g_clickAwayStays; // input.cpp: immersive mode, a press on empty screen changes nothing
}
} // namespace detail
} // namespace rednode::overlay

using namespace rednode::overlay;
using namespace rednode::overlay::detail;

namespace
{
int g_failures = 0;

void Check(bool aOk, const char* aWhat)
{
    std::printf("%s  %s\n", aOk ? "ok  " : "FAIL", aWhat);
    if (!aOk)
        ++g_failures;
}

bool SentContains(const std::string& aText)
{
    for (const auto& s : g_sent)
    {
        if (s.find(aText) != std::string::npos)
            return true;
    }
    return false;
}

// An opaque frame, optionally with a transparent hole.
std::vector<uint8_t> Frame(uint32_t aW, uint32_t aH, uint32_t aHoleX = 0, uint32_t aHoleY = 0, uint32_t aHoleW = 0,
                           uint32_t aHoleH = 0)
{
    std::vector<uint8_t> px(size_t(aW) * aH * 4, 255);
    for (uint32_t y = aHoleY; y < aHoleY + aHoleH; ++y)
        for (uint32_t x = aHoleX; x < aHoleX + aHoleW; ++x)
            px[(size_t(y) * aW + x) * 4 + 3] = 0;
    return px;
}

WindowView View(uint32_t aId)
{
    for (const auto& v : SnapshotWindows())
        if (v.id == aId)
            return v;
    return {0, 0, 0, 0, 0};
}
} // namespace

int main()
{
    // Anchored windows are placed once the screen size is known.
    SetScreen({0, 0, 0, 0, 0});
    HandleWindowCommand(
        R"({"cmd":"window.open","window":9,"anchor":"bottom-right","x":-40,"y":-100,"width":440,"height":380})");
    Check(SnapshotWindows().empty(), "an anchored window waits for the screen size");
    SetScreen({1.0f, 1920, 1080, 1920, 1080});
    Check(View(9).x == 1440 && View(9).y == 600, "bottom-right anchor with an offset from the corner");
    HandleWindowCommand(R"({"cmd":"window.open","window":8,"anchor":"center","x":0,"y":0,"width":1024,"height":640})");
    Check(View(8).x == 448 && View(8).y == 220, "center anchor");
    HandleWindowCommand(R"({"cmd":"window.open","window":7,"anchor":"top","x":0,"y":10,"width":200,"height":100})");
    Check(View(7).x == 860 && View(7).y == 10, "top anchor");
    HandleWindowCommand(R"({"cmd":"window.open","window":6,"x":100,"y":50,"width":200,"height":100})");
    Check(View(6).x == 100 && View(6).y == 50, "no anchor means top-left");
    CloseAllWindows();

    // A: 400 x 300 at (100, 100), title bar is a drag handle. B: 200 x 200 at (300, 200),
    // with a transparent 100 x 100 hole in the middle.
    HandleWindowCommand(R"({"cmd":"window.open","window":1,"x":100,"y":100,"width":400,"height":300,"draggable":true})");
    HandleWindowCommand(R"({"cmd":"window.drag","window":1,"regions":[0,0,400,30]})");
    HandleWindowCommand(R"({"cmd":"window.open","window":2,"x":300,"y":200,"width":200,"height":200,"draggable":true})");
    SubmitFrame(1, 400, 300, Frame(400, 300));
    SubmitFrame(2, 200, 200, Frame(200, 200, 50, 50, 100, 100));
    Check(SnapshotWindows().size() == 2, "two windows open");
    Check(SnapshotWindows().back().id == 2, "the window opened last is in front");

    g_sent.clear();
    OnMouseMove(310, 210); // B's opaque corner, over A
    Check(SentContains(R"("window":2,"type":"mouseMove","x":10,"y":10)"), "move over an opaque pixel goes to the front window");

    g_sent.clear();
    OnMouseMove(400, 300); // B's transparent hole, over A
    Check(SentContains(R"("window":1,"type":"mouseMove","x":300,"y":200)"), "transparent pixels click through to the window below");
    Check(SentContains(R"("window":2,"type":"mouseLeave")"), "the window the mouse left gets mouseLeave");

    // A window that has drawn nothing yet (no alpha map) is invisible: it never catches
    // input meant for the window below it.
    HandleWindowCommand(R"({"cmd":"window.open","window":4,"x":120,"y":120,"width":100,"height":100})");
    g_sent.clear();
    OnMouseMove(150, 150);
    Check(SentContains(R"("window":1,"type":"mouseMove","x":50,"y":50)") && !SentContains(R"("window":4)"),
          "a window with nothing drawn lets input through");
    HandleWindowCommand(R"({"cmd":"window.close","window":4})");
    OnMouseMove(400, 300);

    g_sent.clear();
    OnMouseButton(true, "left");
    Check(SentContains(R"({"event":"focus","window":1})"), "a click focuses the window");
    Check(SnapshotWindows().back().id == 1, "a click brings the window to the front");
    Check(SentContains(R"("window":1,"type":"mouseDown")"), "the click reaches the page");
    OnMouseButton(false, "left");
    Check(SentContains(R"("window":1,"type":"mouseUp")"), "the release goes to the same window");

    g_sent.clear();
    OnKey(true, 'A');
    OnChar(L'a');
    Check(SentContains(R"("window":1,"type":"keyDown","vk":65)") && SentContains(R"("window":1,"type":"char","code":97)"),
          "keys go to the focused window");

    // Drag A by its title bar from (110, 110) to (310, 160).
    g_sent.clear();
    OnMouseMove(110, 110);
    OnMouseButton(true, "left");
    Check(!SentContains("mouseDown"), "a press on a drag handle is not sent to the page");
    OnMouseMove(310, 160);
    Check(View(1).x == 300 && View(1).y == 150, "dragging moves the window with the cursor");
    OnMouseButton(false, "left");
    Check(SentContains(R"({"event":"moved","window":1,"x":300,"y":150})"), "the end of a drag reports the new position");

    // A drag cannot lose the window off screen.
    OnMouseMove(310, 160);
    OnMouseButton(true, "left");
    OnMouseMove(5000, 5000);
    OnMouseButton(false, "left");
    Check(View(1).x <= 1920 - 48 && View(1).y <= 1080 - 48, "a dragged window stays partly on screen");

    // A resizable window's new size keeps its top-left corner, also for an anchored window.
    HandleWindowCommand(R"({"cmd":"window.open","window":5,"anchor":"center","x":0,"y":0,"width":400,"height":200})");
    g_sent.clear();
    HandleWindowCommand(R"({"cmd":"window.size","window":5,"width":600,"height":300})");
    Check(View(5).x == 760 && View(5).y == 440 && View(5).width == 600 && View(5).height == 300,
          "a new size keeps the top-left corner");
    Check(SentContains(R"({"event":"moved","window":5,"x":760,"y":440})"), "a new size reports where the window is");
    SetScreen({1.0f, 1920, 1080, 1920, 1080});
    Check(View(5).x == 760 && View(5).y == 440, "and the window stays there");
    HandleWindowCommand(R"({"cmd":"window.size","window":5,"width":5000,"height":300})");
    Check(View(5).width == 600, "a size over 4096 is refused");
    HandleWindowCommand(R"({"cmd":"window.close","window":5})");

    // B is not draggable from its body: a press there goes to the page.
    g_sent.clear();
    OnMouseMove(305, 205);
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    Check(SentContains(R"("window":2,"type":"mouseDown")"), "a press outside drag handles reaches the page");

    // A click on empty screen gives input back to the game.
    g_sent.clear();
    OnMouseMove(30, 1000);
    OnMouseButton(true, "left");
    Check(GetMode() == Mode::Passive, "a click on empty screen leaves interactive mode");
    Check(SentContains(R"({"event":"focus","window":0})"), "and clears the focus");
    g_clickAwayHides = true;
    SetMode(Mode::Interactive);
    OnMouseButton(false, "left");
    OnMouseButton(true, "left");
    Check(GetMode() == Mode::Hidden, "with Hide on a click in the game, it hides the overlay");
    g_clickAwayHides = false;
    SetMode(Mode::Interactive);
    OnMouseButton(false, "left");
    OnMouseButton(true, "left");
    Check(GetMode() == Mode::Passive, "and without it, passive again");
    // Immersive mode (0.107.4): a click on empty screen changes nothing, the focus included.
    g_clickAwayStays = true;
    SetMode(Mode::Interactive);
    OnMouseButton(false, "left");
    g_sent.clear();
    OnMouseButton(true, "left");
    Check(GetMode() == Mode::Interactive, "in immersive mode a click on empty screen stays interactive");
    Check(!SentContains(R"({"event":"focus","window":0})"), "and keeps the focus");
    OnMouseButton(false, "left");
    g_clickAwayStays = false;
    SetMode(Mode::Interactive);
    OnMouseButton(true, "left");
    Check(GetMode() == Mode::Passive, "after it, passive again");
    OnMouseButton(false, "left");

    // HUD widgets: drawn, but clicks go through them; hideWith hides them.
    SetMode(Mode::Interactive);
    HandleWindowCommand(
        R"({"cmd":"window.open","window":3,"kind":"hud","hideWith":["menu","scene"],"x":1000,"y":600,"width":200,"height":100})");
    SubmitFrame(3, 200, 100, Frame(200, 100));
    g_sent.clear();
    OnMouseMove(1050, 650);
    OnMouseButton(true, "left");
    Check(!SentContains(R"("window":3)"), "a HUD widget never gets input");
    Check(GetMode() == Mode::Passive, "a click on a HUD widget passes through, here to empty screen");
    g_uiState = StateMenu;
    Check(View(3).id == 0, "hideWith menu hides the widget while a menu is open");
    g_uiState = StatePhotoMode;
    Check(View(3).id == 3, "a state not in hideWith leaves it visible");
    g_uiState = 0;
    HandleWindowCommand(R"({"cmd":"window.close","window":3})");

    // Pin to HUD: a window that is not on the HUD shows only in interactive mode.
    HandleWindowCommand(R"({"cmd":"window.open","window":5,"x":10,"y":10,"width":100,"height":100,"onHud":false})");
    SetMode(Mode::Passive);
    Check(View(5).id == 0, "a window not pinned to the HUD is hidden during gameplay");
    SetMode(Mode::Interactive);
    Check(View(5).id == 5, "and shown while the player interacts");
    Check(!View(5).surfaceOnly, "an open window is drawn flat while the player interacts");
    g_surfaceWindows = {5};
    SetMode(Mode::Passive);
    Check(View(5).id == 5 && View(5).surfaceOnly, "a window on a surface (#67) stays in the world during gameplay, not flat");
    SetMode(Mode::Hidden);
    g_surfaceWindows.clear();
    SetMode(Mode::Interactive);
    HandleWindowCommand(R"({"cmd":"window.hud","window":5,"onHud":true})");
    SetMode(Mode::Passive);
    Check(View(5).id == 5, "pinned to the HUD, it stays during gameplay");
    HandleWindowCommand(R"({"cmd":"window.open","window":6,"kind":"hud","x":10,"y":10,"width":100,"height":100,"onHud":false})");
    Check(View(6).id == 6, "a HUD widget is always on the HUD");
    HandleWindowCommand(R"({"cmd":"window.close","window":5})");
    HandleWindowCommand(R"({"cmd":"window.close","window":6})");
    SetMode(Mode::Passive); // as before this block

    // Changed rectangles: only the changed part is uploaded, and alpha follows it.
    HandleWindowCommand(R"({"cmd":"window.open","window":4,"x":0,"y":0,"width":100,"height":100})");
    SubmitFrame(4, 100, 100, Frame(100, 100));
    WindowFrame f;
    Check(TakeFrame(4, f) && f.width == 100 && f.height == 100 && f.x == 0, "a full frame uploads everything");
    std::vector<uint8_t> clear(10 * 5 * 4, 0); // a transparent 10 x 5 patch
    SubmitRect(4, 100, 100, 20, 30, 10, 5, clear.data());
    SubmitRect(4, 100, 100, 40, 32, 10, 5, clear.data());
    Check(TakeFrame(4, f) && f.x == 20 && f.y == 30 && f.width == 30 && f.height == 7, "two changes upload their union");
    Check(!TakeFrame(4, f), "nothing new, nothing to upload");
    SetMode(Mode::Interactive);
    g_sent.clear();
    OnMouseMove(25, 32);
    Check(!SentContains(R"("window":4)"), "a transparent patch clicks through");
    HandleWindowCommand(R"({"cmd":"window.close","window":4})");

    // Leaving interactive mode clears the focus, so clicking the same window
    // again refocuses it. (Found in the O5 test: Signal sometimes stayed dimmed.)
    HandleWindowCommand(R"({"cmd":"window.open","window":5,"x":300,"y":300,"width":100,"height":100})");
    SubmitFrame(5, 100, 100, Frame(100, 100));
    SetMode(Mode::Interactive);
    OnMouseMove(350, 350);
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    g_sent.clear();
    OnLeaveInteractive();
    Check(SentContains(R"({"event":"focus","window":0})"), "leaving interactive mode clears the focus");
    g_sent.clear();
    OnMouseMove(350, 350);
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    Check(SentContains(R"({"event":"focus","window":5})"), "clicking the same window again focuses it again");
    HandleWindowCommand(R"({"cmd":"window.close","window":5})");

    // Shared GPU frames are given back at once whenever nothing will draw them.
    // (Found in the O5 test: frames waited a second for the host's sweep.)
    g_sent.clear();
    SubmitShared(1, {nullptr, 400, 300, 11});
    Check(SentContains(R"("frames":[11])"), "before Present is hooked, a shared frame is acknowledged at once");
    g_sent.clear();
    SetCompositorActive(true);
    Check(SentContains(R"({"event":"repaint"})"), "hooking Present asks the host for new frames");
    g_sent.clear();
    SubmitShared(1, {nullptr, 400, 300, 12});
    Check(!SentContains("frame-done"), "with Present hooked, a shared frame waits for the compositor");
    DropSharedExcept(SnapshotWindows());
    Check(!SentContains("frame-done"), "a drawn window keeps its shared frame");
    DropSharedExcept({});
    Check(SentContains(R"("frames":[12])"), "a window that is not drawn gives its shared frame back");
    g_sent.clear();
    SubmitShared(2, {nullptr, 200, 200, 13});
    HandleWindowCommand(R"({"cmd":"window.close","window":2})");
    Check(SentContains(R"("frames":[13])"), "closing a window gives its waiting shared frame back");
    HandleWindowCommand(R"({"cmd":"window.open","window":2,"x":300,"y":200,"width":200,"height":200})");

    // A double-click on a title bar (a drag handle) is sent to the page, to roll the window up.
    SetMode(Mode::Interactive);
    HandleWindowCommand(R"({"cmd":"window.open","window":7,"x":1200,"y":100,"width":300,"height":200,"draggable":true})");
    HandleWindowCommand(R"({"cmd":"window.drag","window":7,"regions":[0,0,300,30]})");
    SubmitFrame(7, 300, 200, Frame(300, 200));
    g_sent.clear();
    OnMouseMove(1250, 110);
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    Check(!SentContains("title-dblclick"), "one click on a title bar is not a double-click");
    g_now += 300;
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    Check(SentContains(R"({"event":"title-dblclick","window":7,"x":50,"y":10})"), "two quick clicks on a title bar are");
    g_sent.clear();
    g_now += 300;
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    g_now += 600;
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    Check(!SentContains("title-dblclick"), "two slow clicks are not");
    g_now += 100;
    OnMouseMove(1290, 110);
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    Check(!SentContains("title-dblclick"), "a second click 40 px away is not");
    HandleWindowCommand(R"({"cmd":"window.close","window":7})");

    // Closing.
    SetMode(Mode::Interactive);
    HandleWindowCommand(R"({"cmd":"window.close","window":2})");
    Check(SnapshotWindows().size() == 1 && SnapshotWindows()[0].id == 1, "window.close removes the window");
    CloseAllWindows();
    Check(SnapshotWindows().empty(), "CloseAllWindows removes everything");

    // The window limit: 17 windows fit (the W1 test had 17 open); past the limit the
    // window is refused and the host is told.
    for (uint32_t k = 1; k <= MaxWindows; ++k)
    {
        HandleWindowCommand("{\"cmd\":\"window.open\",\"window\":" + std::to_string(k) +
                            ",\"x\":0,\"y\":0,\"width\":10,\"height\":10}");
    }
    Check(SnapshotWindows().size() == MaxWindows && MaxWindows >= 17, "dozens of windows can be open at once");
    g_sent.clear();
    HandleWindowCommand("{\"cmd\":\"window.open\",\"window\":999,\"x\":0,\"y\":0,\"width\":10,\"height\":10}");
    Check(SnapshotWindows().size() == MaxWindows && SentContains(R"({"event":"window-refused","window":999)"),
          "a window past the limit is refused, and the host is told");
    CloseAllWindows();

    // Layers (O10): tool windows stay above packages' windows, whatever is clicked.
    HandleWindowCommand(R"({"cmd":"window.open","window":20,"x":0,"y":0,"width":1920,"height":1080})");
    HandleWindowCommand(R"({"cmd":"window.open","window":21,"x":10,"y":10,"width":200,"height":100,"layer":"tool"})");
    HandleWindowCommand(R"({"cmd":"window.open","window":22,"x":0,"y":0,"width":300,"height":300})");
    SubmitFrame(20, 1920, 1080, Frame(1920, 1080));
    SubmitFrame(21, 200, 100, Frame(200, 100));
    SubmitFrame(22, 300, 300, Frame(300, 300));
    Check(SnapshotWindows().back().id == 21, "a tool window stays above a package window opened after it");
    g_sent.clear();
    OnMouseMove(20, 20);
    Check(SentContains(R"("window":21,"type":"mouseMove")"), "input over a tool window goes to it, not to the page below");
    OnMouseMove(500, 500);
    OnMouseButton(true, "left");
    OnMouseButton(false, "left");
    {
        const auto order = SnapshotWindows();
        Check(order.size() == 3 && order[0].id == 22 && order[1].id == 20 && order[2].id == 21,
              "a click brings a package window to the front of its own layer only");
    }
    HandleWindowCommand(R"({"cmd":"window.layer","window":22,"layer":"tool"})");
    Check(SnapshotWindows().back().id == 22 && SnapshotWindows().front().id == 20,
          "window.layer moves a window to the tool layer");

    // Hidden windows (solo mode): not drawn, and input passes them.
    HandleWindowCommand(R"({"cmd":"window.hidden","window":20,"hidden":true})");
    Check(View(20).id == 0 && SnapshotWindows().size() == 2, "a hidden window is not drawn");
    g_sent.clear();
    OnMouseMove(800, 800);
    Check(!SentContains(R"("window":20)"), "a hidden window takes no input");
    HandleWindowCommand(R"({"cmd":"window.hidden","window":20,"hidden":false})");
    Check(View(20).id == 20, "a window shown again is drawn");
    CloseAllWindows();

    // Pointer lock (#11): only the window in use takes it; then raw movement goes to it.
    g_mode = Mode::Interactive;
    HandleWindowCommand(R"({"cmd":"window.open","window":30,"x":0,"y":0,"width":800,"height":600})");
    HandleWindowCommand(R"({"cmd":"window.open","window":31,"x":900,"y":0,"width":200,"height":200})");
    SubmitFrame(30, 800, 600, Frame(800, 600));
    SubmitFrame(31, 200, 200, Frame(200, 200));
    g_sent.clear();
    HandleWindowCommand(R"({"cmd":"pointer.lock","window":30})");
    Check(!PointerLocked() && SentContains(R"("window":30,"locked":false)"), "a window not in use cannot lock the pointer");
    OnMouseMove(400, 300);
    OnMouseButton(true, "right"); // the player presses on it: it is in use
    g_sent.clear();
    HandleWindowCommand(R"({"cmd":"pointer.lock","window":30})");
    Check(PointerLocked() && SentContains(R"("window":30,"locked":true)"), "the window in use locks the pointer");
    g_sent.clear();
    OnMouseDelta(12, -5);
    Check(SentContains(R"("window":30,"type":"mouseMove","x":400,"y":300,)") && SentContains(R"("dx":12,"dy":-5})"),
          "locked, raw movement goes to the window, at the place the lock began");
    Check(SentContains(R"("mods":[)"), "input always carries mods, empty too (#33: none held is not an older plugin)");
    OnMouseButton(false, "right");
    Check(SentContains(R"("window":30,"type":"mouseUp")"), "buttons still reach the locked window");
    g_sent.clear();
    HandleWindowCommand(R"({"cmd":"pointer.unlock","window":31})");
    Check(PointerLocked(), "another window cannot end the lock");
    HandleWindowCommand(R"({"cmd":"pointer.unlock","window":30})");
    Check(!PointerLocked() && SentContains(R"("window":30,"locked":false,"why":"the page let go")"), "the page ends its lock");
    OnMouseButton(true, "left");
    HandleWindowCommand(R"({"cmd":"pointer.lock","window":30})");
    g_sent.clear();
    HandleWindowCommand(R"({"cmd":"window.close","window":30})");
    Check(!PointerLocked() && SentContains(R"("locked":false,"why":"the window closed")"), "closing the window ends its lock");
    OnMouseMove(950, 50);
    OnMouseButton(true, "left");
    HandleWindowCommand(R"({"cmd":"pointer.lock","window":31})");
    g_sent.clear();
    OnLeaveInteractive();
    Check(!PointerLocked() && SentContains(R"("why":"the overlay left interactive mode")"), "leaving interactive mode ends the lock");
    CloseAllWindows();

    // #78: a window drawn on a face in the world that takes the mouse. A screen 1920 x 1024 and a face
    // straight on (an affine map) from (1200, 256) to (1500, 768) reference pixels, NDC x 0.25 to
    // 0.5625 and y 0.5 to -0.5, so every point below lands exactly. The window is 300 x 512, its flat
    // place at (100, 100), its bottom 100 rows transparent.
    SetScreen({1.0f, 1920, 1024, 1920, 1024});
    HandleWindowCommand(R"({"cmd":"window.open","window":40,"x":100,"y":100,"width":300,"height":512})");
    SubmitFrame(40, 300, 512, Frame(300, 512, 0, 412, 300, 100));
    SurfaceInput face;
    face.window = 40;
    face.live = true;
    face.depth = 2;
    const float m[8] = {0.3125f, 0, 0.25f, 0, -1, 0.5f, 0, 0};
    std::copy(m, m + 8, face.m);
    g_surfaceInputs = {face};
    g_sent.clear();
    OnMouseMove(1350, 512); // the face's middle
    Check(SentContains(R"("window":40,"type":"mouseMove","x":150,"y":256)"), "#78: a move on the face reaches the window at the matching point");
    g_sent.clear();
    OnMouseMove(250, 356); // the window's flat place
    Check(!SentContains(R"("window":40,"type":"mouseMove")"), "#78: its flat place takes no input while it is drawn only on the face");
    g_sent.clear();
    OnMouseMove(1350, 750); // on the face, over the picture's transparent bottom
    Check(!SentContains(R"("window":40,"type":"mouseMove")"), "#78: a transparent part of the picture lets the mouse through");
    g_sent.clear();
    OnMouseMove(1230, 286);
    OnMouseButton(true, "left");
    Check(SentContains(R"("window":40,"type":"mouseDown","x":30,"y":30,"button":"left")"), "#78: a press on the face reaches the window");
    OnMouseMove(1650, 286); // off the face while held: a drag
    Check(SentContains(R"("window":40,"type":"mouseMove","x":450,"y":30)"), "#78: a held press keeps going to the window off the face, mapped on");
    OnMouseButton(false, "left");
    Check(SentContains(R"("window":40,"type":"mouseUp","x":450,"y":30)"), "#78: and the release too");
    g_sent.clear();
    OnMouseMove(1350, 512);
    OnWheel(-120);
    Check(SentContains(R"("window":40,"type":"mouseWheel","x":150,"y":256,"delta":-120)"), "#78: the wheel on the face reaches the window");
    g_surfaceInputs[0].live = false; // turned away, or not drawn this frame
    g_sent.clear();
    OnMouseMove(1350, 512);
    Check(!SentContains(R"("window":40,"type":"mouseMove")"), "#78: a face turned away or out of view takes nothing");
    g_surfaceInputs[0].live = true;
    g_surfaceInputs[0].flat = true; // drawn flat too: its flat place takes input as well
    g_sent.clear();
    OnMouseMove(250, 356);
    Check(SentContains(R"("window":40,"type":"mouseMove","x":150,"y":256)"), "#78: drawn flat too, its flat place takes input again");
    g_surfaceInputs.clear();
    CloseAllWindows();

    std::printf("\n%s: %d failure(s)\n", g_failures ? "FAILED" : "PASSED", g_failures);
    return g_failures ? EXIT_FAILURE : EXIT_SUCCESS;
}
