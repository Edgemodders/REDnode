// Workspot signals no script call sends (#68, for EDGEdirector; docs/world.md "Pause, resume and a
// moment in a clip"): hold a person, V included, in the middle of a clip, let them go on from
// there, and jump to a moment inside an entry. On the game thread, while V is in the world.
//
// Found by a static reading of 2.51 (2026-12-15):
//
//   - SendJumpCommandEnt's command has a start time in the clip (+0x24), always 0 from script. The
//     system's update takes it as the time the clip has run already: the clip's start is set to now
//     minus it. (The game uses it itself to bring a second actor in step with the first.)
//   - The same queue takes the signals 0x400 and 0x800: pause and resume. On a pause the system
//     sets isPaused on the person's animation feature (animAnimFeatureUpdateWorkspot), takes the
//     time now off the clip's start and keeps the time left; on a resume it adds the time now again
//     and schedules the clip's end for the time left. So a person goes on from the same moment.
//   - A signal waits in the queue until the workspot system's next update. Two for one person
//     before it are joined into one, and one with both pause and resume does neither. A jump on a
//     paused person would set a start time the resume then shifts again: resume first, and jump in
//     a later update (world.ts waits between the two).
//
// The addresses come from SendJumpCommandEnt's own code (workspot.hpp), checked byte by byte.
//
//   workspot.signal {"id":"<entity id>","entry":<n>|"anim":"<name>","at":<seconds>,"instant":true,
//                    "pause":true|false} -> {"sent":true,"signal":<bits>}
//     entry or anim: a jump there (at: seconds into the clip, 0 without). pause: true holds the
//     person (with a jump: at that moment), false lets them go on. It answers when the signal is
//     queued, not when it is done.

#include "jvalue.hpp"
#include "overlay.hpp"
#include "workspot.hpp"

#include <RED4ext/CNamePool.hpp>
#include <RED4ext/RED4ext.hpp>

#include <cstring>
#include <string>

namespace rednode::overlay::detail
{
namespace
{
using namespace RED4ext;
using json::Value;

using Alloc_t = void* (*)(uint32_t aSize);
using Send_t = void (*)(void* aSystem, uint64_t aActor, uint64_t aDevice, uint32_t aSignal, void** aCommand);
using Release_t = void (*)(void* aCommand);

struct Found
{
    bool tried = false;
    std::string why; // empty when found
    workspot::HandlerCode code;
    Alloc_t alloc = nullptr;
    Send_t send = nullptr;
    Release_t release = nullptr;
    void* vtable = nullptr;
    const uint32_t* noEntry = nullptr;
};
Found g_found;

bool InImage(const void* aAddress)
{
    static const auto range = []() {
        const auto* base = reinterpret_cast<const uint8_t*>(GetModuleHandleW(nullptr));
        const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(base);
        const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS*>(base + dos->e_lfanew);
        return std::pair<const uint8_t*, const uint8_t*>(base, base + nt->OptionalHeader.SizeOfImage);
    }();
    const auto* p = static_cast<const uint8_t*>(aAddress);
    return p >= range.first && p < range.second;
}

// A native class function's code, as CBaseFunction::GetHandler finds it (private in the SDK). The
// table's address hash is named CBaseFunction_MemberHandlers in the SDK fork REDnode built on until
// 0.101.0 and CScriptNativeFunctionMap_NativeFunctions in WopsS's merged 2.51 support: the same hash.
// On 2.51 the table is an array at that address (s_nativeFunctions; the merged SDK's RegisterGlobal
// writes its sibling the same way), not a pointer to one: 0.101.1 read it as a pointer, found 0
// there and crashed the game (2026-12-18). Both readings are tried, the array first, and a
// candidate counts only if it is code in the exe.
constexpr uint32_t NativeFunctionsHash = 0x5A7D28A9;
const void* NativeOf(const CClassFunction* aFunction)
{
    static UniversalRelocPtr<void*> table(NativeFunctionsHash);
    auto* at = reinterpret_cast<void**>(table.GetAddr());
    const uint32_t index = aFunction->regIndex;
    if (!at || index > 0x100000)
        return nullptr;
    if (InImage(at + index) && InImage(at[index]))
        return at[index];
    void** pointed = InImage(at) ? static_cast<void**>(*at) : nullptr;
    MEMORY_BASIC_INFORMATION mbi{};
    if (!pointed || !VirtualQuery(pointed + index, &mbi, sizeof(mbi)) || mbi.State != MEM_COMMIT ||
        (mbi.Protect & (PAGE_GUARD | PAGE_NOACCESS)))
        return nullptr;
    return InImage(pointed[index]) ? pointed[index] : nullptr;
}

bool Find(std::string& aError)
{
    if (!g_found.tried)
    {
        g_found.tried = true;
        g_found.why = [&]() -> std::string {
            CClass* cls = CRTTISystem::Get()->GetClass("gameWorkspotGameSystem");
            CClassFunction* fn = cls ? cls->GetFunction("SendJumpCommandEnt") : nullptr;
            if (!fn || !fn->flags.isNative)
                return "the game has no native SendJumpCommandEnt";
            const auto* code = static_cast<const uint8_t*>(NativeOf(fn));
            if (!InImage(code) || !InImage(code + workspot::HandlerSize))
                return "SendJumpCommandEnt is not in the exe (another mod's hook?)";
            g_found.code = workspot::ReadHandler(code, workspot::HandlerSize);
            if (!g_found.code.ok)
                return "SendJumpCommandEnt's code is not as on game 2.51";
            const auto& c = g_found.code;
            const uint8_t* at[] = {code + c.alloc, code + c.vtable, code + c.noEntry, code + c.send, code + c.release};
            for (const uint8_t* p : at)
                if (!InImage(p))
                    return "SendJumpCommandEnt calls outside the exe";
            g_found.alloc = reinterpret_cast<Alloc_t>(const_cast<uint8_t*>(at[0]));
            g_found.vtable = const_cast<uint8_t*>(at[1]);
            g_found.noEntry = reinterpret_cast<const uint32_t*>(at[2]);
            g_found.send = reinterpret_cast<Send_t>(const_cast<uint8_t*>(at[3]));
            g_found.release = reinterpret_cast<Release_t>(const_cast<uint8_t*>(at[4]));
            const auto base = reinterpret_cast<uintptr_t>(GetModuleHandleW(nullptr));
            Log("Workspot: signals through +0x%llx, the system at +0x%x +0x%x +0x%x",
                static_cast<unsigned long long>(reinterpret_cast<uintptr_t>(at[3]) - base), c.holder, c.world, c.system);
            return {};
        }();
        if (!g_found.why.empty())
            Log("Workspot: signals are not available: %s", g_found.why.c_str());
    }
    if (!g_found.why.empty())
        aError = "Workspot signals are not available on this game version: " + g_found.why;
    return g_found.why.empty();
}

// The workspot system behind the script's one, as SendJumpCommandEnt reaches it.
void* System(Handle<IScriptable>& aKeep, std::string& aError)
{
    if (!InWorld())
    {
        aError = "V is not in the world";
        return nullptr;
    }
    Value args;
    args.kind = Value::Kind::Array;
    args.items.resize(1);
    Handle<IScriptable> none;
    if (!CallNative(none, "ScriptGameInstance", "GetWorkspotSystem", args, &aKeep, aError))
        return nullptr;
    const CClass* want = CRTTISystem::Get()->GetClass("gameWorkspotGameSystem");
    if (!aKeep || !want || !aKeep->GetType()->IsA(want))
    {
        aError = "the game has no workspot system";
        return nullptr;
    }
    void* p = *reinterpret_cast<void**>(reinterpret_cast<uint8_t*>(aKeep.GetPtr()) + g_found.code.holder);
    p = p ? *reinterpret_cast<void**>(static_cast<uint8_t*>(p) + g_found.code.world) : nullptr;
    p = p ? *reinterpret_cast<void**>(static_cast<uint8_t*>(p) + g_found.code.system) : nullptr;
    if (!p)
        aError = "the workspot system is not running";
    return p;
}

std::string SignalJson(const Value& aParams, std::string& aError)
{
    const Value* id = aParams.Get("id");
    const Value* entry = aParams.Get("entry");
    const Value* anim = aParams.Get("anim");
    const Value* at = aParams.Get("at");
    const Value* instant = aParams.Get("instant");
    const Value* pause = aParams.Get("pause");
    uint64_t actor = 0;
    if (id && id->kind == Value::Kind::String)
        actor = std::strtoull(id->text.c_str(), nullptr, id->text.rfind("0x", 0) == 0 ? 16 : 10);
    if (!actor)
    {
        aError = "workspot.signal needs id, an entity's id as a text";
        return {};
    }
    const bool byEntry = entry && entry->kind == Value::Kind::Number;
    const bool byAnim = !byEntry && anim && anim->kind == Value::Kind::String && !anim->text.empty();
    const bool holds = pause && pause->kind == Value::Kind::Bool;
    const double time = at && at->kind == Value::Kind::Number ? at->number : 0;
    if (!byEntry && !byAnim && !holds)
    {
        aError = "workspot.signal needs entry, anim or pause";
        return {};
    }
    if (!(time >= 0 && time <= 3600) || (byEntry && !(entry->number >= 0 && entry->number <= 0x7FFFFFFF)))
    {
        aError = "workspot.signal's at is 0 to 3600 seconds and its entry an entry id";
        return {};
    }
    if (!Find(aError))
        return {};
    Handle<IScriptable> keep;
    void* system = System(keep, aError);
    if (!system)
        return {};

    uint32_t signal = 0;
    void* command = nullptr;
    if (byEntry || byAnim)
    {
        auto* c = static_cast<uint8_t*>(g_found.alloc(static_cast<uint32_t>(workspot::CommandSize)));
        if (!c)
        {
            aError = "the game gave no memory for the jump";
            return {};
        }
        std::memset(c, 0, workspot::CommandSize);
        const uint32_t to = byEntry ? static_cast<uint32_t>(entry->number) : *g_found.noEntry;
        const uint64_t name = byAnim ? CNamePool::Add(anim->text.c_str()).hash : 0;
        const float seconds = static_cast<float>(time);
        *reinterpret_cast<void**>(c) = g_found.vtable;
        std::memcpy(c + workspot::CommandEntry, &to, 4);
        std::memcpy(c + workspot::CommandAnim, &name, 8);
        c[workspot::CommandInstant] = !(instant && instant->kind == Value::Kind::Bool && !instant->boolean);
        std::memcpy(c + workspot::CommandTime, &seconds, 4);
        command = c;
        signal |= workspot::SignalJump;
    }
    if (holds)
        signal |= pause->boolean ? workspot::SignalPause : workspot::SignalResume;
    g_found.send(system, actor, 0, signal, &command);
    if (command) // not taken: freed as the game's own call does
    {
        using Destroy_t = void (*)(void*, uint32_t);
        (*reinterpret_cast<Destroy_t**>(command))[2](command, 0);
        g_found.release(command);
    }
    return "{\"sent\":true,\"signal\":" + std::to_string(signal) + "}";
}
} // namespace

bool IsWorkspotMethod(const std::string& aMethod)
{
    return aMethod == "workspot.signal";
}

std::string Workspot(const std::string&, const json::Value& aParams, std::string& aError)
{
    return SignalJson(aParams, aError);
}
} // namespace rednode::overlay::detail
