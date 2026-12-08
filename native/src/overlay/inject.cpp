// Input to the game, the #57 step 3 spike (docs/game-tests.md, "Step 3: input spike"). REDcode's
// docked game often has no focus, so input sent to Windows' focus misses it. The plugin is inside
// the game and owns its window procedure (input.cpp), so it tries three routes and counts what the
// game reads:
//
//   raw      a WM_INPUT posted to the game's window with a made-up handle; the game's own
//            GetRawInputData call for that handle is answered with the record made here
//   buffer   the record added to what the game's next GetRawInputBuffer call reads
//   message  the legacy WM_KEYDOWN, WM_KEYUP, WM_MOUSEMOVE and button messages, posted
//
// GetRawInputData and GetRawInputBuffer (user32) are hooked through RED4ext's hooking at the first
// input.inject or input.state, and counted by caller (the game's own code or anything else), so the
// spike says where the game takes its input whichever route moves V.
//
// Bridge methods, on the game thread:
//   input.devices   the raw input devices the game's window registered (flags such as NOLEGACY,
//                   INPUTSINK), and whether the game is in front
//   input.inject    { route, steps, sink? }: plays the steps (inject.hpp) on a thread of its own;
//                   refused while F10's interactive mode takes the keys or another play runs
//   input.state     the counts, the play under way, and the callers of the hooked reads
//   input.stop      ends a play, letting up every key and button still down
// Experimental and unguarded: a later step puts it behind the ask or a test session.

#include "inject.hpp"
#include "overlay.hpp"

#include <intrin.h>

#include <array>
#include <atomic>
#include <cstdio>
#include <cwchar>
#include <deque>
#include <mutex>
#include <thread>

namespace rednode::overlay::detail
{
namespace
{
using inject::Event;

using GetRawInputDataFn = UINT(WINAPI*)(HRAWINPUT, UINT, LPVOID, PUINT, UINT);
using GetRawInputBufferFn = UINT(WINAPI*)(PRAWINPUT, PUINT, UINT);

constexpr uintptr_t FakeBase = 0x7ED00000;
constexpr size_t FakeCount = 256;

GetRawInputDataFn g_dataOriginal = nullptr;
GetRawInputBufferFn g_bufferOriginal = nullptr;
void* g_dataAt = nullptr;
void* g_bufferAt = nullptr;
bool g_attachTried = false;

// The records behind the made-up handles, in a ring: a handle is good until 256 more are made.
std::mutex g_lock;
std::array<RAWINPUT, FakeCount> g_fakes{};
std::array<UINT, FakeCount> g_fakeSizes{};
size_t g_nextFake = 0;
std::deque<std::pair<RAWINPUT, UINT>> g_pending; // the buffer route's records, oldest first

struct Counts
{
    std::atomic<uint32_t> fakeReadsGame{0};  // GetRawInputData for a made-up handle, from the game's code
    std::atomic<uint32_t> fakeReadsOther{0}; // ... from anything else
    std::atomic<uint32_t> realReadsGame{0};  // GetRawInputData for a real handle, from the game's code
    std::atomic<uint32_t> bufferCallsGame{0}; // GetRawInputBuffer from the game's code
    std::atomic<uint32_t> bufferCallsOther{0};
    std::atomic<uint32_t> bufferAdded{0};     // records the buffer route added to a game read
    std::atomic<uint32_t> posted{0};          // messages posted to the game's window
    std::atomic<uint32_t> played{0};          // events played
};
Counts g_counts;
std::atomic<uintptr_t> g_firstFakeCaller{0}; // where the game's code first read a made-up handle
std::atomic<uintptr_t> g_firstRealCaller{0};
std::atomic<uintptr_t> g_firstBufferCaller{0};

std::atomic<bool> g_playing{false};
std::atomic<bool> g_stop{false};
std::string g_playRoute; // the play under way, for input.state (game thread only)

uintptr_t g_imageStart = 0, g_imageEnd = 0;

void FindImage()
{
    if (g_imageStart)
        return;
    const auto base = reinterpret_cast<uintptr_t>(GetModuleHandleW(nullptr));
    const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(base);
    const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS*>(base + dos->e_lfanew);
    g_imageStart = base;
    g_imageEnd = base + nt->OptionalHeader.SizeOfImage;
}

bool FromGame(uintptr_t aAt)
{
    return aAt >= g_imageStart && aAt < g_imageEnd;
}

std::string Rel(uintptr_t aAt)
{
    if (!aAt)
        return "null";
    char text[48];
    if (FromGame(aAt))
        std::snprintf(text, sizeof(text), "\"+0x%llx\"", static_cast<unsigned long long>(aAt - g_imageStart));
    else
    {
        HMODULE module = nullptr;
        wchar_t name[MAX_PATH] = L"?";
        if (GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                               reinterpret_cast<LPCWSTR>(aAt), &module))
            GetModuleFileNameW(module, name, MAX_PATH);
        const wchar_t* base = wcsrchr(name, L'\\');
        std::snprintf(text, sizeof(text), "\"%ls\"", base ? base + 1 : name);
    }
    return text;
}

bool IsFake(HRAWINPUT aHandle)
{
    const auto h = reinterpret_cast<uintptr_t>(aHandle);
    return h >= FakeBase && h < FakeBase + FakeCount;
}

UINT WINAPI DataDetour(HRAWINPUT aHandle, UINT aCommand, LPVOID aData, PUINT aSize, UINT aHeaderSize)
{
    const auto caller = reinterpret_cast<uintptr_t>(_ReturnAddress());
    if (!IsFake(aHandle))
    {
        if (FromGame(caller))
        {
            g_counts.realReadsGame += 1;
            uintptr_t none = 0;
            g_firstRealCaller.compare_exchange_strong(none, caller);
        }
        return g_dataOriginal(aHandle, aCommand, aData, aSize, aHeaderSize);
    }
    if (FromGame(caller))
    {
        g_counts.fakeReadsGame += 1;
        uintptr_t none = 0;
        g_firstFakeCaller.compare_exchange_strong(none, caller);
    }
    else
        g_counts.fakeReadsOther += 1;
    if (!aSize || aHeaderSize != sizeof(RAWINPUTHEADER))
    {
        SetLastError(ERROR_INVALID_PARAMETER);
        return UINT(-1);
    }
    const size_t i = reinterpret_cast<uintptr_t>(aHandle) - FakeBase;
    RAWINPUT record;
    UINT size;
    {
        std::scoped_lock lock(g_lock);
        record = g_fakes[i];
        size = g_fakeSizes[i];
    }
    const UINT want = aCommand == RID_HEADER ? static_cast<UINT>(sizeof(RAWINPUTHEADER)) : size;
    if (!aData)
    {
        *aSize = want;
        return 0;
    }
    if (*aSize < want)
    {
        SetLastError(ERROR_INSUFFICIENT_BUFFER);
        return UINT(-1);
    }
    std::memcpy(aData, &record, want);
    return want;
}

UINT WINAPI BufferDetour(PRAWINPUT aData, PUINT aSize, UINT aHeaderSize)
{
    const auto caller = reinterpret_cast<uintptr_t>(_ReturnAddress());
    if (FromGame(caller))
    {
        g_counts.bufferCallsGame += 1;
        uintptr_t none = 0;
        g_firstBufferCaller.compare_exchange_strong(none, caller);
    }
    else
        g_counts.bufferCallsOther += 1;
    const UINT capacity = aSize ? *aSize : 0;
    const UINT count = g_bufferOriginal(aData, aSize, aHeaderSize);
    if (!FromGame(caller) || !aSize || count == UINT(-1) || aHeaderSize != sizeof(RAWINPUTHEADER))
        return count;
    std::scoped_lock lock(g_lock);
    if (g_pending.empty())
        return count;
    if (!aData)
    {
        // A size query: say there is at least the next record waiting.
        if (*aSize == 0)
            *aSize = g_pending.front().second;
        return count;
    }
    auto* bytes = reinterpret_cast<uint8_t*>(aData);
    size_t used = inject::UsedBytes(bytes, count);
    UINT added = 0;
    while (!g_pending.empty())
    {
        const size_t next = inject::AppendRecord(bytes, used, capacity, g_pending.front().first);
        if (!next)
            break;
        used = next;
        g_pending.pop_front();
        ++added;
    }
    g_counts.bufferAdded += added;
    return count + added;
}

bool Attach(std::string& aError)
{
    if (g_dataOriginal && g_bufferOriginal)
        return true;
    if (g_attachTried)
    {
        aError = "the input hooks did not attach (see the plugin log)";
        return false;
    }
    g_attachTried = true;
    FindImage();
    const auto* sdk = GetSdk();
    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    if (!sdk || !sdk->hooking || !user32)
    {
        aError = "RED4ext's hooking or user32 is not available";
        return false;
    }
    g_dataAt = reinterpret_cast<void*>(GetProcAddress(user32, "GetRawInputData"));
    g_bufferAt = reinterpret_cast<void*>(GetProcAddress(user32, "GetRawInputBuffer"));
    const bool data = g_dataAt && sdk->hooking->Attach(GetHandle(), g_dataAt, reinterpret_cast<void*>(&DataDetour),
                                                        reinterpret_cast<void**>(&g_dataOriginal));
    const bool buffer = g_bufferAt && sdk->hooking->Attach(GetHandle(), g_bufferAt, reinterpret_cast<void*>(&BufferDetour),
                                                            reinterpret_cast<void**>(&g_bufferOriginal));
    Log("Input spike: GetRawInputData %s, GetRawInputBuffer %s", data ? "hooked" : "NOT hooked",
        buffer ? "hooked" : "NOT hooked");
    if (!data || !buffer)
    {
        aError = "RED4ext could not hook GetRawInputData and GetRawInputBuffer (see the plugin log)";
        return false;
    }
    return true;
}

HANDLE FirstDevice(DWORD aType)
{
    UINT count = 0;
    if (GetRawInputDeviceList(nullptr, &count, sizeof(RAWINPUTDEVICELIST)) != 0 || !count)
        return nullptr;
    std::vector<RAWINPUTDEVICELIST> list(count);
    if (GetRawInputDeviceList(list.data(), &count, sizeof(RAWINPUTDEVICELIST)) == UINT(-1))
        return nullptr;
    for (UINT i = 0; i < count; ++i)
    {
        if (list[i].dwType == aType)
            return list[i].hDevice;
    }
    return nullptr;
}

bool InFront(HWND aWindow)
{
    return aWindow && GetForegroundWindow() == aWindow;
}

// The legacy message for an event. Mouse messages name a place in the window's client area: the
// centre, moved by the play's moves so far.
void PostMessageFor(HWND aWindow, const Event& aE, POINT& aAt)
{
    const WPARAM held = 0;
    auto post = [&](UINT aMsg, WPARAM aW, LPARAM aL) {
        if (PostMessageW(aWindow, aMsg, aW, aL))
            g_counts.posted += 1;
    };
    switch (aE.kind)
    {
    case Event::Kind::Key:
    {
        const bool sys = aE.vk == VK_LMENU || aE.vk == VK_RMENU || aE.vk == VK_F10;
        post(aE.down ? (sys ? WM_SYSKEYDOWN : WM_KEYDOWN) : (sys ? WM_SYSKEYUP : WM_KEYUP), aE.vk,
             inject::KeyLParam(aE.vk, aE.down));
        break;
    }
    case Event::Kind::Move:
        aAt.x += aE.dx;
        aAt.y += aE.dy;
        post(WM_MOUSEMOVE, held, MAKELPARAM(aAt.x, aAt.y));
        break;
    case Event::Kind::Button:
    {
        static constexpr UINT downs[] = {WM_LBUTTONDOWN, WM_RBUTTONDOWN, WM_MBUTTONDOWN};
        static constexpr UINT ups[] = {WM_LBUTTONUP, WM_RBUTTONUP, WM_MBUTTONUP};
        static constexpr WPARAM keys[] = {MK_LBUTTON, MK_RBUTTON, MK_MBUTTON};
        post(aE.down ? downs[aE.button] : ups[aE.button], aE.down ? keys[aE.button] : 0, MAKELPARAM(aAt.x, aAt.y));
        break;
    }
    case Event::Kind::Wheel:
    {
        POINT screen = aAt;
        ClientToScreen(aWindow, &screen);
        post(WM_MOUSEWHEEL, MAKEWPARAM(0, static_cast<SHORT>(aE.wheel)), MAKELPARAM(screen.x, screen.y));
        break;
    }
    }
}

void Deliver(HWND aWindow, const std::string& aRoute, bool aSink, const Event& aE, HANDLE aKeyboard, HANDLE aMouse,
             POINT& aAt)
{
    g_counts.played += 1;
    if (aRoute == "message")
    {
        PostMessageFor(aWindow, aE, aAt);
        return;
    }
    UINT size = 0;
    RAWINPUT record = inject::MakeRaw(aE, aE.kind == Event::Kind::Key ? aKeyboard : aMouse, size);
    if (aSink)
        record.header.wParam = RIM_INPUTSINK;
    if (aRoute == "buffer")
    {
        std::scoped_lock lock(g_lock);
        if (g_pending.size() < 1024)
            g_pending.emplace_back(record, size);
        return;
    }
    size_t i;
    {
        std::scoped_lock lock(g_lock);
        i = g_nextFake;
        g_nextFake = (g_nextFake + 1) % FakeCount;
        g_fakes[i] = record;
        g_fakeSizes[i] = size;
    }
    if (PostMessageW(aWindow, WM_INPUT, aSink ? RIM_INPUTSINK : RIM_INPUT, static_cast<LPARAM>(FakeBase + i)))
        g_counts.posted += 1;
}

std::string CountsJson()
{
    char text[700];
    std::snprintf(text, sizeof(text),
                  "{\"played\":%u,\"posted\":%u,\"rawFakeReadsByGame\":%u,\"rawFakeReadsByOthers\":%u,"
                  "\"rawRealReadsByGame\":%u,\"bufferCallsByGame\":%u,\"bufferCallsByOthers\":%u,\"bufferAdded\":%u}",
                  g_counts.played.load(), g_counts.posted.load(), g_counts.fakeReadsGame.load(),
                  g_counts.fakeReadsOther.load(), g_counts.realReadsGame.load(), g_counts.bufferCallsGame.load(),
                  g_counts.bufferCallsOther.load(), g_counts.bufferAdded.load());
    return text;
}

void Play(HWND aWindow, std::string aRoute, bool aSink, std::vector<Event> aEvents)
{
    const HANDLE keyboard = FirstDevice(RIM_TYPEKEYBOARD);
    const HANDLE mouse = FirstDevice(RIM_TYPEMOUSE);
    RECT client{};
    GetClientRect(aWindow, &client);
    POINT at{(client.right - client.left) / 2, (client.bottom - client.top) / 2};
    const bool frontAtStart = InFront(aWindow);
    const ULONGLONG start = GetTickCount64();
    std::vector<UINT> down;
    std::vector<int> buttons;
    size_t done = 0;
    for (const auto& e : aEvents)
    {
        while (!g_stop.load())
        {
            const auto now = static_cast<int>(GetTickCount64() - start);
            if (now >= e.at)
                break;
            Sleep(static_cast<DWORD>(std::min(e.at - now, 10)));
        }
        if (g_stop.load())
            break;
        Deliver(aWindow, aRoute, aSink, e, keyboard, mouse, at);
        if (e.kind == Event::Kind::Key)
            e.down ? down.push_back(e.vk) : (void)down.erase(std::remove(down.begin(), down.end(), e.vk), down.end());
        if (e.kind == Event::Kind::Button)
            e.down ? buttons.push_back(e.button)
                   : (void)buttons.erase(std::remove(buttons.begin(), buttons.end(), e.button), buttons.end());
        ++done;
    }
    // Stopped part way: let up what is still down.
    for (UINT vk : down)
        Deliver(aWindow, aRoute, aSink, Event{Event::Kind::Key, 0, vk, false}, keyboard, mouse, at);
    for (int b : buttons)
    {
        Event e{Event::Kind::Button};
        e.button = b;
        Deliver(aWindow, aRoute, aSink, e, keyboard, mouse, at);
    }
    Log("Input spike: %s play %s after %llu ms, %zu of %zu events; the game was %s at the start and %s at the end; %s",
        aRoute.c_str(), g_stop.load() ? "stopped" : "done", static_cast<unsigned long long>(GetTickCount64() - start),
        done, aEvents.size(), frontAtStart ? "in front" : "NOT in front", InFront(aWindow) ? "in front" : "NOT in front",
        CountsJson().c_str());
    g_playing = false;
}

std::string DevicesJson(HWND aWindow)
{
    UINT count = 0;
    GetRegisteredRawInputDevices(nullptr, &count, sizeof(RAWINPUTDEVICE));
    std::vector<RAWINPUTDEVICE> list(count);
    if (count && GetRegisteredRawInputDevices(list.data(), &count, sizeof(RAWINPUTDEVICE)) == UINT(-1))
        count = 0;
    std::string out = "{\"inFront\":" + std::string(InFront(aWindow) ? "true" : "false") + ",\"registered\":[";
    for (UINT i = 0; i < count; ++i)
    {
        const auto& d = list[i];
        std::string flags;
        auto flag = [&](DWORD aBit, const char* aName) {
            if (d.dwFlags & aBit)
                flags += std::string(flags.empty() ? "" : ",") + "\"" + aName + "\"";
        };
        flag(RIDEV_NOLEGACY, "NOLEGACY");
        flag(RIDEV_INPUTSINK, "INPUTSINK");
        flag(RIDEV_EXINPUTSINK, "EXINPUTSINK");
        flag(RIDEV_CAPTUREMOUSE, "CAPTUREMOUSE");
        flag(RIDEV_NOHOTKEYS, "NOHOTKEYS");
        flag(RIDEV_APPKEYS, "APPKEYS");
        flag(RIDEV_DEVNOTIFY, "DEVNOTIFY");
        const char* what = d.usUsagePage == 1 && d.usUsage == 6   ? "keyboard"
                           : d.usUsagePage == 1 && d.usUsage == 2 ? "mouse"
                           : d.usUsagePage == 1 && d.usUsage == 5 ? "gamepad"
                           : d.usUsagePage == 1 && d.usUsage == 4 ? "joystick"
                                                                  : "other";
        char item[200];
        std::snprintf(item, sizeof(item), "%s{\"what\":\"%s\",\"page\":%u,\"usage\":%u,\"toGameWindow\":%s,\"flags\":[",
                      i ? "," : "", what, d.usUsagePage, d.usUsage, d.hwndTarget == aWindow ? "true" : "false");
        out += item + flags + "]}";
    }
    return out + "]}";
}
} // namespace

bool IsInjectedRaw(LPARAM aHandle)
{
    return IsFake(reinterpret_cast<HRAWINPUT>(aHandle));
}

bool IsInjectMethod(const std::string& aMethod)
{
    return aMethod == "input.devices" || aMethod == "input.inject" || aMethod == "input.state" ||
           aMethod == "input.stop";
}

std::string Inject(const std::string& aMethod, const json::Value& aParams, std::string& aError)
{
    const HWND window = InputWindow();
    if (!window)
    {
        aError = "the game's window is not hooked yet";
        return {};
    }
    if (aMethod == "input.devices")
        return DevicesJson(window);
    if (aMethod == "input.stop")
    {
        const bool was = g_playing.load();
        g_stop = true;
        return std::string("{\"stopped\":") + (was ? "true" : "false") + "}";
    }
    if (!Attach(aError))
        return {};
    if (aMethod == "input.state")
    {
        return "{\"playing\":" + std::string(g_playing.load() ? JsonString(g_playRoute) : "null") +
               ",\"inFront\":" + (InFront(window) ? "true" : "false") + ",\"counts\":" + CountsJson() +
               ",\"firstCallers\":{\"rawFake\":" + Rel(g_firstFakeCaller.load()) + ",\"rawReal\":" +
               Rel(g_firstRealCaller.load()) + ",\"buffer\":" + Rel(g_firstBufferCaller.load()) + "}}";
    }

    // input.inject
    std::string route = "raw";
    if (const auto* r = aParams.Get("route"); r && r->kind == json::Value::Kind::String)
        route = r->text;
    if (route != "raw" && route != "buffer" && route != "message")
    {
        aError = "route must be \"raw\", \"buffer\" or \"message\"";
        return {};
    }
    const auto* steps = aParams.Get("steps");
    std::vector<Event> events;
    if (!steps || !inject::Timeline(*steps, events, aError))
    {
        if (aError.empty())
            aError = "input.inject needs steps";
        return {};
    }
    if (GetMode() == Mode::Interactive)
    {
        aError = "F10's interactive mode takes the keys: close it first";
        return {};
    }
    bool expected = false;
    if (!g_playing.compare_exchange_strong(expected, true))
    {
        aError = "another play is under way: wait for it or call input.stop";
        return {};
    }
    const auto* sink = aParams.Get("sink");
    const bool asSink = sink && sink->kind == json::Value::Kind::Bool && sink->boolean;
    g_stop = false;
    g_playRoute = route;
    const int ms = inject::Duration(events);
    const size_t n = events.size();
    Log("Input spike: %s play of %zu events over %d ms%s; the game is %s", route.c_str(), n, ms,
        asSink ? " (marked INPUTSINK)" : "", InFront(window) ? "in front" : "NOT in front");
    std::thread(Play, window, route, asSink, std::move(events)).detach();
    return "{\"route\":" + JsonString(route) + ",\"events\":" + std::to_string(n) + ",\"ms\":" + std::to_string(ms) +
           ",\"inFront\":" + (InFront(window) ? "true" : "false") + "}";
}

void StopInject()
{
    g_stop = true;
    for (int i = 0; i < 50 && g_playing.load(); ++i)
        Sleep(10);
    const auto* sdk = GetSdk();
    if (!sdk || !sdk->hooking)
        return;
    if (g_dataOriginal)
        sdk->hooking->Detach(GetHandle(), g_dataAt);
    if (g_bufferOriginal)
        sdk->hooking->Detach(GetHandle(), g_bufferAt);
    g_dataOriginal = nullptr;
    g_bufferOriginal = nullptr;
}
} // namespace rednode::overlay::detail
