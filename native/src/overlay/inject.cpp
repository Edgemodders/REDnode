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
//   input.stop   ends the play, letting up every key and button still down, and lets go of a
//                held point
// F10 going interactive during a play ends it too: the player takes over.
//
// The game's menu cursor (a point step, 0.107.0): the game reads it in two small functions,
// GetCursorPos then ScreenToClient with its window (2.51: +0xa81480 in floats, +0xa814e0 in
// whole numbers), and moves it only through ClientToScreen and SetCursorPos (+0xa81530); nothing
// else in the exe calls either (static reading of the exe's import calls, 2026-12-30). But the
// menus place their cursor on raw mouse movement (+0xa9ac60): for a move that is not zero, the
// game calls GetMessagePos and ScreenToClient and puts the cursor there, so a posted WM_INPUT
// placed it at the real pointer (EDGEweb's run of 0.107.0, 2026-12-30). A point step points the
// exe's own import slots for GetCursorPos, GetMessagePos and SetCursorPos at GameGetCursorPos,
// GameGetMessagePos and GameSetCursorPos below, and sends a move of 2 counts and its opposite,
// so the menus look; the game reads the held point while every other program, REDnode's overlay
// among them, reads the real pointer, which never moves. The point is held after the play, for a
// game_image of the hover, until { point: false }, input.stop, or the player moves the real
// mouse with the game in front. With F10's windows open the game reads the real pointer.

#include "inject.hpp"
#include "overlay.hpp"

#include <intrin.h>

#include <array>
#include <cstdlib>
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

// ---------- the game's menu cursor ----------

using GetCursorPosFn = BOOL(WINAPI*)(LPPOINT);
using SetCursorPosFn = BOOL(WINAPI*)(int, int);
using GetMessagePosFn = DWORD(WINAPI*)();
void** g_getSlot = nullptr; // the exe's import slots, once found
void** g_setSlot = nullptr;
void** g_msgSlot = nullptr;
GetCursorPosFn g_getReal = nullptr; // what the slots held: user32's, or another mod's
SetCursorPosFn g_setReal = nullptr;
GetMessagePosFn g_msgReal = nullptr;
bool g_slotsTried = false;
std::atomic<bool> g_pointOn{false};
std::atomic<int64_t> g_pointXY{0}; // the held point in the window's client pixels: x high, y low
std::atomic<HWND> g_pointWindow{nullptr};
std::mutex g_pointLock;
POINT g_realAt{}; // the real pointer when the point was set

int64_t PackXY(LONG aX, LONG aY)
{
    return (static_cast<int64_t>(aX) << 32) | static_cast<uint32_t>(aY);
}

POINT UnpackXY(int64_t aXY)
{
    return {static_cast<LONG>(aXY >> 32), static_cast<LONG>(static_cast<int32_t>(aXY & 0xFFFFFFFF))};
}

// The exe's import slot for a function, by its DLL's name and its own.
void** ImportSlot(const char* aDll, const char* aName)
{
    const auto base = reinterpret_cast<uint8_t*>(GetModuleHandleW(nullptr));
    const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(base);
    const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(base + dos->e_lfanew);
    const auto& dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (!dir.VirtualAddress)
        return nullptr;
    for (auto* d = reinterpret_cast<const IMAGE_IMPORT_DESCRIPTOR*>(base + dir.VirtualAddress); d->Name; ++d)
    {
        if (_stricmp(reinterpret_cast<const char*>(base + d->Name), aDll) != 0 || !d->OriginalFirstThunk)
            continue;
        const auto* names = reinterpret_cast<const IMAGE_THUNK_DATA64*>(base + d->OriginalFirstThunk);
        auto* slots = reinterpret_cast<IMAGE_THUNK_DATA64*>(base + d->FirstThunk);
        for (size_t i = 0; names[i].u1.AddressOfData; ++i)
        {
            if (IMAGE_SNAP_BY_ORDINAL64(names[i].u1.Ordinal))
                continue;
            const auto* byName = reinterpret_cast<const IMAGE_IMPORT_BY_NAME*>(base + names[i].u1.AddressOfData);
            if (std::strcmp(reinterpret_cast<const char*>(byName->Name), aName) == 0)
                return reinterpret_cast<void**>(&slots[i].u1.Function);
        }
    }
    return nullptr;
}

bool WriteSlot(void** aSlot, void* aValue)
{
    DWORD old = 0;
    if (!VirtualProtect(aSlot, sizeof(void*), PAGE_READWRITE, &old))
        return false;
    InterlockedExchangePointer(aSlot, aValue);
    DWORD ignored = 0;
    VirtualProtect(aSlot, sizeof(void*), old, &ignored);
    return true;
}

// The held point on the screen, while one is held; false lets the game read the real pointer.
// The player moving the real mouse while the game is in front lets it go.
bool HeldOnScreen(POINT& aOut)
{
    if (!g_pointOn.load() || GetMode() == Mode::Interactive)
        return false;
    const HWND window = g_pointWindow.load();
    if (!window)
        return false;
    POINT real{};
    if (g_getReal && g_getReal(&real))
    {
        std::scoped_lock lock(g_pointLock);
        if (GetForegroundWindow() == window && (std::abs(real.x - g_realAt.x) > 2 || std::abs(real.y - g_realAt.y) > 2))
        {
            if (g_pointOn.exchange(false))
                Log("Input: the player moved the mouse: the held point is let go");
            return false;
        }
    }
    aOut = UnpackXY(g_pointXY.load());
    return ClientToScreen(window, &aOut) != FALSE;
}

BOOL WINAPI GameGetCursorPos(LPPOINT aPoint)
{
    POINT p{};
    if (aPoint && HeldOnScreen(p))
    {
        *aPoint = p;
        return TRUE;
    }
    return g_getReal(aPoint);
}

DWORD WINAPI GameGetMessagePos()
{
    POINT p{};
    if (HeldOnScreen(p))
        return static_cast<DWORD>(MAKELONG(static_cast<SHORT>(p.x), static_cast<SHORT>(p.y)));
    return g_msgReal();
}

BOOL WINAPI GameSetCursorPos(int aX, int aY)
{
    const HWND window = g_pointWindow.load();
    if (!g_pointOn.load() || !window)
        return g_setReal(aX, aY);
    // The game places its cursor: the held point moves, the player's pointer stays.
    POINT p{aX, aY};
    if (ScreenToClient(window, &p))
        g_pointXY = PackXY(p.x, p.y);
    return TRUE;
}

bool PointSlots(std::string& aError)
{
    if (g_getReal && g_setReal && g_msgReal)
        return true;
    if (g_slotsTried)
    {
        aError = "the game's cursor could not be reached (see the plugin log)";
        return false;
    }
    g_slotsTried = true;
    g_getSlot = ImportSlot("USER32.dll", "GetCursorPos");
    g_setSlot = ImportSlot("USER32.dll", "SetCursorPos");
    g_msgSlot = ImportSlot("USER32.dll", "GetMessagePos");
    if (!g_getSlot || !g_setSlot || !g_msgSlot)
    {
        Log("Input: the game's GetCursorPos, SetCursorPos or GetMessagePos import was not found: no point steps");
        aError = "the game's cursor could not be reached (its imports were not found)";
        return false;
    }
    g_getReal = reinterpret_cast<GetCursorPosFn>(*g_getSlot);
    g_setReal = reinterpret_cast<SetCursorPosFn>(*g_setSlot);
    g_msgReal = reinterpret_cast<GetMessagePosFn>(*g_msgSlot);
    const bool get = WriteSlot(g_getSlot, reinterpret_cast<void*>(&GameGetCursorPos));
    const bool set = get && WriteSlot(g_setSlot, reinterpret_cast<void*>(&GameSetCursorPos));
    const bool msg = set && WriteSlot(g_msgSlot, reinterpret_cast<void*>(&GameGetMessagePos));
    Log("Input: the game's cursor imports %s", get && set && msg ? "redirected (GetCursorPos, SetCursorPos, GetMessagePos)" : "NOT redirected");
    if (!(get && set && msg))
    {
        if (get)
            WriteSlot(g_getSlot, reinterpret_cast<void*>(g_getReal));
        if (set)
            WriteSlot(g_setSlot, reinterpret_cast<void*>(g_setReal));
        g_getReal = nullptr;
        g_setReal = nullptr;
        g_msgReal = nullptr;
        aError = "the game's cursor could not be reached (see the plugin log)";
        return false;
    }
    return true;
}

void UnpointSlots()
{
    g_pointOn = false;
    if (g_getSlot && g_getReal && *g_getSlot == reinterpret_cast<void*>(&GameGetCursorPos))
        WriteSlot(g_getSlot, reinterpret_cast<void*>(g_getReal));
    if (g_setSlot && g_setReal && *g_setSlot == reinterpret_cast<void*>(&GameSetCursorPos))
        WriteSlot(g_setSlot, reinterpret_cast<void*>(g_setReal));
    if (g_msgSlot && g_msgReal && *g_msgSlot == reinterpret_cast<void*>(&GameGetMessagePos))
        WriteSlot(g_msgSlot, reinterpret_cast<void*>(g_msgReal));
}

// A point step: the back buffer's pixels to the window's client pixels, and held.
void HoldPoint(HWND aWindow, int aX, int aY)
{
    RECT rc{};
    GetClientRect(aWindow, &rc);
    const Screen s = GetScreen();
    LONG x = aX, y = aY;
    if (s.backBufferWidth > 0 && s.backBufferHeight > 0 && rc.right > 0 && rc.bottom > 0)
    {
        x = static_cast<LONG>(aX * rc.right / s.backBufferWidth);
        y = static_cast<LONG>(aY * rc.bottom / s.backBufferHeight);
    }
    {
        std::scoped_lock lock(g_pointLock);
        g_getReal(&g_realAt);
    }
    g_pointWindow = aWindow;
    g_pointXY = PackXY(x, y);
    if (!g_pointOn.exchange(true))
        Log("Input: the game's cursor held at %d, %d (the window's %ld, %ld)", aX, aY, x, y);
}

std::string PointJson()
{
    if (!g_pointOn.load())
        return "null";
    const POINT p = UnpackXY(g_pointXY.load());
    return "{\"x\":" + std::to_string(p.x) + ",\"y\":" + std::to_string(p.y) + ",\"in\":\"window\"}";
}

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
        if (e.kind == Event::Kind::Point)
        {
            if (!e.pointOn)
            {
                if (g_pointOn.exchange(false))
                    Log("Input: the held point is let go");
                ++end.done;
                continue;
            }
            HoldPoint(aWindow, e.px, e.py);
            // The menus place their cursor only on a move that is not zero: a move of 2 counts and
            // its opposite, so they read the held point (in the world the view turns back).
            Event nudge{Event::Kind::Move, e.at};
            nudge.dx = 2;
            send(nudge);
            Sleep(20);
            nudge.dx = -2;
            send(nudge);
            ++end.done;
            continue;
        }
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
        const bool held = g_pointOn.exchange(false);
        if (held)
            Log("Input: the held point is let go (stop)");
        return std::string("{\"stopped\":") + (was ? "true" : "false") + ",\"pointLetGo\":" + (held ? "true" : "false") + "}";
    }
    if (aMethod == "input.state")
    {
        const bool playing = g_playing.load();
        return "{\"playing\":" + (playing ? std::to_string(g_playId) : std::string("null")) + ",\"last\":" + EndedJson() +
               ",\"point\":" + PointJson() + "}";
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
    if (std::any_of(events.begin(), events.end(), [](const Event& e) { return e.kind == Event::Kind::Point; }) &&
        !PointSlots(aError))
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
    UnpointSlots();
    const auto* sdk = GetSdk();
    if (sdk && sdk->hooking && g_dataOriginal)
        sdk->hooking->Detach(GetHandle(), g_dataAt);
    g_dataOriginal = nullptr;
}
} // namespace rednode::overlay::detail
