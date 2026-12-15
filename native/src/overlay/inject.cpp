// Input to the game, for tests run by an assistant (#57 step 3, docs/game-tests.md, "Step 3"):
// keys, mouse moves, clicks and the wheel played into the game, in front or not. The spike
// (2026-12-11, game 2.51) found that the game reads every WM_INPUT with GetRawInputData and takes
// neither GetRawInputBuffer nor the legacy key messages, so there is one route: a WM_INPUT posted
// to the game's window with a made-up handle, and the game's own GetRawInputData call for that
// handle answered with the record made here.
//
// GetRawInputData (user32) is hooked through RED4ext's hooking at the first play.
//
// Bridge methods, on the game thread. Only the host calls them, for the MCP tool game_input, which
// asks the player first or runs in a test session; the host refuses them from packages.
//   input.play   { steps }: plays the steps (inject.hpp) on a thread of its own. Refused while
//                F10's interactive mode takes the keys, or another play runs. Answers
//                { play, events, ms, inFront }
//   input.state  { playing: id | null, last: { play, events, done, ms, why, readByGame, ... } }
//   input.stop   ends the play, letting up every key and button still down
// F10 going interactive during a play ends it too: the player takes over.

#include "inject.hpp"
#include "overlay.hpp"

#include <intrin.h>

#include <array>
#include <atomic>
#include <cstdio>
#include <mutex>
#include <thread>

namespace rednode::overlay::detail
{
namespace
{
using inject::Event;

using GetRawInputDataFn = UINT(WINAPI*)(HRAWINPUT, UINT, LPVOID, PUINT, UINT);

constexpr uintptr_t FakeBase = 0x7ED00000;
constexpr size_t FakeCount = 256;
constexpr int MaxWaiting = 64;         // records posted and not read yet: more would overrun the ring
constexpr ULONGLONG NotReadingMs = 10000; // the game reading nothing for this long ends the play

GetRawInputDataFn g_dataOriginal = nullptr;
void* g_dataAt = nullptr;
bool g_attachTried = false;

// The records behind the made-up handles, in a ring: a handle is good until 256 more are made.
std::mutex g_lock;
std::array<RAWINPUT, FakeCount> g_fakes{};
std::array<UINT, FakeCount> g_fakeSizes{};
size_t g_nextFake = 0;
std::array<std::atomic<bool>, FakeCount> g_unread{}; // posted, and not read by the game yet
std::atomic<int> g_waiting{0};                       // how many of them
std::atomic<uint32_t> g_readByGame{0};               // this play's records the game read

std::atomic<bool> g_playing{false};
std::atomic<bool> g_stop{false};
uint32_t g_playId = 0; // game thread only

// How the last play ended, for input.state.
struct Ended
{
    uint32_t play = 0;
    size_t events = 0, done = 0;
    ULONGLONG ms = 0;
    const char* why = "";
    uint32_t posted = 0, readByGame = 0;
    bool frontAtStart = false, frontAtEnd = false;
};
std::mutex g_endedLock;
Ended g_ended;

uintptr_t g_imageStart = 0, g_imageEnd = 0;

void FindImage()
{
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

bool IsFake(HRAWINPUT aHandle)
{
    const auto h = reinterpret_cast<uintptr_t>(aHandle);
    return h >= FakeBase && h < FakeBase + FakeCount;
}

UINT WINAPI DataDetour(HRAWINPUT aHandle, UINT aCommand, LPVOID aData, PUINT aSize, UINT aHeaderSize)
{
    if (!IsFake(aHandle))
        return g_dataOriginal(aHandle, aCommand, aData, aSize, aHeaderSize);
    const bool game = FromGame(reinterpret_cast<uintptr_t>(_ReturnAddress()));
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
    if (game && aCommand == RID_INPUT && g_unread[i].exchange(false))
    {
        g_waiting -= 1;
        g_readByGame += 1;
    }
    return want;
}

bool Attach(std::string& aError)
{
    if (g_dataOriginal)
        return true;
    if (g_attachTried)
    {
        aError = "the input hook did not attach (see the plugin log)";
        return false;
    }
    g_attachTried = true;
    FindImage();
    const auto* sdk = GetSdk();
    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    if (sdk && sdk->hooking && user32)
        g_dataAt = reinterpret_cast<void*>(GetProcAddress(user32, "GetRawInputData"));
    const bool data = g_dataAt && sdk->hooking->Attach(GetHandle(), g_dataAt, reinterpret_cast<void*>(&DataDetour),
                                                       reinterpret_cast<void**>(&g_dataOriginal));
    Log("Input: GetRawInputData %s", data ? "hooked" : "NOT hooked");
    if (!data)
        aError = "RED4ext could not hook GetRawInputData (see the plugin log)";
    return data;
}

HANDLE FirstDevice(DWORD aType)
{
    UINT count = 0;
    if (GetRawInputDeviceList(nullptr, &count, sizeof(RAWINPUTDEVICELIST)) != 0 || !count)
        return nullptr;
    std::vector<RAWINPUTDEVICELIST> list(count);
    count = GetRawInputDeviceList(list.data(), &count, sizeof(RAWINPUTDEVICELIST));
    if (count == UINT(-1))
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

// One event to the game's window. Answers whether it was posted.
bool Deliver(HWND aWindow, const Event& aE, HANDLE aDevice)
{
    UINT size = 0;
    const RAWINPUT record = inject::MakeRaw(aE, aDevice, size);
    size_t i;
    {
        std::scoped_lock lock(g_lock);
        i = g_nextFake;
        g_nextFake = (g_nextFake + 1) % FakeCount;
        g_fakes[i] = record;
        g_fakeSizes[i] = size;
    }
    if (!g_unread[i].exchange(true))
        g_waiting += 1;
    if (PostMessageW(aWindow, WM_INPUT, RIM_INPUT, static_cast<LPARAM>(FakeBase + i)))
        return true;
    if (g_unread[i].exchange(false))
        g_waiting -= 1;
    return false;
}

void Play(HWND aWindow, uint32_t aId, std::vector<Event> aEvents)
{
    const HANDLE keyboard = FirstDevice(RIM_TYPEKEYBOARD);
    const HANDLE mouse = FirstDevice(RIM_TYPEMOUSE);
    Ended end;
    end.play = aId;
    end.events = aEvents.size();
    end.frontAtStart = InFront(aWindow);
    end.why = "done";
    const ULONGLONG began = GetTickCount64();
    ULONGLONG start = began; // moved on by the time spent waiting for the game to read
    std::vector<UINT> down;
    std::vector<int> buttons;
    auto send = [&](const Event& aE) {
        if (Deliver(aWindow, aE, aE.kind == Event::Kind::Key ? keyboard : mouse))
            end.posted += 1;
    };
    // Whether the play goes on; says why not.
    auto goesOn = [&] {
        if (g_stop.load())
            end.why = "stopped";
        else if (GetMode() == Mode::Interactive)
            end.why = "the player opened F10";
        else
            return true;
        return false;
    };
    bool going = true;
    for (const auto& e : aEvents)
    {
        while ((going = goesOn()))
        {
            const auto now = static_cast<int>(GetTickCount64() - start);
            if (now >= e.at)
                break;
            Sleep(static_cast<DWORD>(std::min(e.at - now, 10)));
        }
        // A game that reads nothing (it hangs, or loads) would lose what comes next: wait for it.
        const ULONGLONG from = GetTickCount64();
        while (going && g_waiting.load() >= MaxWaiting && (going = goesOn()))
        {
            if (GetTickCount64() - from > NotReadingMs)
            {
                end.why = "the game did not read the input for 10 s";
                going = false;
                break;
            }
            Sleep(5);
        }
        start += GetTickCount64() - from;
        if (!going)
            break;
        send(e);
        if (e.kind == Event::Kind::Key)
        {
            down.erase(std::remove(down.begin(), down.end(), e.vk), down.end());
            if (e.down)
                down.push_back(e.vk);
        }
        if (e.kind == Event::Kind::Button)
        {
            buttons.erase(std::remove(buttons.begin(), buttons.end(), e.button), buttons.end());
            if (e.down)
                buttons.push_back(e.button);
        }
        ++end.done;
    }
    // Ended part way: let up what is still down.
    for (UINT vk : down)
        send(Event{Event::Kind::Key, 0, vk, false});
    for (int b : buttons)
    {
        Event e{Event::Kind::Button};
        e.button = b;
        send(e);
    }
    // The game's next frames read the last of it, so the count below is whole.
    for (int i = 0; i < 100 && g_waiting.load() > 0; ++i)
        Sleep(10);
    end.ms = GetTickCount64() - began;
    end.readByGame = g_readByGame.load();
    end.frontAtEnd = InFront(aWindow);
    Log("Input: play %u: %s after %llu ms, %zu of %zu events, %u of %u read by the game; the game was %s", aId, end.why,
        static_cast<unsigned long long>(end.ms), end.done, end.events, end.readByGame, end.posted,
        end.frontAtStart && end.frontAtEnd ? "in front" : end.frontAtStart || end.frontAtEnd ? "in front part of it" : "not in front");
    {
        std::scoped_lock lock(g_endedLock);
        g_ended = end;
    }
    g_playing = false;
}

std::string EndedJson()
{
    std::scoped_lock lock(g_endedLock);
    if (!g_ended.play)
        return "null";
    char text[320];
    std::snprintf(text, sizeof(text),
                  "{\"play\":%u,\"events\":%zu,\"done\":%zu,\"ms\":%llu,\"why\":\"%s\",\"posted\":%u,\"readByGame\":%u,"
                  "\"inFront\":%s}",
                  g_ended.play, g_ended.events, g_ended.done, static_cast<unsigned long long>(g_ended.ms), g_ended.why,
                  g_ended.posted, g_ended.readByGame, g_ended.frontAtStart && g_ended.frontAtEnd ? "true" : "false");
    return text;
}
} // namespace

bool IsInjectedRaw(LPARAM aHandle)
{
    return IsFake(reinterpret_cast<HRAWINPUT>(aHandle));
}

bool IsInjectMethod(const std::string& aMethod)
{
    return aMethod == "input.play" || aMethod == "input.state" || aMethod == "input.stop";
}

std::string Inject(const std::string& aMethod, const json::Value& aParams, std::string& aError)
{
    if (aMethod == "input.stop")
    {
        const bool was = g_playing.load();
        g_stop = true;
        return std::string("{\"stopped\":") + (was ? "true" : "false") + "}";
    }
    if (aMethod == "input.state")
    {
        const bool playing = g_playing.load();
        return "{\"playing\":" + (playing ? std::to_string(g_playId) : std::string("null")) + ",\"last\":" + EndedJson() + "}";
    }

    // input.play
    const HWND window = InputWindow();
    if (!window)
    {
        aError = "the game's window is not hooked yet";
        return {};
    }
    const auto* steps = aParams.Get("steps");
    std::vector<Event> events;
    if (!steps || !inject::Timeline(*steps, events, aError))
    {
        if (aError.empty())
            aError = "input.play needs steps";
        return {};
    }
    if (GetMode() == Mode::Interactive)
    {
        aError = "F10's windows are open and take the keys";
        return {};
    }
    if (!Attach(aError))
        return {};
    bool expected = false;
    if (!g_playing.compare_exchange_strong(expected, true))
    {
        aError = "another play is under way";
        return {};
    }
    g_stop = false;
    for (auto& u : g_unread)
        u = false;
    g_waiting = 0;
    g_readByGame = 0;
    g_playId += 1;
    const int ms = inject::Duration(events);
    const size_t n = events.size();
    const bool front = InFront(window);
    Log("Input: play %u: %zu events over %d ms; the game is %s", g_playId, n, ms, front ? "in front" : "not in front");
    std::thread(Play, window, g_playId, std::move(events)).detach();
    return "{\"play\":" + std::to_string(g_playId) + ",\"events\":" + std::to_string(n) + ",\"ms\":" + std::to_string(ms) +
           ",\"inFront\":" + (front ? "true" : "false") + "}";
}

void StopInject()
{
    g_stop = true;
    for (int i = 0; i < 150 && g_playing.load(); ++i)
        Sleep(10);
    const auto* sdk = GetSdk();
    if (sdk && sdk->hooking && g_dataOriginal)
        sdk->hooking->Detach(GetHandle(), g_dataAt);
    g_dataOriginal = nullptr;
}
} // namespace rednode::overlay::detail
