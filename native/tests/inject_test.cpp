// Tests for the input spike's steps and records (src/overlay/inject.hpp, #57 step 3). No game needed.
//
//   .\tools\build-native.ps1 builds and runs it.

#include "../src/overlay/inject.hpp"

#include <cstdio>

using namespace rednode::overlay::inject;

namespace
{
int g_failed = 0;

void Check(bool aOk, const char* aWhat)
{
    std::printf("%s %s\n", aOk ? "ok  " : "FAIL", aWhat);
    if (!aOk)
        ++g_failed;
}

bool Steps(const char* aJson, std::vector<Event>& aOut, std::string& aError)
{
    json::Value v;
    std::string parseError;
    if (!json::Parse(aJson, v, parseError))
    {
        aError = "parse: " + parseError;
        return false;
    }
    return Timeline(v, aOut, aError);
}
} // namespace

int main()
{
    Check(KeyVk("W") == 'W' && KeyVk("w") == 'W' && KeyVk("7") == '7', "letters and digits");
    Check(KeyVk("Space") == VK_SPACE && KeyVk("esc") == VK_ESCAPE && KeyVk("Shift") == VK_LSHIFT, "named keys");
    Check(KeyVk("F1") == VK_F1 && KeyVk("F12") == VK_F12 && KeyVk("F25") == 0, "function keys");
    Check(KeyVk("65") == 'A' && KeyVk("300") == 0 && KeyVk("Banana") == 0 && KeyVk("") == 0, "numbers and unknown names");
    Check(Extended(VK_UP) && Extended(VK_RCONTROL) && !Extended('W') && !Extended(VK_LSHIFT), "extended keys");

    std::vector<Event> e;
    std::string error;
    Check(Steps(R"([{"key":"W","hold":2000},{"wait":500},{"key":"Space"}])", e, error) && e.size() == 4,
          "a hold, a wait and a press: four events");
    Check(e.size() == 4 && e[0].at == 0 && e[0].down && e[1].at == 2000 && !e[1].down && e[2].at == 2500 &&
              e[3].at == 2500 + DefaultPressMs && Duration(e) == 2560,
          "times follow the steps one after another");

    Check(Steps(R"([{"key":"Shift","down":true},{"key":"W","hold":100}])", e, error) && e.size() == 4 &&
              e.back().vk == VK_LSHIFT && !e.back().down && e.back().at == 100,
          "a key left down is let up at the end");
    Check(Steps(R"([{"key":"Shift","down":true},{"key":"Shift","up":true}])", e, error) && e.size() == 2,
          "a key let up by a step is not let up again");

    Check(Steps(R"([{"mouse":{"dx":300,"dy":-30,"over":100}}])", e, error) && e.size() == 10, "a move over 100 ms: 10 pieces");
    int sx = 0, sy = 0;
    for (const auto& m : e)
    {
        sx += m.dx;
        sy += m.dy;
    }
    Check(sx == 300 && sy == -30 && e.back().at == 90, "the pieces add up to the whole move");
    Check(Steps(R"([{"mouse":{"dx":200}}])", e, error) && e.size() == 1 && e[0].dx == 200 && e[0].dy == 0,
          "a move with no over: one event");

    Check(Steps(R"([{"click":"right","hold":200},{"wheel":-2}])", e, error) && e.size() == 3 && e[0].button == 1 &&
              e[0].down && !e[1].down && e[1].at == 200 && e[2].wheel == -240,
          "a click held and the wheel");
    Check(Steps(R"([{"click":"left","down":true}])", e, error) && e.size() == 2 && !e[1].down, "a button left down is let up");

    Check(!Steps(R"([])", e, error), "no steps refused");
    Check(!Steps(R"([{"key":"Nope"}])", e, error) && error.find("step 1") == 0, "an unknown key refused, by step");
    Check(!Steps(R"([{"click":"thumb"}])", e, error), "an unknown button refused");
    Check(!Steps(R"([{"wait":40000},{"wait":30000}])", e, error), "over 60 s refused");
    Check(!Steps(R"([{"wheel":0}])", e, error), "a wheel of 0 refused");
    Check(!Steps(R"([{"jump":true}])", e, error), "a step of no kind refused");

    UINT size = 0;
    const HANDLE device = reinterpret_cast<HANDLE>(0x1234);
    Event key{Event::Kind::Key, 0, VK_LSHIFT, true};
    RAWINPUT r = MakeRaw(key, device, size);
    Check(r.header.dwType == RIM_TYPEKEYBOARD && r.header.hDevice == device && r.header.dwSize == size &&
              size == sizeof(RAWINPUTHEADER) + sizeof(RAWKEYBOARD),
          "a key's raw record: type, device, size");
    Check(r.data.keyboard.VKey == VK_SHIFT && r.data.keyboard.Flags == RI_KEY_MAKE && r.data.keyboard.Message == WM_KEYDOWN &&
              r.data.keyboard.MakeCode == 0x2A,
          "left Shift as a keyboard sends it: VK_SHIFT, scan 0x2A, make");
    Event up{Event::Kind::Key, 0, VK_UP, false};
    r = MakeRaw(up, device, size);
    Check(r.data.keyboard.Flags == (RI_KEY_BREAK | RI_KEY_E0) && r.data.keyboard.Message == WM_KEYUP, "an arrow's break is E0");

    Event move{Event::Kind::Move};
    move.dx = -5;
    move.dy = 7;
    r = MakeRaw(move, device, size);
    Check(r.header.dwType == RIM_TYPEMOUSE && size == sizeof(RAWINPUTHEADER) + sizeof(RAWMOUSE) &&
              r.data.mouse.usFlags == MOUSE_MOVE_RELATIVE && r.data.mouse.lLastX == -5 && r.data.mouse.lLastY == 7,
          "a move's raw record is relative");
    Event wheel{Event::Kind::Wheel};
    wheel.wheel = -120;
    r = MakeRaw(wheel, device, size);
    Check(r.data.mouse.usButtonFlags == RI_MOUSE_WHEEL && static_cast<SHORT>(r.data.mouse.usButtonData) == -120,
          "the wheel's raw record");

    Check(KeyLParam('W', true) == (1 | (0x11 << 16)), "W down: repeat 1, scan 0x11");
    Check((KeyLParam(VK_RIGHT, false) >> 24 & 1) && (KeyLParam(VK_RIGHT, false) >> 30 & 3) == 3, "an arrow up: extended, up bits");

    alignas(8) uint8_t buffer[256] = {};
    RAWINPUT k1 = MakeRaw(key, device, size);
    size_t used = AppendRecord(buffer, 0, sizeof(buffer), k1);
    Check(used == size, "the first record at the start");
    RAWINPUT m1 = MakeRaw(move, device, size);
    const size_t used2 = AppendRecord(buffer, used, sizeof(buffer), m1);
    Check(used2 == ((used + 7) & ~size_t(7)) + size, "the next record on an 8-byte boundary");
    Check(UsedBytes(buffer, 2) == ((used2 + 7) & ~size_t(7)), "walking two records finds where they end");
    Check(reinterpret_cast<RAWINPUT*>(buffer + ((used + 7) & ~size_t(7)))->data.mouse.lLastY == 7, "the second record reads back");
    Check(AppendRecord(buffer, 240, sizeof(buffer), k1) == 0, "no room: not appended");

    std::printf("%s\n", g_failed ? "SOME FAILED" : "all passed");
    return g_failed ? 1 : 0;
}
