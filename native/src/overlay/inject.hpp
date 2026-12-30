#pragma once

// Input to the game (#57 step 3, docs/game-tests.md, "Step 3"): the steps a caller sends (keys
// held, waits, mouse moves, clicks, the wheel) turned into a timeline of events, and each event as
// Windows' raw input record. No game and no RED4ext here, so tests/inject_test.cpp runs it alone.

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <Windows.h>

#include "jvalue.hpp"

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <vector>

namespace rednode::overlay::inject
{
namespace json = rednode::overlay::detail::json;

constexpr size_t MaxSteps = 500;
constexpr int MaxTotalMs = 60000;
constexpr int DefaultPressMs = 60; // a key or click with no hold: down, then up this much later
constexpr int MovePieceMs = 10;    // a mouse move spread over time goes in pieces this far apart
constexpr int MaxPointPixels = 16384; // a point step's x and y, in the back buffer's pixels
constexpr int PointSettleMs = 50;     // after a point step, before the next: the game reads the cursor each frame

// A virtual-key code for a key's name ("W", "Space", "F5", "Shift", "Up") or its number, else 0.
inline UINT KeyVk(std::string_view aName)
{
    if (aName.empty())
        return 0;
    std::string n(aName);
    for (auto& c : n)
        c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
    if (n.size() == 1 && ((n[0] >= 'A' && n[0] <= 'Z') || (n[0] >= '0' && n[0] <= '9')))
        return static_cast<UINT>(n[0]);
    if (n[0] == 'F' && n.size() <= 3 && std::isdigit(static_cast<unsigned char>(n[1])))
    {
        const int f = std::atoi(n.c_str() + 1);
        if (f >= 1 && f <= 24)
            return static_cast<UINT>(VK_F1 + f - 1);
    }
    struct Named
    {
        const char* name;
        UINT vk;
    };
    static constexpr Named names[] = {
        {"SPACE", VK_SPACE},     {"ENTER", VK_RETURN},   {"RETURN", VK_RETURN}, {"ESC", VK_ESCAPE},
        {"ESCAPE", VK_ESCAPE},   {"TAB", VK_TAB},        {"BACKSPACE", VK_BACK}, {"SHIFT", VK_LSHIFT},
        {"LSHIFT", VK_LSHIFT},   {"RSHIFT", VK_RSHIFT},  {"CTRL", VK_LCONTROL}, {"CONTROL", VK_LCONTROL},
        {"LCTRL", VK_LCONTROL},  {"RCTRL", VK_RCONTROL}, {"ALT", VK_LMENU},     {"LALT", VK_LMENU},
        {"RALT", VK_RMENU},      {"UP", VK_UP},          {"DOWN", VK_DOWN},     {"LEFT", VK_LEFT},
        {"RIGHT", VK_RIGHT},     {"CAPSLOCK", VK_CAPITAL}, {"INSERT", VK_INSERT}, {"DELETE", VK_DELETE},
        {"HOME", VK_HOME},       {"END", VK_END},        {"PAGEUP", VK_PRIOR},  {"PAGEDOWN", VK_NEXT},
    };
    for (const auto& k : names)
    {
        if (n == k.name)
            return k.vk;
    }
    if (std::all_of(n.begin(), n.end(), [](char c) { return std::isdigit(static_cast<unsigned char>(c)) != 0; }))
    {
        const int vk = std::atoi(n.c_str());
        if (vk > 0 && vk < 256)
            return static_cast<UINT>(vk);
    }
    return 0;
}

// Keys Windows marks as extended (E0): the arrows, the block above them, the right Ctrl and Alt.
inline bool Extended(UINT aVk)
{
    switch (aVk)
    {
    case VK_UP: case VK_DOWN: case VK_LEFT: case VK_RIGHT: case VK_INSERT: case VK_DELETE:
    case VK_HOME: case VK_END: case VK_PRIOR: case VK_NEXT: case VK_RCONTROL: case VK_RMENU:
        return true;
    default:
        return false;
    }
}

// One thing that happens at a time from the start: a key or button going down or up, a mouse
// move, or a wheel turn.
struct Event
{
    enum class Kind
    {
        Key,
        Move,
        Button,
        Wheel,
        Point // the game's menu cursor placed (pointOn) or let go
    };
    Kind kind = Kind::Key;
    int at = 0; // ms from the start
    UINT vk = 0;
    bool down = false;
    int button = 0; // 0 left, 1 right, 2 middle
    int dx = 0, dy = 0;
    int wheel = 0; // in Windows' units, 120 a notch
    bool pointOn = false;
    int px = 0, py = 0; // Point: in the back buffer's pixels
};

inline bool Num(const json::Value* aV, double& aOut)
{
    if (!aV || aV->kind != json::Value::Kind::Number)
        return false;
    aOut = aV->number;
    return true;
}

inline int ButtonOf(const json::Value* aV)
{
    if (!aV || aV->kind != json::Value::Kind::String)
        return aV && aV->kind == json::Value::Kind::Bool ? 0 : -1;
    if (aV->text == "left")
        return 0;
    if (aV->text == "right")
        return 1;
    if (aV->text == "middle")
        return 2;
    return -1;
}

// The steps a caller sends, as a timeline in time order:
//   { key: "W", hold: 2000 }   down, then up 2 s later (no hold: up 60 ms later)
//   { key: "W", down: true }   down only; { key: "W", up: true } up only
//   { wait: 500 }              nothing for 500 ms
//   { mouse: { dx: 200, dy: 0, over: 300 } }   a relative move, spread over 300 ms in pieces
//   { click: "left", hold: 100 }   a button down, then up
//   { wheel: -1 }              notches, positive away from the player
//   { point: { x: 960, y: 540 } }   the game's menu cursor at that place, in the back buffer's
//                                   pixels, held after the play; { point: false } lets it go
// Steps run one after another: a hold waits for its key to come up before the next step.
// A key held down by { down: true } and never let up is let up at the end.
inline bool Timeline(const json::Value& aSteps, std::vector<Event>& aOut, std::string& aError)
{
    aOut.clear();
    if (aSteps.kind != json::Value::Kind::Array || aSteps.items.empty())
    {
        aError = "steps must be a list of at least one step";
        return false;
    }
    if (aSteps.items.size() > MaxSteps)
    {
        aError = "at most " + std::to_string(MaxSteps) + " steps";
        return false;
    }
    int t = 0;
    std::vector<UINT> held;
    std::vector<int> heldButtons;
    for (size_t i = 0; i < aSteps.items.size(); ++i)
    {
        const auto& s = aSteps.items[i];
        const std::string at = "step " + std::to_string(i + 1) + ": ";
        if (s.kind != json::Value::Kind::Object)
        {
            aError = at + "not an object";
            return false;
        }
        double n = 0;
        if (const auto* key = s.Get("key"))
        {
            const UINT vk = key->kind == json::Value::Kind::String ? KeyVk(key->text)
                            : key->kind == json::Value::Kind::Number ? KeyVk(key->text)
                                                                     : 0;
            if (!vk)
            {
                aError = at + "unknown key";
                return false;
            }
            const auto* down = s.Get("down");
            const auto* up = s.Get("up");
            const bool onlyDown = down && down->kind == json::Value::Kind::Bool && down->boolean;
            const bool onlyUp = up && up->kind == json::Value::Kind::Bool && up->boolean;
            if (onlyDown)
            {
                aOut.push_back({Event::Kind::Key, t, vk, true});
                if (std::find(held.begin(), held.end(), vk) == held.end())
                    held.push_back(vk);
                continue;
            }
            if (onlyUp)
            {
                aOut.push_back({Event::Kind::Key, t, vk, false});
                held.erase(std::remove(held.begin(), held.end(), vk), held.end());
                continue;
            }
            int hold = DefaultPressMs;
            if (Num(s.Get("hold"), n))
                hold = static_cast<int>(n);
            if (hold < 0 || hold > MaxTotalMs)
            {
                aError = at + "hold must be 0 to 60000 ms";
                return false;
            }
            aOut.push_back({Event::Kind::Key, t, vk, true});
            t += hold;
            aOut.push_back({Event::Kind::Key, t, vk, false});
        }
        else if (Num(s.Get("wait"), n))
        {
            if (n < 0 || n > MaxTotalMs)
            {
                aError = at + "wait must be 0 to 60000 ms";
                return false;
            }
            t += static_cast<int>(n);
        }
        else if (const auto* m = s.Get("mouse"); m && m->kind == json::Value::Kind::Object)
        {
            double dx = 0, dy = 0, over = 0;
            Num(m->Get("dx"), dx);
            Num(m->Get("dy"), dy);
            Num(m->Get("over"), over);
            if (dx < -20000 || dx > 20000 || dy < -20000 || dy > 20000 || over < 0 || over > MaxTotalMs)
            {
                aError = at + "mouse dx and dy must be -20000 to 20000, over 0 to 60000 ms";
                return false;
            }
            const int pieces = std::max(1, static_cast<int>(over) / MovePieceMs);
            int sentX = 0, sentY = 0;
            for (int p = 1; p <= pieces; ++p)
            {
                const int x = static_cast<int>(dx * p / pieces) - sentX;
                const int y = static_cast<int>(dy * p / pieces) - sentY;
                sentX += x;
                sentY += y;
                if (x || y)
                {
                    Event e{Event::Kind::Move, t};
                    e.dx = x;
                    e.dy = y;
                    aOut.push_back(e);
                }
                if (p < pieces)
                    t += MovePieceMs;
            }
        }
        else if (const auto* c = s.Get("click"))
        {
            const int b = ButtonOf(c);
            if (b < 0)
            {
                aError = at + "click must be \"left\", \"right\" or \"middle\"";
                return false;
            }
            const auto* down = s.Get("down");
            const auto* up = s.Get("up");
            Event e{Event::Kind::Button, t};
            e.button = b;
            if (down && down->kind == json::Value::Kind::Bool && down->boolean)
            {
                e.down = true;
                aOut.push_back(e);
                heldButtons.push_back(b);
                continue;
            }
            if (up && up->kind == json::Value::Kind::Bool && up->boolean)
            {
                aOut.push_back(e);
                heldButtons.erase(std::remove(heldButtons.begin(), heldButtons.end(), b), heldButtons.end());
                continue;
            }
            int hold = DefaultPressMs;
            if (Num(s.Get("hold"), n))
                hold = static_cast<int>(n);
            if (hold < 0 || hold > MaxTotalMs)
            {
                aError = at + "hold must be 0 to 60000 ms";
                return false;
            }
            e.down = true;
            aOut.push_back(e);
            t += hold;
            e.at = t;
            e.down = false;
            aOut.push_back(e);
        }
        else if (Num(s.Get("wheel"), n))
        {
            if (n < -20 || n > 20 || n == 0)
            {
                aError = at + "wheel must be -20 to 20 notches, not 0";
                return false;
            }
            Event e{Event::Kind::Wheel, t};
            e.wheel = static_cast<int>(n) * WHEEL_DELTA;
            aOut.push_back(e);
        }
        else if (const auto* p = s.Get("point"))
        {
            Event e{Event::Kind::Point, t};
            if (p->kind == json::Value::Kind::Bool && !p->boolean)
            {
                aOut.push_back(e); // let go
                continue;
            }
            double x = -1, y = -1;
            if (p->kind != json::Value::Kind::Object || !Num(p->Get("x"), x) || !Num(p->Get("y"), y) || x < 0 || y < 0 ||
                x > MaxPointPixels || y > MaxPointPixels)
            {
                aError = at + "point is { x, y } in the game's picture pixels (0 to 16384), or false to let it go";
                return false;
            }
            e.pointOn = true;
            e.px = static_cast<int>(x);
            e.py = static_cast<int>(y);
            aOut.push_back(e);
            t += PointSettleMs; // the game reads the cursor in its next frames
        }
        else
        {
            aError = at + "needs key, wait, mouse, click, wheel or point";
            return false;
        }
        if (t > MaxTotalMs)
        {
            aError = "the steps last over 60 s";
            return false;
        }
    }
    for (UINT vk : held)
        aOut.push_back({Event::Kind::Key, t, vk, false});
    for (int b : heldButtons)
    {
        Event e{Event::Kind::Button, t};
        e.button = b;
        aOut.push_back(e);
    }
    return true;
}

// The timeline's length, ms.
inline int Duration(const std::vector<Event>& aEvents)
{
    return aEvents.empty() ? 0 : aEvents.back().at;
}

// The raw input record Windows would give for an event, with the device given. Its size is what
// GetRawInputData answers for it: the header and the keyboard or mouse part.
inline RAWINPUT MakeRaw(const Event& aE, HANDLE aDevice, UINT& aSize)
{
    RAWINPUT r{};
    r.header.hDevice = aDevice;
    r.header.wParam = RIM_INPUT;
    if (aE.kind == Event::Kind::Key)
    {
        r.header.dwType = RIM_TYPEKEYBOARD;
        aSize = static_cast<UINT>(sizeof(RAWINPUTHEADER) + sizeof(RAWKEYBOARD));
        auto& k = r.data.keyboard;
        k.MakeCode = static_cast<USHORT>(MapVirtualKeyW(aE.vk, MAPVK_VK_TO_VSC));
        k.Flags = static_cast<USHORT>((aE.down ? RI_KEY_MAKE : RI_KEY_BREAK) | (Extended(aE.vk) ? RI_KEY_E0 : 0));
        // Raw input names the left and right modifiers by their shared key, as a real keyboard does.
        UINT vk = aE.vk;
        if (vk == VK_LSHIFT || vk == VK_RSHIFT)
            vk = VK_SHIFT;
        else if (vk == VK_LCONTROL || vk == VK_RCONTROL)
            vk = VK_CONTROL;
        else if (vk == VK_LMENU || vk == VK_RMENU)
            vk = VK_MENU;
        k.VKey = static_cast<USHORT>(vk);
        k.Message = aE.down ? WM_KEYDOWN : WM_KEYUP;
    }
    else
    {
        r.header.dwType = RIM_TYPEMOUSE;
        aSize = static_cast<UINT>(sizeof(RAWINPUTHEADER) + sizeof(RAWMOUSE));
        auto& m = r.data.mouse;
        m.usFlags = MOUSE_MOVE_RELATIVE;
        if (aE.kind == Event::Kind::Move)
        {
            m.lLastX = aE.dx;
            m.lLastY = aE.dy;
        }
        else if (aE.kind == Event::Kind::Button)
        {
            static constexpr USHORT downs[] = {RI_MOUSE_LEFT_BUTTON_DOWN, RI_MOUSE_RIGHT_BUTTON_DOWN,
                                               RI_MOUSE_MIDDLE_BUTTON_DOWN};
            static constexpr USHORT ups[] = {RI_MOUSE_LEFT_BUTTON_UP, RI_MOUSE_RIGHT_BUTTON_UP,
                                             RI_MOUSE_MIDDLE_BUTTON_UP};
            m.usButtonFlags = aE.down ? downs[aE.button] : ups[aE.button];
        }
        else if (aE.kind == Event::Kind::Wheel)
        {
            m.usButtonFlags = RI_MOUSE_WHEEL;
            m.usButtonData = static_cast<USHORT>(static_cast<SHORT>(aE.wheel));
        }
        // A point: a still mouse record (no move, no button), so the game looks at its cursor.
    }
    r.header.dwSize = aSize;
    return r;
}
} // namespace rednode::overlay::inject
