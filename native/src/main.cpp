// REDnode native plugin.
//
// P1 probe. Proves four things on one game load:
//   1. RED4ext loads the plugin and its logger works.
//   2. The plugin can read the game's RTTI.
//   3. Synchronous redscript-to-native calls work (the Tier 1 path).
//   4. Events queued from scripts are drained on the game thread by a
//      per-frame pump (the Tier 2 path).
//
// Also dumps the game's RTTI for the game API reference when the file
// dump.request sits next to the DLL. See dump.cpp.
//
// And runs the HTML overlay proof of concept. See overlay/ and docs/overlay.md.

#include "dump.hpp"
#include "overlay/overlay.hpp"

#include <RED4ext/RED4ext.hpp>
#include <RED4ext/Scripting/Natives/entEntityID.hpp>

#include <Windows.h>

#include <cstdint>
#include <filesystem>
#include <mutex>
#include <string>
#include <system_error>
#include <utility>
#include <vector>

namespace
{
RED4ext::v1::PluginHandle g_handle = nullptr;
const RED4ext::v1::Sdk* g_sdk = nullptr;

// Events queued by scripts, drained once per frame on the game thread.
std::mutex g_eventsMutex;
std::vector<std::pair<std::string, int32_t>> g_events;

// Entity events from REDnodeWorld.reds (Codeware callbacks), sent on the next frame. An event from
// REDnode_EntityText carries a text instead of a class (#42: a quickhack scan's snapshot), so a script
// can send data that changes each time without making a game name (CName) of it.
struct EntityEvent
{
    std::string name;
    uint64_t entityId = 0;
    std::string entityType;
    std::string text;
    bool hasText = false;
};
std::vector<EntityEvent> g_entityEvents;

std::uint64_t g_frames = 0;
constexpr std::uint64_t HeartbeatFrames = 3600;

std::filesystem::path GetPluginDir()
{
    // The plugin handle is this DLL's module handle.
    std::wstring path(MAX_PATH, L'\0');
    const auto length = GetModuleFileNameW(g_handle, path.data(), static_cast<DWORD>(path.size()));
    path.resize(length);
    return std::filesystem::path(path).parent_path();
}

// redscript: public static native func REDnode_Ping(value: Int32) -> Int32
// The script waits for the return value. Returns value * 2.
void REDnode_Ping(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(a4);

    int32_t value = 0;
    RED4ext::GetParameter(aFrame, &value);
    aFrame->code++; // skip ParamEnd

    if (aOut)
    {
        *static_cast<int32_t*>(aOut) = value * 2;
    }
}

// redscript: public static native func REDnode_PlainModdedLoad() -> Bool
// The launcher's Load modded saves without the mod check (0.75.0), as the host last sent it.
void REDnode_PlainModdedLoad(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(a4);

    aFrame->code++; // skip ParamEnd

    if (aOut)
    {
        *static_cast<bool*>(aOut) = rednode::overlay::detail::PlainModdedLoad();
    }
}

// redscript: public static native func REDnode_Emit(name: String, value: Int32) -> Void
// Queues an event and returns at once. The script never waits on the pump.
void REDnode_Emit(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(aOut);
    RED4EXT_UNUSED_PARAMETER(a4);

    RED4ext::CString name;
    int32_t value = 0;
    RED4ext::GetParameter(aFrame, &name);
    RED4ext::GetParameter(aFrame, &value);
    aFrame->code++; // skip ParamEnd

    // The player's attach and detach decide game.state().world at once, not a frame later (#25).
    rednode::overlay::NotePlayerEvent(name.c_str(), value);
    std::scoped_lock lock(g_eventsMutex);
    g_events.emplace_back(name.c_str(), value);
}

// redscript: public static native func REDnode_EntityEvent(name: String, entityID: EntityID, entityType: CName) -> Void
// An entity REDnode spawned or watches reached a lifecycle stage (W1, through Codeware).
// Queued like REDnode_Emit; Node mods get it as a game event with the entity's ID.
void REDnode_EntityEvent(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(aOut);
    RED4EXT_UNUSED_PARAMETER(a4);

    RED4ext::CString name;
    RED4ext::ent::EntityID entityId;
    RED4ext::CName entityType;
    RED4ext::GetParameter(aFrame, &name);
    RED4ext::GetParameter(aFrame, &entityId);
    RED4ext::GetParameter(aFrame, &entityType);
    aFrame->code++; // skip ParamEnd

    const char* type = entityType.ToString();
    std::scoped_lock lock(g_eventsMutex);
    g_entityEvents.push_back({name.c_str(), entityId.hash, type ? type : ""});
}

// redscript: public static native func REDnode_EntityText(name: String, entityID: EntityID, text: String) -> Void
// An entity event with a text (#42: REDnodeQuickhacks.reds sends a scan's snapshot and a landing's
// action this way). Queued like REDnode_Emit; Node mods get it as a game event with entityId and text.
void REDnode_EntityText(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(aOut);
    RED4EXT_UNUSED_PARAMETER(a4);

    RED4ext::CString name;
    RED4ext::ent::EntityID entityId;
    RED4ext::CString text;
    RED4ext::GetParameter(aFrame, &name);
    RED4ext::GetParameter(aFrame, &entityId);
    RED4ext::GetParameter(aFrame, &text);
    aFrame->code++; // skip ParamEnd

    std::scoped_lock lock(g_eventsMutex);
    g_entityEvents.push_back({name.c_str(), entityId.hash, "", text.c_str(), true});
}

// The title screen's controller (#57, 57b; REDnode 0.83.4), kept weakly while it lives, so a load at
// the title screen goes through it as the game's own Load menu does (REDnodeSaves.reds). Kept here,
// not in a ScriptableSystem: none was found at the title screen (57b's retest on 0.83.3). Never
// destroyed, emptied in OnRunningExit, as the other game references are.
RED4ext::WeakHandle<RED4ext::IScriptable>* g_titleMenu = new RED4ext::WeakHandle<RED4ext::IScriptable>();

// redscript: public static native func REDnode_KeepTitleMenu(menu: wref<IScriptable>) -> Void
void REDnode_KeepTitleMenu(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(aOut);
    RED4EXT_UNUSED_PARAMETER(a4);

    RED4ext::WeakHandle<RED4ext::IScriptable> menu;
    RED4ext::GetParameter(aFrame, &menu);
    aFrame->code++; // skip ParamEnd
    *g_titleMenu = menu;
}

// redscript: public static native func REDnode_TitleMenu() -> wref<IScriptable>
void REDnode_TitleMenu(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(a4);

    aFrame->code++; // skip ParamEnd
    if (aOut)
    {
        *static_cast<RED4ext::WeakHandle<RED4ext::IScriptable>*>(aOut) = *g_titleMenu;
    }
}

// Spike S1 of the semi-native apps (docs/semi-native.md): the game's own cursor controller, kept
// weakly as it moves the cursor, and each new position (REDnodeCursor.reds wraps its
// OnSetCursorPosition). Emptied in OnRunningExit, as the other game references are.
RED4ext::WeakHandle<RED4ext::IScriptable>* g_gameCursor = new RED4ext::WeakHandle<RED4ext::IScriptable>();

// redscript: public static native func REDnode_GameCursor(cursor: wref<IScriptable>, x: Float, y: Float) -> Void
void REDnode_GameCursor(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(aOut);
    RED4EXT_UNUSED_PARAMETER(a4);

    RED4ext::WeakHandle<RED4ext::IScriptable> cursor;
    float x = 0, y = 0;
    RED4ext::GetParameter(aFrame, &cursor);
    RED4ext::GetParameter(aFrame, &x);
    RED4ext::GetParameter(aFrame, &y);
    aFrame->code++; // skip ParamEnd
    if (g_gameCursor->instance != cursor.instance)
        *g_gameCursor = cursor;
    rednode::overlay::detail::NoteGameCursor(x, y);
}

// redscript: public static native func REDnode_GameCursorController() -> wref<IScriptable>
void REDnode_GameCursorController(RED4ext::IScriptable* aContext, RED4ext::CStackFrame* aFrame, void* aOut, const RED4ext::rtti::IType* a4)
{
    RED4EXT_UNUSED_PARAMETER(aContext);
    RED4EXT_UNUSED_PARAMETER(a4);

    aFrame->code++; // skip ParamEnd
    if (aOut)
    {
        *static_cast<RED4ext::WeakHandle<RED4ext::IScriptable>*>(aOut) = *g_gameCursor;
    }
}

void PostRegisterTypes()
{
    auto rtti = RED4ext::CRTTISystem::Get();
    const RED4ext::CBaseFunction::Flags flags = {.isNative = true, .isStatic = true};

    auto ping = RED4ext::CGlobalFunction::Create("REDnode_Ping", "REDnode_Ping", &REDnode_Ping);
    ping->flags = flags;
    ping->AddParam("Int32", "value");
    ping->SetReturnType("Int32");
    rtti->RegisterFunction(ping);

    auto plainModded = RED4ext::CGlobalFunction::Create("REDnode_PlainModdedLoad", "REDnode_PlainModdedLoad", &REDnode_PlainModdedLoad);
    plainModded->flags = flags;
    plainModded->SetReturnType("Bool");
    rtti->RegisterFunction(plainModded);

    auto emit = RED4ext::CGlobalFunction::Create("REDnode_Emit", "REDnode_Emit", &REDnode_Emit);
    emit->flags = flags;
    emit->AddParam("String", "name");
    emit->AddParam("Int32", "value");
    rtti->RegisterFunction(emit);

    auto entityEvent = RED4ext::CGlobalFunction::Create("REDnode_EntityEvent", "REDnode_EntityEvent", &REDnode_EntityEvent);
    entityEvent->flags = flags;
    entityEvent->AddParam("String", "name");
    entityEvent->AddParam("entEntityID", "entityID");
    entityEvent->AddParam("CName", "entityType");
    rtti->RegisterFunction(entityEvent);

    auto entityText = RED4ext::CGlobalFunction::Create("REDnode_EntityText", "REDnode_EntityText", &REDnode_EntityText);
    entityText->flags = flags;
    entityText->AddParam("String", "name");
    entityText->AddParam("entEntityID", "entityID");
    entityText->AddParam("String", "text");
    rtti->RegisterFunction(entityText);

    auto gameCursor = RED4ext::CGlobalFunction::Create("REDnode_GameCursor", "REDnode_GameCursor", &REDnode_GameCursor);
    gameCursor->flags = flags;
    gameCursor->AddParam("whandle:IScriptable", "cursor");
    gameCursor->AddParam("Float", "x");
    gameCursor->AddParam("Float", "y");
    rtti->RegisterFunction(gameCursor);

    auto gameCursorController = RED4ext::CGlobalFunction::Create("REDnode_GameCursorController", "REDnode_GameCursorController", &REDnode_GameCursorController);
    gameCursorController->flags = flags;
    gameCursorController->SetReturnType("whandle:IScriptable");
    rtti->RegisterFunction(gameCursorController);

    auto keepTitle = RED4ext::CGlobalFunction::Create("REDnode_KeepTitleMenu", "REDnode_KeepTitleMenu", &REDnode_KeepTitleMenu);
    keepTitle->flags = flags;
    keepTitle->AddParam("whandle:IScriptable", "menu");
    rtti->RegisterFunction(keepTitle);

    auto titleMenu = RED4ext::CGlobalFunction::Create("REDnode_TitleMenu", "REDnode_TitleMenu", &REDnode_TitleMenu);
    titleMenu->flags = flags;
    titleMenu->SetReturnType("whandle:IScriptable");
    rtti->RegisterFunction(titleMenu);

    g_sdk->logger->InfoF(g_handle, "RTTI ready: %u types, %u global functions", rtti->types.size,
                         rtti->funcs.size);
}

// Dumps the RTTI once if dump.request exists, then deletes the request.
// Runs when the game first reaches the Running state, after scripts load.
void DumpIfRequested()
{
    const auto dir = GetPluginDir();
    const auto request = dir / L"dump.request";
    std::error_code ec;
    if (!std::filesystem::exists(request, ec))
    {
        return;
    }

    const auto* v = g_sdk->runtime;
    const auto version = std::to_string(v->major) + "." + std::to_string(v->minor) + "." + std::to_string(v->patch);
    const auto file = dir / L"rtti-dump.json";

    std::string error;
    if (rednode::DumpRtti(file, version, error))
    {
        std::filesystem::remove(request, ec);
        g_sdk->logger->InfoWF(g_handle, L"RTTI dump written to %ls", file.c_str());
    }
    else
    {
        g_sdk->logger->ErrorF(g_handle, "RTTI dump failed: %s", error.c_str());
    }
}

bool OnRunningEnter(RED4ext::CGameApplication* aApp)
{
    RED4EXT_UNUSED_PARAMETER(aApp);

    g_sdk->logger->Info(g_handle, "Game thread pump started");
    DumpIfRequested();
    rednode::overlay::Install();
    return true;
}

bool OnRunningUpdate(RED4ext::CGameApplication* aApp)
{
    RED4EXT_UNUSED_PARAMETER(aApp);

    ++g_frames;

    std::vector<std::pair<std::string, int32_t>> events;
    std::vector<EntityEvent> entityEvents;
    {
        std::scoped_lock lock(g_eventsMutex);
        events.swap(g_events);
        entityEvents.swap(g_entityEvents);
    }

    // Entity events (W1): the entity's ID as a string, since it is 64-bit, and its class.
    // Not logged one by one: a mod moving many entities would flood the log.
    for (const auto& e : entityEvents)
    {
        rednode::overlay::SendJson("{\"event\":\"game\",\"name\":" + rednode::overlay::JsonString(e.name) +
                                   ",\"value\":0,\"frame\":" + std::to_string(g_frames) + ",\"entityId\":\"" +
                                   std::to_string(e.entityId) + "\"," +
                                   (e.hasText ? "\"text\":" + rednode::overlay::JsonString(e.text)
                                              : "\"entityType\":" + rednode::overlay::JsonString(e.entityType)) +
                                   "}");
    }

    for (const auto& [name, value] : events)
    {
        // A new session: object references from the last one are no longer valid.
        if (name == "PlayerPuppet.OnGameAttached")
            rednode::overlay::ClearGameRefs();
        g_sdk->logger->InfoF(g_handle, "Event drained on frame %llu: %s = %d", g_frames, name.c_str(), value);
        rednode::overlay::SendJson("{\"event\":\"game\",\"name\":" + rednode::overlay::JsonString(name) +
                                   ",\"value\":" + std::to_string(value) + ",\"frame\":" + std::to_string(g_frames) +
                                   "}");
    }

    rednode::overlay::Update(g_frames);

    if (g_frames % HeartbeatFrames == 0)
    {
        g_sdk->logger->InfoF(g_handle, "Pump heartbeat: %llu frames", g_frames);
    }

    return false; // ignored in the Running state
}

bool OnRunningExit(RED4ext::CGameApplication* aApp)
{
    RED4EXT_UNUSED_PARAMETER(aApp);

    g_sdk->logger->InfoF(g_handle, "Game thread pump stopped after %llu frames", g_frames);
    // Let go of the objects Node mods hold while the game and the other plugins are still
    // loaded; at DLL unload some of them are not (0.27.1 crashed at quit).
    rednode::overlay::ClearGameRefs();
    *g_titleMenu = RED4ext::WeakHandle<RED4ext::IScriptable>();
    *g_gameCursor = RED4ext::WeakHandle<RED4ext::IScriptable>();
    rednode::overlay::detail::ClearInk();
    rednode::overlay::detail::ClearInkRead();
    rednode::overlay::detail::ClearPins();
    // The game is quitting: the host has nothing more to do, so it ends now rather than with the
    // game's process. Some quits stall after this point and leave the process open for good
    // (2026-11-09, unexplained), and the host with it, which kept its files locked and stopped a
    // player's mod manager from deploying.
    rednode::overlay::detail::StopHost();
    g_sdk->logger->Info(g_handle, "Overlay: the game is quitting: the host was ended");
    return true;
}
} // namespace

RED4EXT_C_EXPORT bool RED4EXT_CALL Main(RED4ext::v1::PluginHandle aHandle, RED4ext::v1::EMainReason aReason,
                                        const RED4ext::v1::Sdk* aSdk)
{
    switch (aReason)
    {
    case RED4ext::v1::EMainReason::Load:
    {
        g_handle = aHandle;
        g_sdk = aSdk;

        aSdk->logger->Info(aHandle, "REDnode " REDNODE_VERSION " loading");

        RED4ext::CRTTISystem::Get()->AddPostRegisterCallback(PostRegisterTypes);

        static RED4ext::v1::GameState running{OnRunningEnter, OnRunningUpdate, OnRunningExit};
        if (!aSdk->gameStates->Add(aHandle, RED4ext::EGameStateType::Running, &running))
        {
            aSdk->logger->Error(aHandle, "Could not add the Running game state");
        }

        rednode::overlay::Start(aHandle, aSdk, GetPluginDir());

        const auto scripts = GetPluginDir() / L"Scripts";
        if (!aSdk->scripts->Add(aHandle, scripts.c_str()))
        {
            aSdk->logger->ErrorWF(aHandle, L"Could not add scripts from %ls", scripts.c_str());
        }
        break;
    }
    case RED4ext::v1::EMainReason::Unload:
    {
        // Logged, so a quit that never ends shows whether it got this far.
        aSdk->logger->Info(aHandle, "Unloading");
        rednode::overlay::Stop();
        aSdk->logger->Info(aHandle, "Unloaded");
        break;
    }
    }

    return true;
}

RED4EXT_C_EXPORT void RED4EXT_CALL Query(RED4ext::v1::PluginInfo* aInfo)
{
    aInfo->name = L"REDnode";
    aInfo->author = L"Edgemodders";
    aInfo->version = RED4EXT_V1_SEMVER(REDNODE_VERSION_MAJOR, REDNODE_VERSION_MINOR, REDNODE_VERSION_PATCH);
    aInfo->runtime = RED4EXT_V1_RUNTIME_VERSION_LATEST;
    aInfo->sdk = RED4EXT_V1_SDK_VERSION_CURRENT;
}

RED4EXT_C_EXPORT uint32_t RED4EXT_CALL Supports()
{
    return RED4EXT_API_VERSION_1;
}

// The game quitting through ExitProcess while a fault watch is on (an archive swap): write
// who called it (overlay/faults.cpp). aReserved is non-null when the whole process ends.
BOOL APIENTRY DllMain(HMODULE aModule, DWORD aReason, LPVOID aReserved)
{
    RED4EXT_UNUSED_PARAMETER(aModule);
    if (aReason == DLL_PROCESS_DETACH && aReserved)
        rednode::overlay::detail::FaultsOnExit();
    return TRUE;
}
