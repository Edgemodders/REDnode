// Reads the game's UI state on the game thread, for HUD widgets that hide
// while the game shows a menu, photo mode, a scene or the main menu.
//
// | State      | Source                                                         |
// |------------|----------------------------------------------------------------|
// | menu       | UI_System blackboard, IsInMenu                                 |
// | photo-mode | PhotoModeSystem.IsPhotoModeActive()                            |
// | scene      | the player's PlayerStateMachine blackboard, SceneTier >= 4     |
// | main-menu  | no player, or the system requests handler's IsPreGame(): the   |
// |            | main menu and loading screens, also the boot loading screen,   |
// |            | where the game already has a player                            |
// | pause-menu | the game's pause menu (Esc in the world): REDnode.reds marks   |
// |            | its scenario's enter and leave (0.67.2); off again once the    |
// |            | game leaves its menus or goes to the main menu                 |
// | loading    | a loading screen (0.107.0): world off (a load, from the main  |
// |            | menu or in a game), the game's inkLoadingLayer active with    |
// |            | its window visible (0.107.2: V attaches while the bar is up;  |
// |            | unverified what "active" means for it: logged, and ignored    |
// |            | past 2 minutes with V in the world), or                       |
// |            | menu or in a game), or the FastTRavelSystem blackboard's      |
// |            | FastTravelLoadingScreenStarted set and ...Finished not (fast  |
// |            | travel keeps the player, so world stays on; the two flags'    |
// |            | meaning is unverified: each change is logged, and a fast      |
// |            | travel screen longer than 60 s no longer counts)              |
// | world      | V is in the world (#25): a player, not IsPreGame, and attached |
// |            | (PlayerPuppet.OnGameAttached seen, and no OnDetach of the main |
// |            | player since). False while the game starts, at the main menu   |
// |            | and from the start of a load, so mods know when the game's     |
// |            | world systems exist. rtti.call refuses world calls without it. |
//
// A load from the pause menu does not pass the main menu: the main player's OnDetach and
// REDnode's session system (REDnode.reds) turn world off at its start, before the player
// is gone. 0.47.0's OnDetach alone never came (laptop, 2026-10-30): world went off only
// when the player did. Should the
// game keep the same player for 10 s after it (unverified), world comes back on.
//
// The SceneTier threshold is unverified. Tiers run from 1 (free gameplay) to
// 5 (full cinematic); the in-game test calibrates it.
//
// IsPreGame() is reached the way CET mods do, through an inkMenuScenario made for
// it: the handler is the game's own, not the scenario's. Unverified in REDnode.
//
// Sends {"event":"ui-state", ...} to the host when the state changes, and logs
// each change of main-menu with its reason.

#include "overlay.hpp"
#include "rtti.hpp"

#include <atomic>
#include <string>

namespace rednode::overlay::detail
{
namespace
{
constexpr int SceneTierThreshold = 4; // unverified
constexpr uint64_t PollEveryFrames = 6;

std::atomic<uint32_t> g_state{StateMainMenu};
std::atomic_bool g_resend{true};
int g_lastTier = -1;
bool g_warned = false;
bool g_preGameWarned = false;
int g_lastMainMenu = -1; // 0 or 1 once logged
int g_lastWorld = -1;    // 0 or 1 once logged

// The player's attach and detach, from REDnode.reds through NotePlayerEvent. OnDetach runs on
// one of the game's worker threads (seen on the laptop, 2026-10-30), so the event side only
// touches atomics; the poll, on the game thread, does the rest.
std::atomic_bool g_attached{false}; // an OnGameAttached since the start or the last detach
enum : int { NoEvent, Attached, Left };
std::atomic_int g_lastEvent{NoEvent}; // the last attach or leave since the poll, for the poll
void* g_detachedPlayer = nullptr;     // game thread: the player there when world went off
uint64_t g_detachedFrame = 0;
constexpr uint64_t DetachHoldFrames = 600; // about 10 s at 60 fps
// The pause menu, from REDnode.reds through NotePlayerEvent (any thread), and whether the poll
// has seen the game's menu flag since it opened (the flag may come a poll after the scenario).
// Each open counts up g_pauseOpens, so the poll starts every open afresh: 0.67.2 kept "saw the
// menu" from the last open when the pause menu's own leave ended it, and the next open was taken
// for closed at its first poll, before the game's menu flag came (every other Esc, 2026-11-18).
std::atomic_bool g_pauseMenu{false};
std::atomic<uint32_t> g_pauseOpens{0};
uint32_t g_pauseSeen = 0; // the open the poll last looked at
bool g_pauseSawMenu = false;
bool g_scriptsChecked = false;
bool g_scripts = false; // REDnode's scripts are loaded, so attach events come

rtti::Handle g_scenario; // an inkMenuScenario, only to reach the system requests handler

rtti::Handle g_defs; // GetAllBlackboardDefs(), a long-lived singleton

rtti::Handle BlackboardDefs()
{
    if (!g_defs)
    {
        auto* fn = RED4ext::CRTTISystem::Get()->GetFunction("GetAllBlackboardDefs");
        RED4ext::StackArgs_t none;
        if (fn)
            RED4ext::ExecuteFunction(static_cast<void*>(nullptr), fn, &g_defs, none);
    }
    return g_defs;
}

// The definition object for one blackboard, e.g. UI_System.
rtti::Handle Def(const char* aName)
{
    auto* slot = static_cast<rtti::Handle*>(rtti::Property(BlackboardDefs(), aName));
    return slot ? *slot : rtti::Handle{};
}

// A Bool of one of the game's blackboards: -1 when it cannot be read.
int BoardBool(const char* aBoard, const char* aField)
{
    auto def = Def(aBoard);
    void* id = rtti::Property(def, aField);
    if (!id)
        return -1;
    auto system = rtti::GameSystem("GetBlackboardSystem");
    rtti::Handle board;
    RED4ext::StackArgs_t getArgs;
    getArgs.emplace_back(nullptr, &def);
    if (!rtti::Call(system, "Get", &board, getArgs) || !board)
        return -1;
    bool value = false;
    RED4ext::StackArgs_t args;
    args.emplace_back(nullptr, id);
    if (!rtti::Call(board, "GetBool", &value, args))
        return -1;
    return value ? 1 : 0;
}

// Fast travel's loading screen, from its blackboard; logs each change of the two flags.
constexpr uint64_t FastTravelCapMs = 60000;
constexpr uint64_t LoadingLayerCapMs = 120000;
int g_lastLoadingLayer = -2;
uint64_t g_loadingLayerSince = 0;
bool g_loadingLayerCapped = false;

// The loading layer, logged at each change, and no longer counted once it has stayed on for 2
// minutes with V in the world (a layer that stays active would otherwise hide pins for good).
bool LoadingLayerUp(bool aWorld)
{
    const int shown = LoadingScreenShown();
    if (shown != g_lastLoadingLayer)
    {
        Log("Overlay: the game's loading layer %s", shown == 1 ? "shown" : shown == 0 ? "gone" : "unreadable");
        g_lastLoadingLayer = shown;
        g_loadingLayerSince = NowMs();
        g_loadingLayerCapped = false;
    }
    if (shown != 1)
        return false;
    if (aWorld && NowMs() - g_loadingLayerSince > LoadingLayerCapMs)
    {
        if (!g_loadingLayerCapped)
            Log("Overlay: the loading layer has been shown for 2 minutes with V in the world: not counted as loading");
        g_loadingLayerCapped = true;
        return false;
    }
    return true;
}
int g_lastFtStarted = -2, g_lastFtFinished = -2;
uint64_t g_ftSince = 0;
bool FastTravelLoading()
{
    const int started = BoardBool("FastTRavelSystem", "FastTravelLoadingScreenStarted");
    const int finished = BoardBool("FastTRavelSystem", "FastTravelLoadingScreenFinished");
    if (started != g_lastFtStarted || finished != g_lastFtFinished)
    {
        g_lastFtStarted = started;
        g_lastFtFinished = finished;
        Log("Overlay: fast travel's loading screen flags: started %d, finished %d", started, finished);
        g_ftSince = NowMs();
    }
    if (started != 1 || finished == 1)
        return false;
    return NowMs() - g_ftSince < FastTravelCapMs;
}

bool InMenu()
{
    auto ui = Def("UI_System");
    void* id = rtti::Property(ui, "IsInMenu");
    if (!id)
        return false;
    auto system = rtti::GameSystem("GetBlackboardSystem");
    rtti::Handle board;
    RED4ext::StackArgs_t getArgs;
    getArgs.emplace_back(nullptr, &ui);
    if (!rtti::Call(system, "Get", &board, getArgs) || !board)
        return false;
    bool value = false;
    RED4ext::StackArgs_t args;
    args.emplace_back(nullptr, id);
    rtti::Call(board, "GetBool", &value, args);
    return value;
}

bool InPhotoMode()
{
    bool value = false;
    rtti::Call(rtti::GameSystem("GetPhotoModeSystem"), "IsPhotoModeActive", &value);
    return value;
}

// The game's IsPreGame(): true before a save is running. -1 when it cannot be read.
int PreGame()
{
    if (!g_scenario)
    {
        auto* cls = RED4ext::CRTTISystem::Get()->GetClass("inkMenuScenario");
        auto* raw = cls ? static_cast<RED4ext::IScriptable*>(cls->CreateInstance(true)) : nullptr;
        if (!raw)
            return -1;
        g_scenario = rtti::Handle(raw);
    }
    // It returns a weak handle (whandle): taken into a strong Handle, its destructor
    // would drop a strong reference never added, and the game would free its own
    // handler after a few polls. That crashed the game in REDnode 0.24.5.
    RED4ext::WeakHandle<RED4ext::IScriptable> weak;
    if (!rtti::Call(g_scenario, "GetSystemRequestsHandler", &weak))
        return -1;
    const rtti::Handle handler = weak.Lock();
    if (!handler)
        return -1;
    bool value = false;
    if (!rtti::Call(handler, "IsPreGame", &value))
        return -1;
    return value ? 1 : 0;
}

int SceneTier(const rtti::Handle& aPlayer)
{
    auto psm = Def("PlayerStateMachine");
    void* id = rtti::Property(psm, "SceneTier");
    uint64_t entityId = 0;
    if (!id || !rtti::Call(aPlayer, "GetEntityID", &entityId))
        return -1;
    auto system = rtti::GameSystem("GetBlackboardSystem");
    rtti::Handle board;
    RED4ext::StackArgs_t getArgs;
    getArgs.emplace_back(nullptr, &entityId);
    getArgs.emplace_back(nullptr, &psm);
    if (!rtti::Call(system, "GetLocalInstanced", &board, getArgs) || !board)
        return -1;
    int32_t tier = -1;
    RED4ext::StackArgs_t args;
    args.emplace_back(nullptr, id);
    rtti::Call(board, "GetInt", &tier, args);
    return tier;
}
} // namespace

bool InMainMenu()
{
    return (g_state.load() & StateMainMenu) != 0;
}

bool InWorld()
{
    return (g_state.load() & StateWorld) != 0;
}

void PollGameState(uint64_t aFrame)
{
    if (aFrame % PollEveryFrames != 0 && !g_resend)
        return;

    uint32_t state = 0;
    int tier = -1;
    const auto player = rtti::Player();
    const int preGame = PreGame();
    if (preGame < 0 && !g_preGameWarned)
    {
        g_preGameWarned = true;
        Log("Overlay: could not read IsPreGame; the main menu is only \"no player\"");
    }
    if (!player || preGame == 1)
    {
        state |= StateMainMenu;
        g_pauseMenu = false;
        g_pauseSawMenu = false;
    }
    else
    {
        if (InMenu())
            state |= StateMenu;
        if (g_pauseMenu)
        {
            if (const uint32_t open = g_pauseOpens.load(); open != g_pauseSeen)
            {
                g_pauseSeen = open;
                g_pauseSawMenu = false;
            }
            if (state & StateMenu)
            {
                g_pauseSawMenu = true;
                state |= StatePauseMenu;
            }
            else if (g_pauseSawMenu)
            {
                g_pauseMenu = false; // the game left its menus: the pause menu is gone
                g_pauseSawMenu = false;
            }
            else
                state |= StatePauseMenu; // the menu flag comes a poll later
        }
        if (InPhotoMode())
            state |= StatePhotoMode;
        tier = SceneTier(player);
        if (tier >= SceneTierThreshold)
            state |= StateScene;
        if (tier < 0 && !g_warned)
        {
            g_warned = true;
            Log("Overlay: could not read the scene tier; scene hiding is off");
        }
    }

    switch (g_lastEvent.exchange(NoEvent))
    {
    case Left:
        g_detachedPlayer = player.GetPtr(); // null once the game has let go of it
        g_detachedFrame = aFrame;
        break;
    case Attached:
        g_detachedPlayer = nullptr;
        break;
    default:
        break;
    }
    if (!g_scriptsChecked)
    {
        // Without REDnode's scripts (a script error stops them all) no attach event comes:
        // world then needs only a player past the main menu.
        g_scriptsChecked = true;
        g_scripts = RED4ext::CRTTISystem::Get()->GetClass("REDnodeFactListener") != nullptr;
        if (!g_scripts)
            Log("Overlay: REDnode's scripts are not loaded; \"world\" is only a player past the main menu");
    }
    if (g_detachedPlayer && player.GetPtr() != g_detachedPlayer)
        g_detachedPlayer = nullptr; // that player is gone: the next attach decides
    if (g_detachedPlayer && !(state & StateMainMenu) && aFrame - g_detachedFrame > DetachHoldFrames)
    {
        Log("Overlay: V detached but stayed in the world for 10 s; world on again");
        g_detachedPlayer = nullptr;
        g_attached = true;
    }
    if (!(state & StateMainMenu) && (g_scripts ? g_attached.load() : true) && !g_detachedPlayer)
        state |= StateWorld;
    if (!(state & StateWorld) || (player && FastTravelLoading()) || LoadingLayerUp((state & StateWorld) != 0))
        state |= StateLoading;

    const int mainMenu = (state & StateMainMenu) ? 1 : 0;
    if (mainMenu != g_lastMainMenu)
    {
        g_lastMainMenu = mainMenu;
        Log("Overlay: main menu %s (player %s, IsPreGame %s)", mainMenu ? "on" : "off", player ? "yes" : "no",
            preGame < 0 ? "unread" : (preGame ? "true" : "false"));
    }
    const int world = (state & StateWorld) ? 1 : 0;
    if (world != g_lastWorld)
    {
        g_lastWorld = world;
        Log("Overlay: world %s (player %s, IsPreGame %s, attached %s)", world ? "on" : "off", player ? "yes" : "no",
            preGame < 0 ? "unread" : (preGame ? "true" : "false"), g_attached.load() ? "yes" : "no");
    }

    const uint32_t old = g_state.exchange(state);
    if (old != state || tier != g_lastTier || g_resend.exchange(false))
    {
        g_lastTier = tier;
        SendJson("{\"event\":\"ui-state\",\"menu\":" + std::string(state & StateMenu ? "true" : "false") +
                 ",\"photoMode\":" + (state & StatePhotoMode ? "true" : "false") +
                 ",\"scene\":" + (state & StateScene ? "true" : "false") +
                 ",\"mainMenu\":" + (state & StateMainMenu ? "true" : "false") +
                 ",\"world\":" + (state & StateWorld ? "true" : "false") +
                 ",\"pauseMenu\":" + (state & StatePauseMenu ? "true" : "false") +
                 ",\"loading\":" + (state & StateLoading ? "true" : "false") +
                 ",\"sceneTier\":" + std::to_string(tier) + "}");
    }
}

uint32_t GetUiState()
{
    return g_state.load();
}

void ResendGameState()
{
    g_resend = true;
}

// Turns world off at once, before the next poll, so a call queued in the same frame is refused.
void LeaveWorld()
{
    g_state.fetch_and(~uint32_t(StateWorld));
    g_state.fetch_or(uint32_t(StateLoading));
    g_resend = true;
}
} // namespace rednode::overlay::detail

namespace rednode::overlay
{
// Any thread: OnDetach comes on a worker thread. Only atomics and the log here.
void NotePlayerEvent(std::string_view aName, int32_t aValue)
{
    using namespace detail;
    if (aName == "REDnode.PauseMenu")
    {
        if (aValue != 0)
            g_pauseOpens.fetch_add(1);
        g_pauseMenu = aValue != 0;
        g_resend = true;
        return;
    }
    if (aName == "PlayerPuppet.OnGameAttached")
    {
        g_attached = true;
        g_lastEvent = Attached;
        return;
    }
    // REDnode.reds sends OnDetach for the main player (1) or once the game has let go of it
    // (2), and SessionEnd from its scriptable system when the game session ends.
    const char* why = aName == "PlayerPuppet.OnDetach" ? (aValue == 2 ? "OnDetach, no player left" : "OnDetach")
                      : aName == "REDnode.SessionEnd"  ? "the session ended"
                                                       : nullptr;
    if (!why)
        return;
    const bool wasOn = InWorld();
    g_attached = false;
    g_lastEvent = Left;
    LeaveWorld();
    Log("Overlay: V left the world (%s)%s", why, wasOn ? "" : "; world was already off");
}
} // namespace rednode::overlay
