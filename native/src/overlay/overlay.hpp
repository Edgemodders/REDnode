#pragma once

// HTML overlay. See docs/overlay.md.
//
// An out-of-process host (Electron) renders overlay apps off-screen, one page
// per window, and streams the frames here over a named pipe. The plugin owns
// window placement, focus and dragging, so they keep up with the game. The
// compositor draws every window and the cursor in a Present hook. Bridge
// requests from apps run on the game thread.
//
// Coordinates: "reference pixels" are screen pixels at 1080p. Page pixels and
// reference pixels are the same size; both are scaled by back buffer height / 1080.

#include <RED4ext/RED4ext.hpp>

#include <Windows.h>

#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace rednode::overlay
{
// Plugin load: start the pipe, and the packaged overlay host if there is one.
void Start(RED4ext::v1::PluginHandle aHandle, const RED4ext::v1::Sdk* aSdk, const std::filesystem::path& aPluginDir);
// First Running frame: hook Present and the game window. Safe to call again.
void Install();
// Every game frame, on the game thread: run queued bridge requests.
void Update(uint64_t aFrame);
// Forgets every game object reference handed to apps and mods. Called on each
// session attach, when the objects of the last session are gone.
void ClearGameRefs();
// A script event from REDnode_Emit, on the game thread as the script runs: the player's
// attach and detach, and the session's end, set whether V is in the world (#25).
void NotePlayerEvent(std::string_view aName, int32_t aValue);

// Plugin unload: remove hooks and stop threads.
void Stop();

// Queues a JSON message for the host. Dropped when no host is connected. Any thread.
void SendJson(std::string aJson);
// Returns aText as a quoted, escaped JSON string.
std::string JsonString(std::string_view aText);

namespace detail
{
enum class Mode : int
{
    Passive = 0,     // windows drawn, input goes to the game
    Interactive = 1, // windows and cursor drawn, input goes to the windows
    Hidden = 2       // nothing drawn
};
Mode GetMode();
void SetMode(Mode aMode);
uint64_t NowMs(); // a millisecond clock, for double-clicks
const char* ModeName(Mode aMode);

void Log(const char* aFormat, ...);

// The back buffer, published by the compositor every frame.
struct Screen
{
    float scale = 0;             // back buffer pixels per reference pixel
    float width = 0, height = 0; // in reference pixels
    float backBufferWidth = 0, backBufferHeight = 0;
};
Screen GetScreen();
void SetScreen(const Screen& aScreen); // tells the host when the size changes ({"event":"screen"})
void ResendScreen();                   // tells a host that just connected


// link.cpp
void StartLink();
void StopLink();
bool IsConnected();

// windows.cpp: the window registry and input routing. Thread safe.
// Windows open at once. 16 was reached in the W1 test (built-in apps, mods and samples:
// the 17th window was ignored and never drawn). Each slot reserves only a texture view
// until a window uses it.
constexpr uint32_t MaxWindows = 64;
struct WindowView // what the compositor needs, back to front
{
    uint32_t id;
    float x, y;             // reference pixels, top-left
    uint32_t width, height; // page pixels
    bool atlas = false;     // never drawn itself: pins (#43) draw parts of it
    bool surfaceOnly = false; // listed in passive mode only for its surface (#67): not drawn flat
};
// The changed part of a window's image, ready to upload.
struct WindowFrame
{
    uint32_t fullWidth = 0, fullHeight = 0; // the whole window image
    uint32_t x = 0, y = 0;                  // where the region goes
    uint32_t width = 0, height = 0;         // the region
    std::vector<uint8_t> pixels;            // BGRA, premultiplied, width * height
};
void HandleWindowCommand(const std::string& aJson); // host -> plugin "cmd" messages
void SubmitFrame(uint32_t aWindow, uint32_t aWidth, uint32_t aHeight, std::vector<uint8_t>&& aPixels);
// A frame shared on the GPU: an NT handle already duplicated into this process.
struct SharedFrame
{
    HANDLE handle = nullptr;
    uint32_t width = 0, height = 0;
    uint32_t frameId = 0;
};
// Keeps the newest shared frame per window; an older one still waiting is closed and acknowledged.
void SubmitShared(uint32_t aWindow, const SharedFrame& aFrame);
bool TakeShared(uint32_t aWindow, SharedFrame& aOut);
// Gives back the shared frames of every window not in aDrawn: hidden mode, or hidden with the game's UI.
void DropSharedExcept(const std::vector<WindowView>& aDrawn);
// True once Present is hooked. Until then a shared frame is acknowledged as soon as it arrives.
void SetCompositorActive(bool aActive);
// Tells the host it may give these shared textures back to Chromium.
void AckFrames(const std::vector<uint32_t>& aFrameIds);
// Alpha read back from the GPU, for click-through on GPU-shared windows. Rows are aRowPitch bytes of BGRA.
void SubmitAlpha(uint32_t aWindow, uint32_t aWidth, uint32_t aHeight, const uint8_t* aRows, uint32_t aRowPitch);
// Game calls run in one frame on the game thread and how long they took, for the perf line. Any thread.
void RecordCalls(uint32_t aCount, double aMs);
// Asks for a picture of the game, sent to the host as {"event":"capture"}: the back
// buffer before the overlay is drawn, or after it, scaled to at most aMaxWidth. Any thread.
void RequestCapture(uint32_t aId, bool aWithOverlay, uint32_t aMaxWidth);
// Reports, once, that GPU sharing failed, so the host falls back to the CPU path.
void ReportSharedFailure(const char* aWhat, long aCode);

// A changed rectangle of a window's image, in page pixels.
void SubmitRect(uint32_t aWindow, uint32_t aFullWidth, uint32_t aFullHeight, uint32_t aX, uint32_t aY, uint32_t aWidth,
                uint32_t aHeight, const uint8_t* aPixels);
void CloseAllWindows(); // host disconnected
std::vector<WindowView> SnapshotWindows();
// Every window's place, back to front, with the screen's size and scale, as JSON (#64; the bridge
// method windows.places). Any thread.
std::string WindowPlacesJson();
bool TakeFrame(uint32_t aWindow, WindowFrame& aOut);
// Input, called from the game window's thread. Positions in reference pixels.
void OnMouseMove(float aX, float aY);
void OnMouseButton(bool aDown, const char* aButton);
void OnWheel(int aDelta);
void OnKey(bool aDown, UINT aVk);
void OnChar(wchar_t aChar);
void OnLeaveInteractive();
// Pointer lock (request #11): a page holds the cursor in place and gets the mouse's raw
// movement. True while a window holds it; the cursor is then neither moved nor drawn.
bool PointerLocked();
// The focused window asked for Esc (keys.lock, #34): Esc goes to it instead of leaving interactive mode.
bool FocusWantsEscape();
// Raw mouse movement while the pointer is locked: sent to the window that holds it.
void OnMouseDelta(float aDx, float aDy);
// Ends the pointer lock, if any, and tells the host why.
void UnlockPointer(const char* aWhy);

// compositor.cpp
bool InstallCompositor(HWND& aWindow);
void UninstallCompositor();

// input.cpp
bool InstallInput(HWND aWindow);
void UninstallInput();
void GetCursor(float& aX, float& aY); // reference pixels
void CursorFrame(bool aDrawn);        // each present: counts for the cursor diagnostics log
bool CursorAway();                    // following the Windows pointer, which is outside the game's window (#56): not drawn
void ResendGameWindow();              // {"event":"game-window"} again, for a host that just connected
HWND InputWindow();                   // the game's window, once hooked; else nullptr
// Host commands for input: {"cmd":"keys.bind",...} (apps' keys), {"cmd":"overlay.mode",...} and
// {"cmd":"overlay.clickAway","hide":true}, and {"cmd":"saves.plainModded","on":true}. True when the
// message was one of them.
bool HandleInputCommand(const std::string& aJson);
bool PlainModdedLoad(); // the launcher's Load modded saves without the mod check, for REDnodeSaves.reds
bool ClickAwayHides(); // a press on empty screen leaves interactive mode for hidden, not passive
bool ClickAwayStays(); // immersive mode: a press on empty screen changes nothing (0.107.4)

// gamestate.cpp: what the game is showing, for hideWith. Bits of GetUiState().
enum : uint32_t
{
    StateMenu = 1,      // a game menu is open
    StatePhotoMode = 2, // photo mode
    StateScene = 4,     // a cinematic scene
    StateMainMenu = 8,  // no player: main menu or loading screen
    StateWorld = 16,    // V is in the world: attached, past the main menu, no load under way (#25)
    StatePauseMenu = 32, // the game's pause menu (Esc in the world), from REDnode.reds (0.67.2)
    StateLoading = 64,   // a loading screen: V not in the world, or fast travel's loading screen (0.107.0)
};
void PollGameState(uint64_t aFrame); // game thread
bool InMainMenu();                     // the last poll's main-menu state (no player, or IsPreGame)
bool InWorld();                        // V is in the world, as of the last poll and the last script event
int LoadingScreenShown();              // inkread.cpp: the game's loading layer shown (1), not (0), unreadable (-1)
uint32_t GetUiState();               // any thread
void ResendGameState();              // send the state again, e.g. to a new host

// host.cpp
void StartHost(const std::filesystem::path& aPluginDir);
void StopHost();

// bridge.cpp
void QueueRequest(std::string aJson);
void RunRequests(uint64_t aFrame);

// reflect.cpp: the generic game API (rtti.call, rtti.get, rtti.release). Game thread.
namespace json
{
struct Value;
}
bool IsReflectMethod(const std::string& aMethod);
std::string Reflect(const std::string& aMethod, const json::Value& aParams, std::string& aError); // result JSON
// REDnode's own audio output (audio.cpp): sound.* and audio.tone, on the game thread.
bool IsAudioMethod(const std::string& aMethod);
std::string Audio(const std::string& aMethod, const json::Value& aParams, std::string& aError);
void UpdateAudio();               // game thread, each frame: menu pauses, ended sounds
void SetAudioFront(bool aFront);  // any thread: the game window came to or left the front
// gamepad.cpp: the controller read with XInput each frame, changes sent as "gamepad" game events.
void UpdateGamepad(uint64_t aFrame); // game thread, each frame
void SetGamepadFront(bool aFront);   // any thread: out of the front, nothing counts as held
void StopGamepad();                  // ends the Sony pads' reader thread
void StopAudio();
void ClearRefs();
// faults.cpp: logs the first faults while a risky game call runs (faults.watch, game thread).
void StartFaults(const std::filesystem::path& aPluginDir);
void StopFaults();
bool IsFaultsMethod(const std::string& aMethod);
std::string Faults(const std::string& aMethod, const json::Value& aParams, std::string& aError);
void UpdateFaults();  // game thread, each frame: logs the end of a watch
void FaultsOnExit();  // DllMain's process detach: who called ExitProcess during a watch
void FaultsOnEnd(const char* aHow, unsigned long aStatus); // the exit hooks: who ends the game during a watch
const uint8_t* FindAssertBufferIn(const uint8_t* aCode, size_t aSize); // the engine's assert message buffer
bool CopyMessage(const char* aFrom, char* aOut, size_t aSize); // a C string read safely, as one printable line
// opus.cpp: a read-only look at the game's sound pak index and open paks (opus.state, H1c).
struct OpusPlaces
{
    uint16_t* indexCount = nullptr; // loaded indexes (sfx_container.opusinfo), at most one
    uint8_t* indexTable = nullptr;  // their entries, 0x60 bytes each
    uint16_t* pakCount = nullptr;   // pak table entries used so far
    uint8_t* pakTable = nullptr;    // open paks, 0x70 bytes each
    uint64_t* infoHash = nullptr;   // the resource path hash the game loads its index from
    uint8_t* loader = nullptr;      // the index loader: bool (uint64_t path hash)
    uint16_t* loadedCount = nullptr; // loaded sounds: entries used so far (null if not found)
    uint8_t* loadedTable = nullptr;  // their entries, 16 bytes each: id, references, data object
    uint8_t* gameFree = nullptr;     // the game's free, as the loader calls it: void (uint32_t pool, void*)
    // Whether REDnode can reload this game version's index (2.5). False for 2.51's loader, which
    // opens every pak as it loads: its places are read only (opus.state, the Sound Tracer).
    bool canReload = false;
};
struct CodeRange
{
    const uint8_t* begin;
    const uint8_t* end;
};
bool LocateOpus(const std::vector<CodeRange>& aCode, OpusPlaces& aOut, std::string& aWhy);
std::string OpusState(const OpusPlaces& aPlaces, const json::Value& aParams, std::string& aError,
                      std::string* aSummary = nullptr); // result JSON; aSummary: one line for logs
// The audio engine's RegisterGlobalCallback (Wwise), found where the audio start registers
// the pak tick: int (callback, location bits, cookie, 0, 0, 0), 1 on success; and its
// UnregisterGlobalCallback, found where the audio shutdown unregisters the tick:
// int (callback, location bits).
struct AudioCallbacks
{
    void* registerFn = nullptr;
    void* unregisterFn = nullptr;
};
bool LocateAudioCallbacks(const std::vector<CodeRange>& aCode, AudioCallbacks& aOut, std::string& aWhy);
void StopOpus(); // unregisters REDnode's audio callback, if it registered one
// A reload of the sound index (H1c-2), run on the audio thread: retires every pak table
// entry (pak number 0xFFFE, so no lookup matches it), then loads the index again with the
// game's own loader. On failure or a fault it puts the old index and pak numbers back.
struct OpusReload
{
    bool loaded = false;
    bool restored = false;
    uint32_t retired = 0;
    uint32_t soundsBefore = 0;
    uint32_t soundsAfter = 0;
    bool freed = false;      // the old index's tables and hash maps went back to the game's allocator
    uint64_t freedBytes = 0;
    char why[160] = {};
};
void OpusReloadNow(const OpusPlaces& aPlaces, OpusReload& aOut, bool aFreeOld = false);
// The hand-off between the bridge (game thread) and the audio thread's end of frame.
enum OpusStep : int
{
    OpusIdle,
    OpusParkAsked,   // the audio thread is to wait at its next end of frame
    OpusParked,      // it waits there: no pak tick, no lookups, until let go or the cap
    OpusReloadAsked, // it is to reload (and stop waiting, if it waits)
    OpusRunning,
    OpusDone         // the result waits for OpusTakeOutcome
};
struct OpusOutcome
{
    bool done = false;
    OpusReload reload;
    double ms = 0;
    uint64_t parkedMs = 0;
};
bool OpusAskPark(uint32_t aCapMs);            // idle -> park asked
bool OpusAskReload(bool aFreeOld = true);     // idle or parked -> reload asked
bool OpusCancel();                            // a request not yet running, or a wait, ends
int OpusStepNow();
void OpusFrameEnd(const OpusPlaces& aPlaces); // the audio thread, at the end of each frame
OpusOutcome OpusTakeOutcome();                // done -> idle, with the result
bool IsOpusMethod(const std::string& aMethod);
std::string Opus(const std::string& aMethod, const json::Value& aParams, std::string& aError);
// The Sound Tracer's places (SP1), found by byte patterns next to the opus tables:
//   postEvent  Wwise's PostEvent by id: uint32_t (event id, game object id, flags, callback,
//              cookie, external sources, playing id) -> the new playing id, 0 if it failed.
//              Every post goes through it, from the game's own wrapper and from Wwise's
//              by-name versions alike. Called on the game's threads
//   lookup     a sound's lookup in the index: bool (sound id, entry out). The pak tick's
//              acquire (memory) and the streaming IO hook's open both call it, so every
//              sound the game loads passes here, on the audio and streaming threads
struct SoundTracePlaces
{
    uint8_t* postEvent = nullptr;
    uint8_t* lookup = nullptr;
};
// aIndexCount, when known, must be what the lookup's first read points at.
bool LocateSoundTrace(const std::vector<CodeRange>& aCode, const uint16_t* aIndexCount, SoundTracePlaces& aOut,
                      std::string& aWhy);
bool FindSoundTrace(SoundTracePlaces& aOut, std::string& aWhy); // in the running game
// soundtrace.cpp: trace.start, trace.stop, trace.state. The hooks are attached at the first
// trace.start and stay until the plugin stops; they record only while tracing.
bool IsTraceMethod(const std::string& aMethod);
std::string Trace(const std::string& aMethod, const json::Value& aParams, std::string& aError);
void UpdateTrace(); // game thread, each frame: sends what was recorded, about 10 times a second
void StopTrace();
// reflect.cpp, for REDnode's own native code (the ink driver), on the game thread: calls a
// method on aSelf, or a static function of aClass (a global when aClass is null) when aSelf
// is empty, converting JSON arguments as rtti.call does. aObject receives a returned object.
bool CallNative(RED4ext::Handle<RED4ext::IScriptable>& aSelf, const char* aClass, const std::string& aFn,
                const json::Value& aArgs, RED4ext::Handle<RED4ext::IScriptable>* aObject, std::string& aError);
// The same for a function that answers a plain value (a number, a struct, a name), as JSON.
bool CallNativeValue(RED4ext::Handle<RED4ext::IScriptable>& aSelf, const char* aClass, const std::string& aFn,
                     const json::Value& aArgs, json::Value& aOut, std::string& aError);
json::Value RefArg(const RED4ext::Handle<RED4ext::IScriptable>& aObject); // an object as a call argument
void DropRefArg(const json::Value& aRef);                                  // and let go of it after
RED4ext::Handle<RED4ext::IScriptable> RefObject(const json::Value& aRef);  // {"$ref":n} to its object, or null
// Every property of an object's class and its parents, as a JSON object; objects in it as their
// class name (the inspector, ink.inspect).
std::string PropertiesJson(const RED4ext::Handle<RED4ext::IScriptable>& aObject);
// Only the named properties, those the object has (ink.read's props, for To source).
std::string PropertiesJson(const RED4ext::Handle<RED4ext::IScriptable>& aObject, const std::vector<const char*>& aNames);
// inkread.cpp: reading the game's own UI for the inspector (UT2): ink.layers, ink.read,
// ink.inspect and ink.at, on the game thread; and ink.try and ink.reset (UT3b), which change a game
// widget's property for an admin package and put it back.
bool IsInkReadMethod(const std::string& aMethod);
std::string InkRead(const std::string& aMethod, const json::Value& aParams, std::string& aError);
void ClearInkRead(); // game thread: forget the widget ids (the game is stopping)
// ink.cpp: the ink driver (I2a): ink.apply, ink.clear and ink.state, on the game thread.
bool IsInkMethod(const std::string& aMethod);
// worldnodes.cpp: the world node registry (#24), ported from RED Hot Tools: nodes.start, nodes.state,
// nodes.pick, nodes.get, nodes.highlight, nodes.visible, on the game thread. Its hooks attach at
// nodes.start and record the sectors that load from then on.
bool IsWorldNodesMethod(const std::string& aMethod);
std::string WorldNodes(const std::string& aMethod, const json::Value& aParams, std::string& aError);
void UpdateWorldNodes(); // game thread, each frame: hides again a hidden node that streamed in
void StopWorldNodes();
// inject.cpp: keys, mouse moves and clicks played into the game (#57 step 3): input.play,
// input.state, input.stop on the game thread. IsInjectedRaw: a WM_INPUT a play posted, which the
// overlay's window procedure passes on to the game untouched.
bool IsInjectMethod(const std::string& aMethod);
std::string Inject(const std::string& aMethod, const json::Value& aParams, std::string& aError);
bool IsInjectedRaw(LPARAM aHandle);
void StopInject();
// weather.cpp: weather.state, weather.set and weather.reset (#46), on the game thread, what the
// quest node questPlayEnv_SetWeather does.
bool IsWeatherMethod(const std::string& aMethod);
std::string Weather(const std::string& aMethod, const json::Value& aParams, std::string& aError);
// workspot.cpp: workspot.signal (#68), on the game thread: hold a person in the middle of a clip,
// let them go on, and jump to a moment inside an entry.
bool IsWorkspotMethod(const std::string& aMethod);
std::string Workspot(const std::string& aMethod, const json::Value& aParams, std::string& aError);
std::string Ink(const std::string& aMethod, const json::Value& aParams, std::string& aError);
void UpdateInk(uint64_t aFrame); // game thread, each frame: builds again what the game removed
void InkHostGone();             // any thread: the host left, and its packages' widgets go with it
void ClearInk();                // game thread: forget every mount (the game is stopping)
// pins.cpp: world pins (#43). HandlePinsCommand takes the host's "pins.set" (false for any other
// command); UpdatePins reads the camera on the game thread each frame with pins; the compositor's
// CollectPinDraws gives the parts of the atlas window to draw this frame, in reference pixels on a
// screen of aWidth x aHeight, and answers the atlas window's id (0: nothing to draw).
struct PinDraw
{
    float x, y, w, h;     // on the screen, reference pixels
    float u0, v0, u1, v1; // in the atlas window, page pixels
    float alpha = 1;      // WP2: dimmed behind a wall
    // World lines: drawn on these four corners (reference pixels; top left, top right, bottom left,
    // bottom right of the part) in place of the rectangle x, y, w, h.
    bool quad = false;
    float qx[4]{}, qy[4]{};
};
bool HandlePinsCommand(const std::string& aJson);
void UpdatePins(uint64_t aFrame);
uint32_t CollectPinDraws(float aWidth, float aHeight, std::vector<PinDraw>& aOut);
// WP3: the compositor says whether the pins were drawn this frame (their atlas window shown);
// PinAt answers the pin whose label or post is under a point in reference pixels, 0 for none,
// or when the host has not asked for clicks ("clicks":true on pins.set) or the pins are hidden.
void NotePinsShown(bool aShown);
uint32_t PinAt(float aX, float aY);
void ClearPins();
// Drop where I click: a pin with "place":true follows the line from the camera through the cursor.
// PinPlaceClick takes a press on empty screen while one is shown and answers the host's
// {"event":"pin-place",...} for it ("" when no pin is being placed, and the press goes on as
// before); aShift keeps placing after a drop. WindowUnder (windows.cpp): a window that would take a
// press at a point, in reference pixels.
std::string PinPlaceClick(const char* aButton, bool aShift);
// PinPlaceEsc: Esc while a pin is being placed ends the drop and answers true (the host hears
// "cancel":"esc"); false when none is, and Esc goes on as before.
bool PinPlaceEsc();
bool WindowUnder(float aX, float aY);
// surfaces.cpp: a window drawn on a surface in the world (#67, R67-1). HandleSurfaceCommand takes
// the host's "surface.set"; UpdateSurfaces places each face on the game thread each frame;
// CollectSurfaceDraws gives the compositor each face's corners in clip space (x, y, w; strip
// order: top left, top right, bottom left, bottom right).
struct SurfaceDraw
{
    uint32_t window = 0;
    float x[4]{}, y[4]{}, w[4]{};
    bool shown = false; // false: not drawn on its surface this frame
    bool flat = false;  // also drawn flat where the window is
};
bool HandleSurfaceCommand(const std::string& aJson);
void UpdateSurfaces(uint64_t aFrame);
void CollectSurfaceDraws(std::vector<SurfaceDraw>& aOut);
// The windows on a surface: shown in passive mode like the HUD, as pins are (0.87.1).
std::vector<uint32_t> SurfaceWindows();
// #78: the faces whose window takes the mouse there ("input": true), from the last game frame:
// `live` when drawn this frame and turned toward the camera; `m` the face's map from the picture
// (u, v) to the screen in NDC (surface::Homography's a to h); `depth` the corners' mean w.
struct SurfaceInput
{
    uint32_t window = 0;
    bool flat = false;
    bool live = false;
    float depth = 0;
    float m[8]{};
};
std::vector<SurfaceInput> SurfaceInputs();

// gamecursor.cpp: spike S1 of the semi-native apps, the game's own cursor (docs/semi-native.md).
void NoteGameCursor(float aX, float aY); // from REDnode_GameCursor (REDnodeCursor.reds), the game thread
bool HandleGameCursorCommand(const std::string& aJson); // {"cmd":"cursor.probe",...}
bool GameCursorProbeOn();
// The copy of the game's cursor to draw now, in reference pixels, and its opacity; false: none.
bool GameCursorCopy(float& aRefX, float& aRefY, float& aAlpha);
void UpdateGameCursor(uint64_t aFrame); // the game thread: {"event":"game-cursor"} every 15 frames
void ClearGameCursor();
void ClearSurfaces();
} // namespace detail
namespace pins
{
struct Camera;
}
namespace detail
{
// reflect.cpp, for pins.cpp on the game thread: the active camera (position, orientation, field of
// view, aspect), the game's own projection of a point, and the camera's forward direction.
bool ReadCamera(pins::Camera& aOut, std::string& aError);
bool GameProjectPoint(float aX, float aY, float aZ, float aOut[4], std::string& aError);
bool GameCameraForward(float aOut[3], std::string& aError);
// WP2: where a followed entity is now, and a ray cast against static collision for "behind a wall".
bool EntityPosition(uint64_t aHash, float aOut[3], std::string& aError);
// #67: where an entity is and how it is turned (a quaternion: i, j, k, r).
bool EntityTransform(uint64_t aHash, float aPos[3], float aTurn[4], std::string& aError);
bool RaycastStatic(const float aFrom[3], const float aTo[3], bool& aHit, float aPoint[3], std::string& aError);
// The same cast over any collision group, such as "Dynamic" or "Terrain" (#60).
bool Raycast(const float aFrom[3], const float aTo[3], const char* aGroup, bool& aHit, float aPoint[3], std::string& aError);
// A request's "groups": collision group names, at most 8, each once; empty when not given.
bool ReadGroups(const json::Value* aGroups, std::vector<std::string>& aOut, std::string& aError);
// One cast per group, the hit nearest aFrom winning; aGroup names it.
bool RaycastGroups(const float aFrom[3], const float aTo[3], const std::vector<std::string>& aGroups, bool& aHit,
                   float aPoint[3], std::string& aGroup);
// N2a: a cast with what it hit, the physics proxy PhysicsProxy_GetHitObject takes.
struct RayTrace
{
    bool hit = false;
    float point[3] = {};
    uint32_t proxyId = 0;
    uint32_t actorIndex = 0;
    uint32_t shapeIndex = 0;
};
bool RaycastTrace(const float aFrom[3], const float aTo[3], const char* aGroup, RayTrace& aOut, std::string& aError);
bool RaycastGroupsTrace(const float aFrom[3], const float aTo[3], const std::vector<std::string>& aGroups, RayTrace& aOut,
                        std::string& aGroup);
// N2a: an entity's outline (entRenderHighlightEvent) and its visual components hidden or shown
// (TemporaryHide; Codeware lists them). aCount: how many components changed.
bool EntityOutline(uint64_t aHash, bool aOn, uint8_t aOutline, uint8_t aFill, bool aSeeThrough, float aOpacity,
                   std::string& aError);
bool EntityShow(uint64_t aHash, bool aVisible, int& aCount, std::string& aError);
// N2c: a node reference ("#alias", "$/path") resolved by the game to its global node id, or 0.
uint64_t ResolveNodeRefHash(const std::string& aText, std::string& aError);
// The entity id of an object, or 0 when it is no entity.
uint64_t EntityIdOf(const RED4ext::Handle<RED4ext::IScriptable>& aObject);
// bones.cpp (#62): the live pose of a component's animated object, on the game thread. Appends the
// answer's fields (no braces) to aOut: "object", "lod", "rigs", "count", "bones". aObject is the
// animated object; when it is in skip, nothing is appended (it was read for another component).
struct BonesWanted
{
    bool local = true;
    bool model = false;
    bool bind = false;
    std::vector<uint64_t> names;     // CName hashes; empty: every bone
    std::vector<const void*> skip;   // animated objects read already
};
bool ReadBones(void* aComponent, const BonesWanted& aWanted, const void*& aObject, std::string& aOut,
               std::string& aError);
// The memory checks (VirtualQuery) ReadBones made since the last call of this, and their time:
// world.bones reports them, to show where its time goes. Resets the counts.
void TakeBonesQueryStats(uint32_t& aQueries, uint32_t& aCached, double& aMs);
// overlay.cpp
const RED4ext::v1::Sdk* GetSdk();
RED4ext::v1::PluginHandle GetHandle();
} // namespace detail
} // namespace rednode::overlay
