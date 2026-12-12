// REDswap's archive swap.
//
// Ported from RED Hot Tools' ArchiveLoader (MIT, Copyright (c) 2022 Pavel Siberx; its license
// is in LICENSE-RedHotTools.txt beside this file), for game 2.5, which RED Hot Tools does not
// support yet. The steps are the same: close the system handles of the archives being
// replaced, put the new files in place, open the handles again, load the archives with the
// game's own loader into a group of their own, merge them into the mod group, and drop the
// resources they hold from the resource loader, so the next request reads the new files.
// A replaced archive's own paths that the new one no longer holds are dropped too (REDnode
// #29): read from its file table on disk before the new file takes its place, so a path the
// new archive leaves out loads from the base game or another mod next time; REDswap asks for
// each such path again at once, so it is loaded before anything wants it.
//
// What REDswap adds: it looks every game function up itself and refuses a swap when one is
// missing (RED4ext's own lookup closes the game), checks the loader's first bytes and the
// file cache's layout before touching anything, finds a replaced archive by its exact path
// (RED Hot Tools' binary search can miss one, docs/hot-swap-research.md, HP0), copies the
// files instead of moving them, and does not keep live ink widget resources (RED Hot Tools
// fills them with the new data on the next frame; REDswap drops them like the rest).
//
// The 2.5 addresses were found by static reading of the game (docs/world.md, "H3").

#include "swap.hpp"

#include "archive_table.hpp"

#include <RED4ext/ResourceDepot.hpp>
#include <RED4ext/ResourceLoader.hpp>
#include <RED4ext/Scripting/Natives/CResource.hpp>
#include <RED4ext/Scripting/Utils.hpp>

#include <Windows.h>

#include <algorithm>
#include <chrono>
#include <cstring>
#include <mutex>
#include <shared_mutex>
#include <system_error>
#include <thread>
#include <unordered_map>
#include <unordered_set>

namespace redswap
{
namespace
{
RED4ext::v1::PluginHandle g_handle = nullptr;
const RED4ext::v1::Sdk* g_sdk = nullptr;
std::mutex g_swapLock;
// The loads of the last swap's left paths, held until the next swap (step 7).
std::vector<RED4ext::SharedPtr<RED4ext::ResourceToken<>>> g_reloads;

template<typename... Args>
void Log(const char* aFormat, Args... aArgs)
{
    if (g_sdk)
        g_sdk->logger->InfoF(g_handle, aFormat, aArgs...);
}

template<typename... Args>
void LogError(const char* aFormat, Args... aArgs)
{
    if (g_sdk)
        g_sdk->logger->ErrorF(g_handle, aFormat, aArgs...);
}

// Address-list hashes (RED4ext's cyberpunk2077_addresses.json for game 2.5).
constexpr uint32_t LoadArchivesHash = 3573367139;          // 2.31: 2517385486 (RED Hot Tools' ResourceDepot_LoadArchives)
constexpr uint32_t AsyncFileApiInstanceHash = 2124810438;  // RED Hot Tools' AsyncFileAPI_Instance
constexpr uint32_t OpenSystemHandleHash = 582815077;       // RED Hot Tools' AsyncFileAPI_OpenSystemHandle
constexpr uint32_t ForgetResourceHash = 2288918343;        // RED Hot Tools' ResourceBank_ForgetResource
constexpr uint32_t ResourceDepotHash = 0x659A0FC7;         // RED4ext.SDK's ResourceDepot
constexpr uint32_t ResourceLoaderHash = 0x783C1034;        // RED4ext.SDK's ResourceLoader

// The loader's first bytes, one form per game version REDswap was read against. 2.5 (+0x22d7bd0):
// mov rax,rsp; mov [rax+20h],r9; mov [rax+8],rcx. 2.51 (+0x38357e0): mov rax,rsp; mov [rax+8],rcx;
// push rbp, rbx, rdi, r13, r15 (r9 is kept in r13 instead of its home). Static reading of 2.51
// (docs/world.md, "REDswap on 2.51"): the same six arguments in the same places, the archive
// record still 0x50 bytes (handle +0x08, path +0x10), added to the group by a plain move, and the
// mod groups still scope 6.
constexpr uint8_t LoadArchivesStart25[] = {0x48, 0x8B, 0xC4, 0x4C, 0x89, 0x48, 0x20, 0x48, 0x89, 0x48, 0x08};
constexpr uint8_t LoadArchivesStart251[] = {0x48, 0x8B, 0xC4, 0x48, 0x89, 0x48, 0x08, 0x55, 0x53, 0x57, 0x41, 0x55, 0x41, 0x57};

// The game's archive loader. The game passes 0 or 1 ("load the whole archive into memory")
// and 2; 2.5 returns a flag. Same arguments on 2.31.
using LoadArchives_t = bool (*)(void* aDepot, RED4ext::ArchiveGroup& aGroup,
                                const RED4ext::DynArray<RED4ext::CString>& aArchivePaths,
                                RED4ext::DynArray<RED4ext::ResourcePath>& aLoadedResourcePaths, int32_t aMemoryResident,
                                uint8_t aMode);
using OpenSystemHandle_t = bool (*)(HANDLE* aHandle, const char* aPath, uint8_t aFlags);
using ForgetResource_t = uintptr_t (*)(uintptr_t aBank, RED4ext::Handle<RED4ext::CResource>& aResource,
                                       RED4ext::ResourcePath aPath);

// The game's async file handle cache (layout from RED Hot Tools; the paths table at +0x100058
// with 512-byte entries is checked against 2.5's code).
constexpr uint32_t MaxFiles = 65536;
constexpr size_t MaxPathLength = 512;
constexpr size_t FilesOffset = 0x58;
constexpr size_t PathsOffset = 0x100058;
constexpr size_t CacheOffsetInApi = 0xF0;

struct FileState
{
    HANDLE* handle;
    int32_t refCount;
    uint8_t flags;
};
static_assert(sizeof(FileState) == 0x10);

struct Functions
{
    LoadArchives_t loadArchives = nullptr;
    uint8_t* asyncFileApi = nullptr;
    OpenSystemHandle_t openSystemHandle = nullptr;
    ForgetResource_t forgetResource = nullptr;
    std::string missing; // why not, when something is missing
};

uintptr_t ResolveQuiet(uint32_t aHash)
{
    using Resolve_t = uintptr_t (*)(uint32_t);
    static const auto resolve = []() -> Resolve_t {
        const auto red4ext = GetModuleHandleW(L"RED4ext.dll");
        return red4ext ? reinterpret_cast<Resolve_t>(GetProcAddress(red4ext, "RED4ext_ResolveAddress")) : nullptr;
    }();
    return resolve ? resolve(aHash) : 0;
}

const Functions& Find()
{
    static const Functions found = []() {
        Functions f;
        const struct
        {
            uint32_t hash;
            const char* name;
        } needed[] = {{LoadArchivesHash, "the archive loader"},
                      {AsyncFileApiInstanceHash, "the async file API"},
                      {OpenSystemHandleHash, "the file opener"},
                      {ForgetResourceHash, "the resource bank"},
                      {ResourceDepotHash, "the resource depot"},
                      {ResourceLoaderHash, "the resource loader"}};
        for (const auto& n : needed)
        {
            if (!ResolveQuiet(n.hash))
            {
                f.missing = std::string(n.name) + " (address " + std::to_string(n.hash) +
                            ") is not in RED4ext's address list for this game version";
                return f;
            }
        }
        const auto load = ResolveQuiet(LoadArchivesHash);
        const auto* code = reinterpret_cast<const void*>(load);
        if (std::memcmp(code, LoadArchivesStart25, sizeof(LoadArchivesStart25)) != 0 &&
            std::memcmp(code, LoadArchivesStart251, sizeof(LoadArchivesStart251)) != 0)
        {
            f.missing = "the archive loader does not start as REDswap expects on this game version";
            return f;
        }
        f.loadArchives = reinterpret_cast<LoadArchives_t>(load);
        f.asyncFileApi = reinterpret_cast<uint8_t*>(ResolveQuiet(AsyncFileApiInstanceHash));
        f.openSystemHandle = reinterpret_cast<OpenSystemHandle_t>(ResolveQuiet(OpenSystemHandleHash));
        f.forgetResource = reinterpret_cast<ForgetResource_t>(ResolveQuiet(ForgetResourceHash));
        return f;
    }();
    return found;
}

uint8_t* FileCache()
{
    const auto& f = Find();
    return f.asyncFileApi ? *reinterpret_cast<uint8_t**>(f.asyncFileApi + CacheOffsetInApi) : nullptr;
}

FileState& FileAt(uint8_t* aCache, uint32_t aHandle)
{
    return reinterpret_cast<FileState*>(aCache + FilesOffset)[aHandle];
}

const char* PathAt(uint8_t* aCache, uint32_t aHandle)
{
    return reinterpret_cast<const char*>(aCache + PathsOffset + static_cast<size_t>(aHandle) * MaxPathLength);
}

bool CloseSystemHandle(uint8_t* aCache, uint32_t aHandle)
{
    auto& file = FileAt(aCache, aHandle);
    if (!file.handle || *file.handle == INVALID_HANDLE_VALUE || !PathAt(aCache, aHandle)[0])
        return false;
    const auto closed = CloseHandle(*file.handle);
    *file.handle = INVALID_HANDLE_VALUE;
    return closed != FALSE;
}

bool ReopenSystemHandle(uint8_t* aCache, uint32_t aHandle)
{
    auto& file = FileAt(aCache, aHandle);
    if (!file.handle || *file.handle != INVALID_HANDLE_VALUE || !PathAt(aCache, aHandle)[0])
        return false;
    const auto flags =
        static_cast<uint8_t>((0xF * (file.flags & 0x4)) | (((file.flags & 0x8) == 0) ? 0x21 : 0xA1));
    return Find().openSystemHandle(file.handle, PathAt(aCache, aHandle), flags);
}

bool SameText(const char* aA, const char* aB)
{
    return _stricmp(aA, aB) == 0;
}

std::string Lower(std::string aText)
{
    std::transform(aText.begin(), aText.end(), aText.begin(), [](unsigned char c) { return static_cast<char>(tolower(c)); });
    return aText;
}

std::string NameOf(const char* aPath)
{
    const std::string p = aPath;
    const auto slash = p.find_last_of("\\/");
    return slash == std::string::npos ? p : p.substr(slash + 1);
}

std::filesystem::path FromUtf8Path(const char* aText)
{
    const std::string text = aText;
    return std::filesystem::path(std::u8string(text.begin(), text.end()));
}

std::string Utf8(const std::filesystem::path& aPath)
{
    const auto u8 = aPath.u8string();
    return std::string(u8.begin(), u8.end());
}

// Where an archive goes among the game's archives: its index, or the place to insert it in
// strcmp order (RED Hot Tools' order); exact path first (HP0).
uint32_t PositionOf(RED4ext::DynArray<RED4ext::Archive>& aArchives, const char* aPath, bool& aFound)
{
    for (uint32_t i = 0; i < aArchives.size(); ++i)
    {
        if (std::strcmp(aArchives[i].path.c_str(), aPath) == 0)
        {
            aFound = true;
            return i;
        }
    }
    aFound = false;
    uint32_t i = 0;
    while (i < aArchives.size() && std::strcmp(aArchives[i].path.c_str(), aPath) < 0)
        ++i;
    return i;
}

struct Planned
{
    std::filesystem::path source;
    std::string given;
    std::filesystem::path target;
    std::filesystem::path part;           // the copy waiting to replace the target
    RED4ext::ArchiveGroup* group = nullptr; // the mod group it belongs to
    int64_t existing = -1;                  // its index in the group, when already loaded
    bool archive = false;
    bool same = false; // the source is the installed file: reloaded as it is
    bool closed = false;
    bool placed = false;
    bool loaded = false;               // the game loaded it into the mod group
    bool oldRead = false;              // the replaced archive's file table was read
    std::vector<uint64_t> oldHashes;   // the resources the replaced archive held
};

void ReloadArchiveXL(SwapResult& aResult)
{
    auto rtti = RED4ext::CRTTISystem::Get();
    auto cls = rtti ? rtti->GetClass("ArchiveXL") : nullptr;
    auto fn = cls ? cls->GetFunction("Reload") : nullptr;
    if (!fn)
        return;
    aResult.extensions = RED4ext::ExecuteFunction(static_cast<void*>(nullptr), fn, nullptr);
    Log("ArchiveXL.Reload %s", aResult.extensions ? "ran" : "failed");
}
} // namespace

void SetLogger(RED4ext::v1::PluginHandle aHandle, const RED4ext::v1::Sdk* aSdk)
{
    g_handle = aHandle;
    g_sdk = aSdk;
}

// Diagnostics for the paths a replaced archive left (#29; the restore swap crashed in its first
// test), with watch=on: their tokens before the drop, and the game's next load of them, watched
// from a thread of REDswap's own for two seconds.
constexpr uint32_t LoadByPathHash = 1250309504; // RED4ext.SDK's ResourceLoader_IssueLoadingRequestByPath
using LoadByPath_t = uintptr_t (*)(RED4ext::ResourceLoader*, RED4ext::SharedPtr<RED4ext::ResourceToken<>>&,
                                   RED4ext::ResourcePath);
constexpr uint32_t LoadRequestHash = 2365013187; // RED4ext.SDK's ResourceLoader_IssueLoadingRequest
using LoadRequest_t = uintptr_t (*)(RED4ext::ResourceLoader*, RED4ext::SharedPtr<RED4ext::ResourceToken<>>&,
                                    const RED4ext::ResourceRequest&);
constexpr size_t LeftLogLimit = 64;

std::string TokenState(RED4ext::ResourceToken<>* aToken, const RED4ext::RefCnt* aCount)
{
    if (!aToken)
        return "no token";
    char text[200];
    snprintf(text, sizeof(text), "token %s%s, %s, %u holder(s), %u weak", aToken->finished ? "finished" : "loading",
             aToken->error ? " with an error" : "", aToken->resource.GetPtr() ? "a resource" : "no resource",
             aCount ? aCount->strongRefs : 0u, aCount ? aCount->weakRefs : 0u);
    return text;
}

std::string GameTokenState(RED4ext::ResourceLoader* aLoader, RED4ext::ResourcePath aPath)
{
    std::shared_lock lock(aLoader->tokenLock);
    auto* token = aLoader->tokens.Get(aPath);
    if (!token || !token->instance)
        return "no token";
    return TokenState(token->instance, token->refCount);
}

void WatchLeft(std::vector<uint64_t> aPaths, std::vector<RED4ext::SharedPtr<RED4ext::ResourceToken<>>> aProbes)
{
    std::thread([paths = std::move(aPaths), probes = std::move(aProbes)]() {
        auto* loader = RED4ext::ResourceLoader::Get();
        const std::unordered_set<uint64_t> wanted(paths.begin(), paths.end());
        std::vector<std::string> last(paths.size()), lastProbe(probes.size());
        std::unordered_set<uint64_t> failedSeen;
        int slept = 0;
        for (const int at : {100, 250, 400, 700, 1000, 2000})
        {
            std::this_thread::sleep_for(std::chrono::milliseconds(at - slept));
            slept = at;
            for (size_t i = 0; i < paths.size(); ++i)
            {
                auto state = GameTokenState(loader, paths[i]);
                if (state != last[i])
                    Log("  %d ms: left %llu, the game's: %s", at, paths[i], state.c_str());
                last[i] = std::move(state);
            }
            for (size_t i = 0; i < probes.size(); ++i)
            {
                auto state = TokenState(probes[i].instance, probes[i].refCount);
                if (state != lastProbe[i])
                    Log("  %d ms: left %llu, REDswap's load: %s", at, probes[i].instance ? probes[i].instance->path.hash : 0ull, state.c_str());
                lastProbe[i] = std::move(state);
            }
            std::shared_lock lock(loader->tokenLock);
            for (const auto& failed : loader->failed)
            {
                if (failed.instance && wanted.count(failed.instance->path.hash) && failedSeen.insert(failed.instance->path.hash).second)
                    Log("  %d ms: left %llu is in the loader's failed list", at, failed.instance->path.hash);
            }
        }
        Log("Watch of the left paths done");
    }).detach();
}

std::string Check()
{
    const auto& f = Find();
    if (!f.missing.empty())
        return f.missing;
    if (!FileCache())
        return "the game's file cache is not ready";
    if (!RED4ext::ResourceDepot::Get())
        return "the game's resource depot is not ready";
    return {};
}

SwapResult Swap(const std::vector<std::filesystem::path>& aFiles, const SwapOptions& aOptions)
{
    std::scoped_lock lock(g_swapLock);
    SwapResult result;

    if (const auto why = Check(); !why.empty())
    {
        result.error = why;
        return result;
    }

    auto* depot = RED4ext::ResourceDepot::Get();
    std::vector<RED4ext::ArchiveGroup*> groups;
    for (auto& group : depot->groups)
    {
        if (group.scope == RED4ext::ArchiveScope::Mod)
            groups.push_back(&group);
    }
    if (groups.empty())
    {
        result.error = "the game has no mod archive group (archive/pc/mod)";
        return result;
    }
    const std::filesystem::path defaultDir = groups[0]->basePath.c_str();
    auto* cache = FileCache();

    // 1. Where each file goes.
    std::vector<Planned> plan;
    for (const auto& source : aFiles)
    {
        Planned p;
        p.source = source;
        p.given = Utf8(source);
        const auto ext = Lower(Utf8(source.extension()));
        const auto name = Utf8(source.filename());
        std::error_code ec;
        if (!std::filesystem::is_regular_file(source, ec))
        {
            result.failed.push_back({p.given, "not found"});
            continue;
        }
        if (ext == ".archive")
        {
            p.archive = true;
            for (auto* group : groups)
            {
                for (uint32_t i = 0; i < group->archives.size() && p.existing < 0; ++i)
                {
                    if (SameText(NameOf(group->archives[i].path.c_str()).c_str(), name.c_str()))
                    {
                        p.group = group;
                        p.existing = i;
                        p.target = group->archives[i].path.c_str();
                    }
                }
                if (p.existing >= 0)
                    break;
            }
            if (p.existing < 0)
            {
                p.group = groups[0];
                p.target = defaultDir / source.filename();
            }
        }
        else if (ext == ".xl" || ext == ".yaml" || ext == ".yml")
        {
            p.target = defaultDir / source.filename();
            for (auto* group : groups)
            {
                const auto there = std::filesystem::path(group->basePath.c_str()) / source.filename();
                if (std::filesystem::exists(there, ec))
                {
                    p.target = there;
                    break;
                }
            }
        }
        else
        {
            result.failed.push_back({p.given, "REDswap swaps .archive, .xl and .yaml files"});
            continue;
        }
        p.same = std::filesystem::exists(p.target, ec) && std::filesystem::equivalent(p.source, p.target, ec);
        plan.push_back(std::move(p));
    }

    // 2. The file cache must hold each replaced archive under its path, or its layout is not
    //    what REDswap knows: then nothing is touched.
    for (const auto& p : plan)
    {
        if (p.existing < 0)
            continue;
        const auto handle = p.group->archives[static_cast<uint32_t>(p.existing)].asyncHandle;
        if (handle < 0 || static_cast<uint32_t>(handle) >= MaxFiles ||
            !SameText(PathAt(cache, static_cast<uint32_t>(handle)), p.target.string().c_str()))
        {
            LogError("The file cache does not hold %s at handle %d; nothing swapped", p.target.string().c_str(), handle);
            result.error = "the game's file cache does not look as REDswap expects on this game version; nothing was swapped";
            return result;
        }
    }

    // 3. Copies next to their targets first, so the archives are closed only for the rename.
    for (auto& p : plan)
    {
        if (p.same)
            continue;
        std::error_code ec;
        std::filesystem::create_directories(p.target.parent_path(), ec);
        p.part = p.target;
        p.part += L".redswap-part";
        if (!std::filesystem::copy_file(p.source, p.part, std::filesystem::copy_options::overwrite_existing, ec))
        {
            result.failed.push_back({p.given, "could not copy it into the game folder: " + ec.message()});
            p.part.clear();
        }
    }

    // 4. Close, place, open again.
    for (auto& p : plan)
    {
        if (p.existing >= 0 && (p.same || !p.part.empty()))
        {
            const auto handle = static_cast<uint32_t>(p.group->archives[static_cast<uint32_t>(p.existing)].asyncHandle);
            p.closed = CloseSystemHandle(cache, handle);
        }
    }
    for (auto& p : plan)
    {
        if (p.existing < 0 || p.same || p.part.empty())
            continue;
        if (auto hashes = ArchiveHashes(p.target))
        {
            p.oldHashes = std::move(*hashes);
            p.oldRead = true;
        }
        else
        {
            LogError("Could not read the file table of %s before replacing it; resources only it held stay cached",
                     p.target.string().c_str());
        }
    }
    for (auto& p : plan)
    {
        if (p.same)
        {
            p.placed = true;
            continue;
        }
        if (p.part.empty())
            continue;
        if (MoveFileExW(p.part.c_str(), p.target.c_str(), MOVEFILE_REPLACE_EXISTING))
        {
            p.placed = true;
        }
        else
        {
            const auto error = GetLastError();
            std::error_code ec;
            std::filesystem::remove(p.part, ec);
            result.failed.push_back({p.given, "could not replace " + Utf8(p.target) + " (Windows error " +
                                                  std::to_string(error) + ")"});
        }
    }
    for (auto& p : plan)
    {
        if (p.closed)
        {
            const auto handle = static_cast<uint32_t>(p.group->archives[static_cast<uint32_t>(p.existing)].asyncHandle);
            if (!ReopenSystemHandle(cache, handle))
                LogError("Could not open %s again", p.target.string().c_str());
        }
    }

    // 5. Load the placed archives into a group of their own, then merge it into the mod group.
    RED4ext::DynArray<RED4ext::CString> paths;
    for (const auto& p : plan)
    {
        if (p.archive && p.placed)
            paths.EmplaceBack(p.target.string().c_str());
    }
    RED4ext::DynArray<RED4ext::ResourcePath> loaded;
    if (paths.size())
    {
        RED4ext::ArchiveGroup hotGroup{};
        const auto flag = Find().loadArchives(nullptr, hotGroup, paths, loaded, 0, 2);
        Log("Loaded %u archive(s) holding %u resource(s) (loader answered %d)", static_cast<uint32_t>(hotGroup.archives.size()), static_cast<uint32_t>(loaded.size()),
            flag ? 1 : 0);
        result.resources = static_cast<uint32_t>(loaded.size());

        // Game 2.51's depot has a lock (depot +0xC0) that its own archive loading holds while it
        // changes the groups; REDswap holds it too while it puts the loaded archives in place.
        std::lock_guard depotLock(depot->lock);
        for (auto& p : plan)
        {
            if (!p.archive || !p.placed)
                continue;
            const auto target = p.target.string();
            bool inHot = false;
            for (auto& archive : hotGroup.archives)
            {
                if (!SameText(archive.path.c_str(), target.c_str()))
                    continue;
                inHot = true;
                bool found = false;
                const auto at = PositionOf(p.group->archives, archive.path.c_str(), found);
                if (found)
                    p.group->archives[at] = archive;
                else
                    p.group->archives.Emplace(p.group->archives.Begin() + at, archive);
                break;
            }
            p.loaded = inHot;
            if (inHot)
                result.done.push_back({p.given, target, p.same ? "reloaded" : (p.existing >= 0 ? "replaced" : "added")});
            else
                result.failed.push_back({p.given, "the game did not load it (see red4ext/logs)"});
        }
    }
    for (const auto& p : plan)
    {
        if (!p.archive && p.placed)
            result.done.push_back({p.given, Utf8(p.target), "config"});
    }

    // 6. Drop what the swapped archives hold from the resource loader, so the next request
    //    reads the new files, and what the replaced archives held that the new ones do not, so
    //    the next request reads it from wherever it is now (#29).
    std::unordered_set<uint64_t> held;
    for (const auto& path : loaded)
        held.insert(path.hash);
    std::vector<RED4ext::ResourcePath> left;
    for (const auto& p : plan)
    {
        if (!p.loaded || !p.oldRead)
            continue;
        for (const auto hash : p.oldHashes)
        {
            if (held.insert(hash).second)
                left.emplace_back(hash);
        }
    }
    result.left = static_cast<uint32_t>(left.size());
    auto* loader = RED4ext::ResourceLoader::Get();

    // watch=on: before anything is dropped, each left path's token, the mod archive that holds
    // it now, and whether the depot finds it (#29's diagnostics).
    if (aOptions.watch && !left.empty())
    {
        std::unordered_map<uint64_t, std::string> holder;
        for (auto* group : groups)
        {
            for (const auto& archive : group->archives)
            {
                if (const auto hashes = ArchiveHashes(FromUtf8Path(archive.path.c_str())))
                {
                    for (const auto hash : *hashes)
                        holder.emplace(hash, NameOf(archive.path.c_str()));
                }
            }
        }
        Log("%zu left path(s)%s:", left.size(), aOptions.keepLeft ? ", kept (left=keep)" : "");
        for (size_t i = 0; i < left.size() && i < LeftLogLimit; ++i)
        {
            const auto there = holder.find(left[i].hash);
            Log("  left %llu: %s; a mod archive holds it: %s; the depot finds it: %s", left[i].hash,
                GameTokenState(loader, left[i]).c_str(), there == holder.end() ? "none" : there->second.c_str(),
                depot->ResourceExists(left[i]) ? "yes" : "no");
        }
    }
    if (aOptions.keepLeft)
        left.clear();

    std::vector<uint64_t> leftDropped;
    if (loaded.size() || left.size())
    {
        std::unique_lock tokens(loader->tokenLock);
        const auto drop = [&](RED4ext::ResourcePath aPath) {
            bool dropped = false;
            auto* token = loader->tokens.Get(aPath);
            if (token && token->instance)
            {
                // As RED Hot Tools does: the weak reference is let go of without touching the
                // token's counts, which the game still owns.
                token->refCount = nullptr;
                token->instance = nullptr;
                loader->tokens.Remove(aPath);
                dropped = true;
            }
            RED4ext::Handle<RED4ext::CResource> resource;
            Find().forgetResource(reinterpret_cast<uintptr_t>(loader->bank.GetPtr()), resource, aPath);
            return dropped;
        };
        for (const auto& path : loaded)
        {
            if (drop(path))
                ++result.invalidated;
        }
        for (const auto& path : left)
        {
            if (drop(path))
            {
                ++result.leftInvalidated;
                leftDropped.push_back(path.hash);
            }
        }
    }

    // 7. Load each dropped left path again at once, from wherever the game now finds it, so it is
    //    ready before anything asks for it. Without this the game's own next request came about
    //    0.4 s after a swap, when the host refreshes what V wears, and one swap in three runs
    //    crashed in ArchiveXL's garment code on the mesh that was still loading (#29). A path no
    //    archive holds any more is not asked for: nothing can load it.
    std::vector<RED4ext::SharedPtr<RED4ext::ResourceToken<>>> reloads;
    if (!leftDropped.empty())
    {
        // 2.5's request by path; game 2.51's address list has none, so there the request it built:
        // the SDK's default ResourceRequest (2.5's by-path function builds exactly that, then
        // calls this one).
        const auto load = reinterpret_cast<LoadByPath_t>(ResolveQuiet(LoadByPathHash));
        const auto request = load ? nullptr : reinterpret_cast<LoadRequest_t>(ResolveQuiet(LoadRequestHash));
        if (!load && !request)
            LogError("The loader's request functions are not in RED4ext's address list; left paths load when the game asks");
        for (const auto hash : leftDropped)
        {
            if ((!load && !request) || !depot->ResourceExists(RED4ext::ResourcePath(hash)))
                continue;
            RED4ext::SharedPtr<RED4ext::ResourceToken<>> token;
            if (load)
            {
                load(loader, token, RED4ext::ResourcePath(hash));
            }
            else
            {
                const RED4ext::ResourceRequest asked{RED4ext::ResourcePath(hash)};
                request(loader, token, asked);
            }
            if (token.instance)
                reloads.push_back(token);
        }
        result.leftReloaded = static_cast<uint32_t>(reloads.size());
    }
    if (aOptions.watch && !leftDropped.empty())
        WatchLeft(leftDropped, reloads);
    // Held until the next swap, so a load is not let go of before the game takes it.
    g_reloads = std::move(reloads);

    if (!result.done.empty() && aOptions.archiveXL)
        ReloadArchiveXL(result);
    else if (!result.done.empty())
        Log("ArchiveXL.Reload skipped (axl=off)");

    return result;
}
} // namespace redswap
