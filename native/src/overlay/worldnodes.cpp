// World node registry (#24, docs/world.md "World node registry (#24)"): which sector and node a
// world object comes from, for EDGEbuilder's inspector. Static nodes (buildings, street
// furniture, decals, lights, foliage) are not entities, and on game 2.5 a sector keeps a node's
// path only as a hash, so nothing in the game API names the node a click hit. RED Hot Tools
// solves it with hooks on sector loading and node-instance setup; this is a port of its
// WorldNodeRegistry and part of its WorldInspector (MIT, by psiberx; LICENSE-RedHotTools.txt
// beside the plugin) to game 2.5, in REDnode's plugin so any package can use it.
//
//   nodes.start {} -> {"attached":[...],"note"}
//     Attaches the hooks (once). Sectors that load from then on are recorded: start it, then
//     load a save so every sector around V loads again. Attached only on this call, so players
//     who never use it run none of it.
//   nodes.state {} -> {"attached","layout","sectors","setups","instances","hidden","refused",...}
//   nodes.pick {"from":[x,y,z]?,"dir":[x,y,z]?,"max":50,"limit":20,"kinds":[...]?,"all":false,
//               "physics":true,"groups":["Static"]?}
//     -> {"hits":[node...],"physicsHit":{"point":[x,y,z],"distance":d,"group"}|null,"looked":n,"ms":t}
//     Every recorded node whose box the ray crosses, nearest first (bounds mode). Default ray: the
//     camera's. With physics, the static collision is cast too and each hit says whether its box
//     holds that point. "groups" (#60): the collision groups the line is cast over, the nearest hit
//     across them winning (a bake's solid objects are "Dynamic"); default ["Static"].
//     N2a (0.93.0): "exclude" leaves those classes out; "groups" defaults to ["Static","Dynamic",
//     "Vehicle","AI","Ragdoll"] (0.93.2);
//     physicsHit.object names what the collision line hit (PhysicsProxy_GetHitObject): a node
//     instance the registry knows, or an entity, mapped to its entity node when it has one; that
//     node comes first in hits ("fromHit": true).
//   nodes.kinds {} -> {"kinds":[{"kind","count","streamed"}...]}: the node classes recorded, most first.
//   N2c (0.95.0): nodes.near {"at":[x,y,z]?,"radius":30,"limit":50,"kinds"?,"exclude"?,"all":false,
//               "helpers":false} -> {"nodes":[node+"distance"...],"found","looked","ms","waitMs"}: the
//     nodes whose box comes within radius of the point (default the camera), nearest first; a node
//     is looked at when its centre is within radius + 50 m.
//   nodes.lookup {"text"} -> {"hash","nodes":[node...]}: a registry id ("0x<sector>:<entry>"), a node
//     reference ("#name", "$/..."; hashed as the SDK's NodeRef does) or its hash in decimal or 0x hex,
//     matched against each recorded node's global id. Only sectors loaded since the registry started.
//   Picks and lists read under the shared lock (the hooks record sectors under the exclusive one),
//   and answer "waitMs", the time spent waiting for it (0.95.0).
//   nodes.get {"id":"0x<sector>:<instance>"} -> node | null
//   N2d (0.96.0): stream.set {"at":[x,y,z]} makes the world stream around that point instead of V,
//     stream.clear {} gives it back, stream.state {} -> {"active","at","hooked"}. A hook before
//     StreamingSystem_CollectNodeParallel (hash 288107567; its third argument is the position the
//     streaming collects around, as RED Hot Tools has it, the same in 2.5 and 2.51 by static reading)
//     replaces the position while it is on. Attached at the first stream.set. The host lets one
//     package with the "stream" permission hold it, and gives it back when that package stops.
//   An id may also be "entity:<entity id hash>" for nodes.highlight and nodes.visible: the whole
//   entity is outlined (entRenderHighlightEvent) or its visual components hidden (TemporaryHide).
//   nodes.highlight {...} -> {"done":false,"why"}: not on 2.5 yet (see below)
//   nodes.visible {"id","visible":false} -> {"done","was","id"}: hides or shows the node for the
//     session, through the game's own WorldNodeInstance_SetVisibility. A hidden node streamed in
//     again is hidden again (on the game thread, after its attach).
//
// node: {"id","kind","instanceKind","sector","instance","instanceCount","index","nodeCount",
//        "nodeId","proxyId","flags","position","orientation","scale","bounds","boundsFrom",
//        "resource","appearance","streamed","attached","visible","hidden","distance"?,"holdsHit"?}
// The id is the sector's path hash and the instance's index in it: the same for a node every
// time its sector loads, so EDGEbuilder can store it (with REDbridge reading the same sector).
//
// Game 2.5 (0.66.1, from 0.66.0's crash and its dump, and a static reading of 2.5's code):
//   - The sector's node buffer is still at +0x40, but its node list moved from buffer+0x28 to
//     buffer+0x30 (8 new bytes after the setups' DataBuffer: the "pointer" 0x44 0.66.0 followed),
//     and a setup's node index from a 16-bit field at +0x78 to +0x80 (the fields after +0x68 moved
//     8 bytes). The layout is not assumed: the first sectors try each candidate place and keep the
//     one where every setup's node is the node its index names, and log it.
//   - A node instance's place (+0x30), orientation (+0x40), scale (+0x50) and node (+0x60) are as
//     RED Hot Tools has them (2.5's WorldNodeInstance_Initialize copies them there); its state
//     bits moved from +0x88 to +0x8C (attached bit 5, visible bit 9).
//   - The game's crash handler takes a fault before __try does, so nothing here relies on __try.
//     Unknown memory (the layout candidates at the first sector, an instance class's fields the
//     first time it is seen) is checked with VirtualQuery before it is read, and an unknown object's
//     class is asked for only once it passes the engine's own check (an ISerializable's weak self
//     handle at +0x08 points back at it). Known memory (the game's own buffers once the layout has
//     checked out, its node and instance objects) is read directly: VirtualQuery costs milliseconds
//     in this game, and the game waits for each sector to be recorded (0.66.2, with a check per
//     setup, held a save load for minutes).
//   - Boxes come from the node instance's mesh (a CMesh handle found among its fields, checked as
//     above, and the mesh's RTTI "boundingBox") rather than worldNode's virtual GetBoundingBox,
//     whose slot (0x108 in 2.31) is unverified on 2.5. A node with no mesh gets a 1 m box at its
//     place (boundsFrom "place").
//   - The outline needs the render proxies' offsets in each instance class, unverified on 2.5, so
//     nodes.highlight answers why not; the first instance of each class logs its candidate fields
//     and vtable slots for a static check.

#include "jvalue.hpp"
#include "overlay.hpp"
#include "bones.hpp"
#include "pins.hpp"
#include "vtable.hpp"

#include <RED4ext/NodeRef.hpp>
#include <RED4ext/Scripting/Natives/CResource.hpp>

#include <algorithm>
#include <cctype>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <deque>
#include <mutex>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace rednode::overlay::detail
{
namespace
{
using namespace RED4ext;
using json::Value;

// RED4ext's address list hashes (cyberpunk2077_addresses.json, the same names in 2.31 and 2.5).
constexpr uint32_t SectorReadyHash = 3972601611;    // StreamingSector_OnReady
constexpr uint32_t SectorDtorHash = 3420392384;     // StreamingSector_dtor
constexpr uint32_t NodeInitializeHash = 624308217;  // WorldNodeInstance_Initialize
constexpr uint32_t NodeAttachHash = 3515291207;     // WorldNodeInstance_Attach
constexpr uint32_t NodeVisibilityHash = 2290487415; // WorldNodeInstance_SetVisibility (instance, bool)
constexpr uint32_t ProxyHighlightHash = 1093803822;  // RenderProxy_SetHighlightParams (proxy, params*): bytes see-through, pattern, fill, outline
constexpr uint32_t ProxyScanningHash = 2838044016;   // RenderProxy_SetScanningState (proxy, state): writes proxy+0x22
// N2a: (out Handle<ISerializable>, proxy id, index 0 or 1) -> the node instance or entity a physics
// proxy belongs to; the same arguments in 2.5 (+0x27d2d0) and 2.51 (+0x69ea90), static reading.
constexpr uint32_t PhysicsHitObjectHash = 2394822845; // PhysicsProxy_GetHitObject
// N2b's run (2026-12-13): the node's SetVisibility alone left some meshes drawn (a piece of cardboard
// in a cooked static mesh node, while a dumpster in the same node went). RED Hot Tools also hides
// the node's render proxy. RenderProxy_SetVisibility (1790971865) is in 2.5's list but built into
// its callers in 2.51; both versions flip the proxy's visible bit (+0x23, bit 1) and call
// RenderProxy_UpdateVisibility (proxy) when (flags & 6) == 6 changes (2.51 +0x6070e0's inlined
// copy, static reading). The update is in both lists: 2.5 +0x402428, 2.51 +0x607e20.
constexpr uint32_t ProxyUpdateVisibilityHash = 2124419179; // RenderProxy_UpdateVisibility

constexpr size_t SetupSize = 0x90;
constexpr size_t SetupNode = 0x50;
constexpr size_t SetupNodeId = 0x58;
constexpr size_t SetupProxyId = 0x60;
constexpr size_t InstancePlace = 0x30;  // Vector4, then the orientation quaternion at 0x40
constexpr size_t InstanceScale = 0x50;  // Vector3
constexpr size_t InstanceState = 0x8C;  // 2.5 (0x88 in 2.31): bit 5 attached, bit 9 visible

// The hooked functions are passed all four argument registers and their own return value back,
// whatever they really take and give (0.66.1 dropped OnReady's return value by recording after
// it, and save loads hung on the loading screen).
using Hooked_t = uint64_t (*)(void*, void*, void*, void*);
using SectorReady_t = Hooked_t;
using SectorDtor_t = Hooked_t;
using NodeInitialize_t = Hooked_t;
using NodeAttach_t = Hooked_t;
using NodeVisibility_t = void (*)(void*, bool);
struct HighlightParams
{
    bool seeThroughWalls; // 00
    uint8_t patternType;  // 01
    uint8_t fillIndex;    // 02: 0 clears (2.5 takes another branch)
    uint8_t outlineIndex; // 03
    float opacity;        // 04
    bool forced;          // 08
};
using ProxyHighlight_t = uint8_t (*)(void*, const HighlightParams*);
using ProxyScanning_t = uint8_t (*)(void*, int8_t);
ProxyHighlight_t g_proxyHighlight = nullptr;
ProxyScanning_t g_proxyScanning = nullptr;
using HitObject_t = void* (*)(Handle<ISerializable>&, uint32_t, uint32_t);
HitObject_t g_hitObject = nullptr;
using ProxyUpdate_t = void (*)(void*);
ProxyUpdate_t g_proxyUpdate = nullptr;

SectorReady_t g_sectorReady = nullptr;
SectorDtor_t g_sectorDtor = nullptr;
NodeInitialize_t g_nodeInitialize = nullptr;
NodeAttach_t g_nodeAttach = nullptr;
void* g_places[4] = {};
bool g_attached[4] = {};
NodeVisibility_t g_nodeVisibility = nullptr;

// ---- memory checks: VirtualQuery, since __try does not catch in this game ----

bool Readable(const void* aAt, size_t aBytes)
{
    const auto p = reinterpret_cast<uintptr_t>(aAt);
    if (p < 0x10000 || p > 0x7FFFFFFEFFFF || aBytes == 0)
        return false;
    uintptr_t at = p;
    const uintptr_t end = p + aBytes;
    while (at < end)
    {
        MEMORY_BASIC_INFORMATION mbi{};
        if (!VirtualQuery(reinterpret_cast<void*>(at), &mbi, sizeof(mbi)) || mbi.State != MEM_COMMIT)
            return false;
        const DWORD prot = mbi.Protect & 0xFF;
        if ((mbi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) || prot == PAGE_EXECUTE)
            return false;
        at = reinterpret_cast<uintptr_t>(mbi.BaseAddress) + mbi.RegionSize;
    }
    return true;
}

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

template<typename T>
bool Read(const void* aAt, T& aOut)
{
    if (!Readable(aAt, sizeof(T)))
        return false;
    std::memcpy(&aOut, aAt, sizeof(T));
    return true;
}

// An engine object: readable, a vtable in the exe, and its weak self handle (ISerializable +0x08)
// pointing back at it. Only then is it safe to ask for its class.
bool IsObject(const void* aObject)
{
    const void* vtable = nullptr;
    const void* self = nullptr;
    if (!Read(aObject, vtable) || !InImage(vtable))
        return false;
    if (!Read(static_cast<const uint8_t*>(aObject) + 0x08, self))
        return false;
    return self == aObject;
}

CClass* TypeOf(void* aObject)
{
    return IsObject(aObject) ? static_cast<ISerializable*>(aObject)->GetType() : nullptr;
}

uintptr_t Resolve(uint32_t aHash)
{
    using Resolve_t = uintptr_t (*)(uint32_t);
    static const auto resolve = []() -> Resolve_t {
        const auto red4ext = GetModuleHandleW(L"RED4ext.dll");
        return red4ext ? reinterpret_cast<Resolve_t>(GetProcAddress(red4ext, "RED4ext_ResolveAddress")) : nullptr;
    }();
    return resolve ? resolve(aHash) : 0;
}

// The sector's destructor: by its hash (2.31, 2.5), else (2.51, whose address list has none) the
// deleting destructor in the sector's vtable, slot 3 beside OnReady at slot 5 (vtable.hpp). The
// deleting destructor takes (sector, flags) and runs the destructor's work first, so the hook
// forgets the sector at the same moment. Found once.
uintptr_t SectorDtorPlace(const char*& aHow)
{
    if (const uintptr_t at = Resolve(SectorDtorHash))
    {
        aHow = "address list";
        return at;
    }
    aHow = "vtable";
    static const uintptr_t found = []() -> uintptr_t {
        const uintptr_t onReady = Resolve(SectorReadyHash);
        if (!onReady)
            return 0;
        const auto* image = reinterpret_cast<const uint8_t*>(GetModuleHandleW(nullptr));
        const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(image + reinterpret_cast<const IMAGE_DOS_HEADER*>(image)->e_lfanew);
        const IMAGE_SECTION_HEADER* section = IMAGE_FIRST_SECTION(nt);
        std::vector<vtable::Range> code, data;
        for (WORD i = 0; i < nt->FileHeader.NumberOfSections; i++, section++)
        {
            const vtable::Range r{image + section->VirtualAddress, image + section->VirtualAddress + section->Misc.VirtualSize};
            if (section->Characteristics & IMAGE_SCN_MEM_EXECUTE)
                code.push_back(r);
            else if (std::strncmp(reinterpret_cast<const char*>(section->Name), ".rdata", 8) == 0)
                data.push_back(r);
        }
        const auto started = std::chrono::steady_clock::now();
        int count = 0;
        const uint64_t at = vtable::SlotBeside(data, code, onReady, 5, 3, &count);
        Log("World nodes: the sector's deleting destructor by its vtable: %d table(s), at +0x%llx (%.1f ms)", count,
            static_cast<unsigned long long>(at ? at - reinterpret_cast<uint64_t>(image) : 0),
            std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count());
        return static_cast<uintptr_t>(at);
    }();
    return found;
}
uint64_t Rva(const void* aAt)
{
    return reinterpret_cast<uintptr_t>(aAt) - reinterpret_cast<uintptr_t>(GetModuleHandleW(nullptr));
}

std::string Hex(uint64_t aValue)
{
    char buf[24];
    std::snprintf(buf, sizeof(buf), "0x%llx", static_cast<unsigned long long>(aValue));
    return buf;
}
std::string IdOf(uint64_t aSector, uint32_t aInstance)
{
    return Hex(aSector) + ":" + std::to_string(aInstance);
}
std::string Num(double aValue)
{
    if (!std::isfinite(aValue))
        return "null";
    char buf[32];
    std::snprintf(buf, sizeof(buf), "%.3f", aValue);
    std::string s = buf;
    while (!s.empty() && s.back() == '0')
        s.pop_back();
    if (!s.empty() && s.back() == '.')
        s.pop_back();
    return s == "-0" ? "0" : s;
}
std::string Vec(const float* aV, int aN)
{
    std::string out = "[";
    for (int i = 0; i < aN; ++i)
        out += (i ? "," : "") + Num(aV[i]);
    return out + "]";
}

// ---- the layout, found at the first sectors ----

struct Layout
{
    size_t buffer = 0;     // the node buffer in the sector
    size_t nodes = 0;      // the node list in the buffer
    size_t index = 0;      // the node index in a setup
    bool wide = false;     // the index is the low 19 bits of a 32-bit field
};
// One candidate for each version seen: 2.5 first (from the dump), then RED Hot Tools' 2.31.
constexpr Layout Candidates[] = {
    {0x40, 0x30, 0x80, false},
    {0x40, 0x30, 0x70, true},
    {0x40, 0x28, 0x78, false},
    {0x48, 0x30, 0x80, false},
};
std::atomic<int> g_layout{-1}; // index into Candidates

struct BufferView
{
    const uint8_t* setups = nullptr;
    uint32_t setupBytes = 0;
    const uint8_t* nodes = nullptr; // Handle<worldNode> entries, 0x10 each
    uint32_t nodeCount = 0;
};

uint32_t IndexOf(const uint8_t* aSetup, const Layout& aL)
{
    if (aL.wide)
        return *reinterpret_cast<const uint32_t*>(aSetup + aL.index) & 0x7FFFF;
    return *reinterpret_cast<const uint16_t*>(aSetup + aL.index);
}

// Reads the buffer as aL says and checks it: sizes in range, the blocks readable, and each of the
// first 16 setups' node the node its index names.
bool ReadBuffer(const void* aSector, const Layout& aL, BufferView& aOut, bool aCareful)
{
    // aCareful (finding the layout): every read is checked with VirtualQuery. Once a layout has
    // checked out, the sector's buffer is the game's own and is read directly: VirtualQuery
    // costs milliseconds in this game, and the game waits for each sector (0.66.2 took minutes).
    const auto* base = static_cast<const uint8_t*>(aSector) + aL.buffer;
    if (aCareful && !Readable(base, aL.nodes + 0x10))
        return false;
    uint32_t nodeCap = 0;
    std::memcpy(&aOut.setups, base, sizeof(aOut.setups));
    std::memcpy(&aOut.setupBytes, base + 0x08, sizeof(aOut.setupBytes));
    std::memcpy(&aOut.nodes, base + aL.nodes, sizeof(aOut.nodes));
    std::memcpy(&nodeCap, base + aL.nodes + 0x08, sizeof(nodeCap));
    std::memcpy(&aOut.nodeCount, base + aL.nodes + 0x0C, sizeof(aOut.nodeCount));
    if (aOut.setupBytes % SetupSize != 0 || aOut.setupBytes / SetupSize > 2000000 || aOut.nodeCount > nodeCap ||
        aOut.nodeCount > 2000000)
        return false;
    const uint32_t count = aOut.setupBytes / static_cast<uint32_t>(SetupSize);
    if (!count)
        return true;
    if (!aOut.nodeCount || !aOut.setups || !aOut.nodes)
        return false;
    if (aCareful && (!Readable(aOut.setups, aOut.setupBytes) || !Readable(aOut.nodes, aOut.nodeCount * 0x10ull)))
        return false;
    const uint32_t check = count < 16 ? count : 16;
    for (uint32_t i = 0; i < check; ++i)
    {
        const uint8_t* s = aOut.setups + i * SetupSize;
        const uint32_t index = IndexOf(s, aL);
        if (index >= aOut.nodeCount)
            return false;
        const void* node = *reinterpret_cast<void* const*>(s + SetupNode);
        const void* named = *reinterpret_cast<void* const*>(aOut.nodes + index * 0x10);
        if (!node || node != named)
            return false;
    }
    return true;
}

// ---- what is recorded ----

struct SetupData
{
    uint64_t sector = 0;
    uint32_t instance = 0;
    uint32_t instanceCount = 0;
    uint32_t index = 0;
    uint32_t nodeCount = 0;
    void* node = nullptr;
    uint64_t nodeType = 0;
    uint64_t nodeId = 0;
    uint64_t proxyId = 0;
    uint16_t flags = 0; // the 16 bits after the index (RED Hot Tools' interior flag is 0x40 there, unverified on 2.5)
    float pos[3] = {};
    float rot[4] = {0, 0, 0, 1};
    float scale[3] = {1, 1, 1};
    // The box in the world, worked out when a pick first needs it, from the live instance.
    bool boxDone = false;
    bool boxFromMesh = false;
    bool boxFromScale = false; // a decal: a unit box scaled as the instance is (unverified)
    float min[3] = {};
    float max[3] = {};
};

SRWLOCK g_lock = SRWLOCK_INIT;
std::unordered_map<const void*, SetupData> g_setups;
std::unordered_map<const void*, const void*> g_instanceSetup;
struct InstanceRef
{
    const void* raw = nullptr;
    WeakHandle<ISerializable> weak;
};
std::unordered_map<const void*, InstanceRef> g_setupInstance;
std::atomic<size_t> g_hiddenCount{0}; // g_hidden's size, read without the lock
std::unordered_map<std::string, const void*> g_byId;
std::unordered_set<std::string> g_hidden;
std::deque<const void*> g_attachedQueue;
// N2c follow-up: the boxes worked out ahead of the picks (game thread; WorkOutBoxesAhead).
std::vector<const void*> g_boxWork;
size_t g_boxNext = 0;
uint32_t g_boxFrame = 0;
uint64_t g_boxesAhead = 0;
double g_boxAheadMs = 0;
double g_boxWorstUs = 0;
std::unordered_set<uint64_t> g_classesLogged;
std::unordered_map<const void*, std::pair<const uint8_t*, const uint8_t*>> g_sectorRanges; // sector -> its setups

std::atomic<uint64_t> g_sectors{0};
std::atomic<uint64_t> g_badSectors{0};
std::atomic<uint64_t> g_refused{0}; // reads refused by a memory check
std::atomic<uint64_t> g_initialized{0};
std::atomic<uint64_t> g_sectorMs10{0};
std::atomic<uint64_t> g_forgetMs10{0};
std::atomic<uint64_t> g_forgotten{0};

void RecordSector(void* aSector)
{
    const auto started = std::chrono::steady_clock::now();
    BufferView v;
    int which = g_layout.load();
    if (which < 0)
    {
        for (int i = 0; i < static_cast<int>(std::size(Candidates)); ++i)
        {
            BufferView t;
            if (ReadBuffer(aSector, Candidates[i], t, true) && t.setupBytes)
            {
                int expected = -1;
                if (g_layout.compare_exchange_strong(expected, i))
                {
                    const auto& c = Candidates[i];
                    Log("World nodes: layout found: node buffer at sector+0x%zx, node list at buffer+0x%zx, node index at "
                        "setup+0x%zx%s",
                        c.buffer, c.nodes, c.index, c.wide ? " (19 bits)" : " (16 bits)");
                }
                which = g_layout.load();
                break;
            }
        }
        if (which < 0)
        {
            if (++g_badSectors <= 5)
                Log("World nodes: no known layout fits this sector's node buffer (sector at %p)", aSector);
            return;
        }
    }
    const Layout& layout = Candidates[which];
    if (!ReadBuffer(aSector, layout, v, false))
    {
        if (++g_badSectors <= 5)
            Log("World nodes: a sector's node buffer did not check out with the layout found");
        return;
    }
    const uint64_t sectorHash = reinterpret_cast<CResource*>(aSector)->path.hash;
    const uint32_t count = v.setupBytes / static_cast<uint32_t>(SetupSize);
    std::vector<std::pair<const void*, SetupData>> found;
    found.reserve(count);
    // Each node's class, once per node in the node list (the game's own handles).
    std::vector<uint64_t> types(v.nodeCount, 0);
    for (uint32_t k = 0; k < v.nodeCount; ++k)
    {
        auto* node = *reinterpret_cast<ISerializable* const*>(v.nodes + k * 0x10);
        if (auto* type = node ? node->GetType() : nullptr)
            types[k] = type->GetName().hash;
    }
    for (uint32_t i = 0; i < count; ++i)
    {
        const uint8_t* s = v.setups + i * SetupSize; // the whole block was checked readable
        SetupData d;
        const auto* t = reinterpret_cast<const float*>(s);
        d.pos[0] = t[0];
        d.pos[1] = t[1];
        d.pos[2] = t[2];
        for (int k = 0; k < 4; ++k)
            d.rot[k] = t[4 + k];
        const auto* sc = reinterpret_cast<const float*>(s + 0x20);
        for (int k = 0; k < 3; ++k)
            d.scale[k] = sc[k];
        d.node = *reinterpret_cast<void* const*>(s + SetupNode);
        d.nodeId = *reinterpret_cast<const uint64_t*>(s + SetupNodeId);
        d.proxyId = *reinterpret_cast<const uint64_t*>(s + SetupProxyId);
        d.index = IndexOf(s, layout);
        d.flags = layout.wide ? static_cast<uint16_t>(*reinterpret_cast<const uint32_t*>(s + layout.index) >> 19)
                              : *reinterpret_cast<const uint16_t*>(s + layout.index + 2);
        d.sector = sectorHash;
        d.instance = i;
        d.instanceCount = count;
        d.nodeCount = v.nodeCount;
        d.nodeType = d.index < v.nodeCount ? types[d.index] : 0;
        found.emplace_back(s, d);
    }
    AcquireSRWLockExclusive(&g_lock);
    for (auto& [setup, d] : found)
    {
        g_byId[IdOf(d.sector, d.instance)] = setup;
        g_setups[setup] = d;
    }
    g_sectorRanges[aSector] = {v.setups, v.setups + v.setupBytes};
    ReleaseSRWLockExclusive(&g_lock);
    const uint64_t n = ++g_sectors;
    g_sectorMs10 += static_cast<uint64_t>(
        std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count() * 10);
    if (n == 1 || n % 250 == 0)
        Log("World nodes: %llu sectors recorded (%.0f ms), %llu forgotten (%.0f ms), %llu instances set up",
            static_cast<unsigned long long>(n), g_sectorMs10.load() / 10.0, static_cast<unsigned long long>(g_forgotten.load()),
            g_forgetMs10.load() / 10.0, static_cast<unsigned long long>(g_initialized.load()));
}

void ForgetSector(void* aSector)
{
    const auto started = std::chrono::steady_clock::now();
    AcquireSRWLockExclusive(&g_lock);
    const auto range = g_sectorRanges.find(aSector);
    if (range == g_sectorRanges.end())
    {
        ReleaseSRWLockExclusive(&g_lock);
        return;
    }
    const uint8_t* begin = range->second.first;
    const uint8_t* end = range->second.second;
    g_sectorRanges.erase(range);
    for (const uint8_t* s = begin; s < end; s += SetupSize)
    {
        const auto it = g_setups.find(s);
        if (it == g_setups.end())
            continue;
        const auto byId = g_byId.find(IdOf(it->second.sector, it->second.instance));
        if (byId != g_byId.end() && byId->second == s)
            g_byId.erase(byId);
        g_setups.erase(it);
        if (const auto inst = g_setupInstance.find(s); inst != g_setupInstance.end())
        {
            const auto back = g_instanceSetup.find(inst->second.raw);
            if (back != g_instanceSetup.end() && back->second == s)
                g_instanceSetup.erase(back);
            g_setupInstance.erase(inst);
        }
    }
    ReleaseSRWLockExclusive(&g_lock);
    ++g_forgotten;
    g_forgetMs10 += static_cast<uint64_t>(
        std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count() * 10);
}

// The sector is recorded after the game's own OnReady, so its setups are complete.
uint64_t SectorReadyDetour(void* aSector, void* a2, void* a3, void* a4)
{
    const uint64_t result = g_sectorReady(aSector, a2, a3, a4);
    RecordSector(aSector);
    return result;
}
uint64_t SectorDtorDetour(void* aSector, void* a2, void* a3, void* a4)
{
    ForgetSector(aSector);
    return g_sectorDtor(aSector, a2, a3, a4);
}
uint64_t NodeInitializeDetour(void* aInstance, void* aSetup, void* a3, void* a4)
{
    const uint64_t result = g_nodeInitialize(aInstance, aSetup, a3, a4);
    if (const uint64_t n = ++g_initialized; n == 1 || n % 50000 == 0)
        Log("World nodes: %llu node instances set up so far", static_cast<unsigned long long>(n));
    AcquireSRWLockShared(&g_lock);
    const bool known = g_setups.count(aSetup) != 0;
    ReleaseSRWLockShared(&g_lock);
    if (!known || !aInstance)
        return result;
    WeakHandle<ISerializable> weak = static_cast<ISerializable*>(aInstance)->ref;
    AcquireSRWLockExclusive(&g_lock);
    if (g_setups.count(aSetup))
    {
        g_instanceSetup[aInstance] = aSetup;
        g_setupInstance[aSetup] = InstanceRef{aInstance, std::move(weak)};
    }
    ReleaseSRWLockExclusive(&g_lock);
    return result;
}
uint64_t NodeAttachDetour(void* aInstance, void* a2, void* a3, void* a4)
{
    const uint64_t result = g_nodeAttach(aInstance, a2, a3, a4);
    if (g_hiddenCount.load(std::memory_order_relaxed) == 0)
        return result;
    AcquireSRWLockExclusive(&g_lock);
    g_attachedQueue.push_back(aInstance);
    ReleaseSRWLockExclusive(&g_lock);
    return result;
}

// ---- answers (game thread) ----

Handle<ISerializable> InstanceOf(const void* aSetup)
{
    const auto it = g_setupInstance.find(aSetup);
    return it == g_setupInstance.end() ? Handle<ISerializable>{} : it->second.weak.Lock();
}

int StateOf(const void* aInstance)
{
    uint16_t bits = 0;
    std::memcpy(&bits, static_cast<const uint8_t*>(aInstance) + InstanceState, sizeof(bits));
    return ((bits >> 5) & 1) | (((bits >> 9) & 1) << 1);
}

void Rotate(const float q[4], const float v[3], float out[3])
{
    const float x = q[0], y = q[1], z = q[2], w = q[3];
    const float tx = 2 * (y * v[2] - z * v[1]);
    const float ty = 2 * (z * v[0] - x * v[2]);
    const float tz = 2 * (x * v[1] - y * v[0]);
    out[0] = v[0] + w * tx + (y * tz - z * ty);
    out[1] = v[1] + w * ty + (z * tx - x * tz);
    out[2] = v[2] + w * tz + (x * ty - y * tx);
}

// The mesh among a node instance's fields: a Handle whose object is a CMesh. Fields 0x90 to
// 0x130, past the base instance (RED Hot Tools has the mesh at 0x98 to 0xB8 in each class).
std::unordered_map<uint64_t, int> g_meshField; // instance class -> its mesh field's offset, or -1 (game thread)

CResource* MeshOf(void* aInstance)
{
    static CClass* const mesh = CRTTISystem::Get()->GetClass("CMesh");
    auto* cls = mesh ? static_cast<ISerializable*>(aInstance)->GetType() : nullptr;
    if (!cls)
        return nullptr;
    const uint64_t key = cls->GetName().hash;
    auto known = g_meshField.find(key);
    if (known == g_meshField.end())
    {
        // Only the mesh node instance families keep a mesh handle in one field for every
        // instance (0.66.3 trusted a GI space's +0xB8, which held a mesh in one instance and
        // flags in the next, and the game crashed). For them, the first instance's fields are
        // checked carefully to find it.
        static const std::vector<CClass*> meshKinds = []() {
            std::vector<CClass*> out;
            for (const char* name : {"worldMeshNodeInstance", "worldInstancedMeshNodeInstance", "worldFoliageNodeInstance",
                                     "worldTerrainMeshNodeInstance", "worldBendedMeshNodeInstance",
                                     "worldStaticOccluderMeshNodeInstance", "worldInstancedDestructibleMeshNodeInstance"})
                if (auto* c = CRTTISystem::Get()->GetClass(name))
                    out.push_back(c);
            return out;
        }();
        const bool meshKind = std::any_of(meshKinds.begin(), meshKinds.end(), [&](CClass* c) { return cls->IsA(c); });
        int found = -1;
        if (meshKind && Readable(static_cast<uint8_t*>(aInstance) + 0x90, 0xA8))
        {
            for (size_t off = 0x90; off <= 0x130 && found < 0; off += 8)
            {
                void* object = nullptr;
                std::memcpy(&object, static_cast<uint8_t*>(aInstance) + off, sizeof(object));
                auto* type = object ? TypeOf(object) : nullptr;
                if (type && type->IsA(mesh))
                    found = static_cast<int>(off);
            }
        }
        known = g_meshField.emplace(key, found).first;
        if (found >= 0)
            Log("World nodes: %s keeps its mesh at +0x%x", CName(key).ToString(), found);
    }
    if (known->second < 0)
        return nullptr;
    void* object = nullptr;
    std::memcpy(&object, static_cast<uint8_t*>(aInstance) + known->second, sizeof(object));
    const auto at = reinterpret_cast<uintptr_t>(object);
    if (at < 0x10000 || at > 0x7FFFFFFEFFFF || (at & 7))
        return nullptr; // not a pointer: never followed
    auto* type = static_cast<ISerializable*>(object)->GetType();
    return type && type->IsA(mesh) ? static_cast<CResource*>(object) : nullptr;
}

// The setup's box in the world: the mesh's box, scaled, turned and placed as the instance is;
// without a live instance or a mesh, a 1 m box at the setup's place.
void WorkOutBox(const void* aSetup, SetupData& d)
{
    d.boxDone = true;
    d.boxFromMesh = false;
    auto instance = InstanceOf(aSetup);
    float lmin[3] = {-0.5f, -0.5f, -0.5f}, lmax[3] = {0.5f, 0.5f, 0.5f};
    float pos[3] = {d.pos[0], d.pos[1], d.pos[2]};
    float rot[4] = {d.rot[0], d.rot[1], d.rot[2], d.rot[3]};
    float scale[3] = {1, 1, 1};
    if (instance)
    {
        float place[12];
        std::memcpy(place, reinterpret_cast<uint8_t*>(instance.instance) + InstancePlace, sizeof(place));
        std::memcpy(pos, place, sizeof(pos));
        std::memcpy(rot, place + 4, sizeof(rot));
        std::memcpy(scale, place + 8, sizeof(scale));
        static CClass* const meshClass = CRTTISystem::Get()->GetClass("CMesh");
        if (auto* mesh = MeshOf(instance.instance); mesh && meshClass)
        {
            if (auto* prop = meshClass->GetProperty("boundingBox"))
            {
                float box[8];
                std::memcpy(box, reinterpret_cast<uint8_t*>(mesh) + prop->valueOffset, sizeof(box));
                {
                    bool ok = true;
                    for (int i = 0; i < 3; ++i)
                        ok = ok && std::isfinite(box[i]) && std::isfinite(box[4 + i]) && box[i] <= box[4 + i] &&
                             box[4 + i] - box[i] < 5000;
                    if (ok)
                    {
                        for (int i = 0; i < 3; ++i)
                        {
                            lmin[i] = box[i];
                            lmax[i] = box[4 + i];
                        }
                        d.boxFromMesh = true;
                    }
                }
            }
        }
    }
    // A decal projects through a unit box scaled as its instance is (unverified): its own scale
    // gives a box nearer the decal than a 1 m cube at its place, which ranked decals ahead of a
    // bench they lie under (0.66.6's test).
    static CClass* const decal = CRTTISystem::Get()->GetClass("worldStaticDecalNodeInstance");
    d.boxFromScale = !d.boxFromMesh && instance && decal && instance.instance->GetType() &&
                     instance.instance->GetType()->IsA(decal) && std::isfinite(scale[0]) && std::isfinite(scale[1]) &&
                     std::isfinite(scale[2]) && std::fabs(scale[0]) < 500 && std::fabs(scale[1]) < 500 && std::fabs(scale[2]) < 500;
    if (!d.boxFromMesh && !d.boxFromScale)
        for (float& s : scale)
            s = 1;
    for (int i = 0; i < 3; ++i)
    {
        d.min[i] = INFINITY;
        d.max[i] = -INFINITY;
    }
    for (int c = 0; c < 8; ++c)
    {
        const float corner[3] = {((c & 1) ? lmax[0] : lmin[0]) * scale[0], ((c & 2) ? lmax[1] : lmin[1]) * scale[1],
                                 ((c & 4) ? lmax[2] : lmin[2]) * scale[2]};
        float r[3];
        Rotate(rot, corner, r);
        for (int i = 0; i < 3; ++i)
        {
            d.min[i] = std::min(d.min[i], r[i] + pos[i]);
            d.max[i] = std::max(d.max[i], r[i] + pos[i]);
        }
    }
}

float RayBox(const float o[3], const float dir[3], const float mn[3], const float mx[3])
{
    float t0 = 0, t1 = INFINITY;
    for (int i = 0; i < 3; ++i)
    {
        if (std::fabs(dir[i]) < 1e-8f)
        {
            if (o[i] < mn[i] || o[i] > mx[i])
                return -1;
            continue;
        }
        float a = (mn[i] - o[i]) / dir[i];
        float b = (mx[i] - o[i]) / dir[i];
        if (a > b)
            std::swap(a, b);
        t0 = std::max(t0, a);
        t1 = std::min(t1, b);
        if (t0 > t1)
            return -1;
    }
    return t0;
}

std::string ClassName(uint64_t aHash)
{
    if (!aHash)
        return "";
    const char* s = CName(aHash).ToString();
    return s ? s : Hex(aHash);
}

// For the static check of the outline's render proxies (N2): the first live instance of each
// class logs its vtable's slots 0xF8 (UpdateVisibility in 2.31) and its fields from 0x90 to
// 0x1E0 that point at objects with a vtable in the exe (render proxies are not ISerializables).
[[maybe_unused]] void LogInstanceClass(void* aInstance, uint64_t aClass, void* aNode)
{
    if (!aClass || !g_classesLogged.insert(aClass).second)
        return;
    void** vtable = nullptr;
    void* slot = nullptr;
    if (!Read(aInstance, vtable) || !Read(reinterpret_cast<uint8_t*>(vtable) + 0xF8, slot))
        return;
    std::string fields;
    for (size_t off = 0x90; off <= 0x1E0; off += 8)
    {
        void* object = nullptr;
        void* vt = nullptr;
        if (!Read(static_cast<uint8_t*>(aInstance) + off, object) || !object || !Read(object, vt) || !InImage(vt))
            continue;
        char buf[64];
        std::snprintf(buf, sizeof(buf), " +0x%zx:vt+0x%llx%s", off, static_cast<unsigned long long>(Rva(vt)),
                      IsObject(object) ? "(object)" : "");
        fields += buf;
    }
    void** nodeVtable = nullptr;
    void* bounds = nullptr;
    const bool nodeOk = Read(aNode, nodeVtable) && Read(reinterpret_cast<uint8_t*>(nodeVtable) + 0x108, bounds);
    Log("World nodes: class %s: vtable +0x%llx, slot 0xF8 +0x%llx; node vtable +0x%llx, slot 0x108 +0x%llx; fields:%s",
        ClassName(aClass).c_str(), static_cast<unsigned long long>(Rva(vtable)),
        static_cast<unsigned long long>(Rva(slot)), nodeOk ? static_cast<unsigned long long>(Rva(nodeVtable)) : 0ull,
        nodeOk ? static_cast<unsigned long long>(Rva(bounds)) : 0ull, fields.c_str());
}

void ResourceOf(void* aNode, uint64_t aType, std::string& aResource, std::string& aAppearance)
{
    auto* cls = aType ? CRTTISystem::Get()->GetClass(CName(aType)) : nullptr;
    if (!cls)
        return;
    for (const char* name : {"mesh", "meshRef", "material", "entityTemplate", "foliageResource", "particleSystem"})
    {
        auto* prop = cls->GetProperty(name);
        uint64_t path = 0;
        if (prop)
            std::memcpy(&path, static_cast<uint8_t*>(aNode) + prop->valueOffset, sizeof(path));
        if (path)
        {
            aResource = Hex(path);
            break;
        }
    }
    if (auto* prop = cls->GetProperty("meshAppearance"))
    {
        uint64_t name = 0;
        std::memcpy(&name, static_cast<uint8_t*>(aNode) + prop->valueOffset, sizeof(name));
        if (name)
        {
            const char* s = CName(name).ToString();
            aAppearance = s ? s : Hex(name);
        }
    }
}

// Stand-ins and invisible helpers a pick skips unless asked ("helpers": true): distant LOD
// proxies (terrain, roads, prefabs, entities), occluders, collision, smart objects, GI spaces and
// shapes. 0.66.4's test: they held the hit and came first, and hiding them changed nothing seen.
bool IsHelper(uint64_t aType)
{
    static std::unordered_map<uint64_t, bool> known;
    const auto it = known.find(aType);
    if (it != known.end())
        return it->second;
    const std::string name = ClassName(aType);
    bool helper = false;
    for (const char* part : {"Proxy", "Occluder", "Collision", "SmartObject", "GISpace", "Shape", "AreaNode", "Navigation",
                             "Trigger", "Marker", "Reflection", "Acoustic", "Sound", "Audio"})
        helper = helper || name.find(part) != std::string::npos;
    known.emplace(aType, helper);
    return helper;
}

// An entity or device node's entity, by its entity id (the instance's +0xA0 handle on 2.5, as
// RED Hot Tools has it; checked carefully, since it is read for a few pick results only).
uint64_t EntityOf(void* aInstance)
{
    static CClass* const entityNode = CRTTISystem::Get()->GetClass("worldEntityNodeInstance");
    static CClass* const entity = CRTTISystem::Get()->GetClass("entEntity");
    auto* cls = static_cast<ISerializable*>(aInstance)->GetType();
    if (!entityNode || !entity || !cls || !cls->IsA(entityNode))
        return 0;
    void* object = nullptr;
    if (!Read(static_cast<uint8_t*>(aInstance) + 0xA0, object) || !object)
        return 0;
    auto* type = TypeOf(object);
    if (!type || !type->IsA(entity))
        return 0;
    auto* prop = type->GetProperty("entityID");
    uint64_t hash = 0;
    if (!prop || !Read(static_cast<uint8_t*>(object) + prop->valueOffset, hash))
        return 0;
    return hash;
}

// N2e (#52): an entity node's entity, by its global id: a static entity's id is its node's
// global id (EDGEbuilder's scene format records a door's globalId as its entity's id; RED Hot Tools
// finds a static entity's node the same way). The instance's +0xA0 read (EntityOf) finds nothing
// on 2.51 (V's door, 2026-12-13).
bool IsEntityNodeType(uint64_t aNodeType)
{
    static std::unordered_map<uint64_t, bool> known;
    const auto it = known.find(aNodeType);
    if (it != known.end())
        return it->second;
    static CClass* const entityNode = CRTTISystem::Get()->GetClass("worldEntityNode");
    CClass* cls = CRTTISystem::Get()->GetClass(CName(aNodeType));
    const bool yes = entityNode && cls && cls->IsA(entityNode);
    known.emplace(aNodeType, yes);
    return yes;
}

bool EntityInWorld(uint64_t aEntity)
{
    float at[3];
    std::string why;
    return aEntity && EntityPosition(aEntity, at, why);
}

// A node instance's render proxy, where 2.5 keeps it for the kinds seen in the game (0.66.4's
// class lines: the same render proxy vtable at RED Hot Tools' places): the mesh families and
// instanced destructibles at +0xC8, decals at +0xB0, bent meshes at +0xE0. Null for other kinds.
void* ProxyOf(void* aInstance)
{
    struct Kind
    {
        const char* cls;
        size_t offset;
    };
    static const Kind kinds[] = {{"worldBendedMeshNodeInstance", 0xE0}, {"worldStaticDecalNodeInstance", 0xB0},
                                 {"worldInstancedDestructibleMeshNodeInstance", 0xC8}, {"worldMeshNodeInstance", 0xC8}};
    auto* cls = static_cast<ISerializable*>(aInstance)->GetType();
    if (!cls)
        return nullptr;
    for (const auto& k : kinds)
    {
        auto* base = CRTTISystem::Get()->GetClass(k.cls);
        if (!base || !cls->IsA(base))
            continue;
        void* proxy = nullptr;
        void* vtable = nullptr;
        if (!Read(static_cast<uint8_t*>(aInstance) + k.offset, proxy) || !proxy || !Readable(proxy, 0x30) ||
            !Read(proxy, vtable) || !InImage(vtable))
            return nullptr;
        return proxy;
    }
    return nullptr;
}

std::string NodeJson(const void* aSetup, SetupData& d, const char* aExtra)
{
    if (!d.boxDone)
        WorkOutBox(aSetup, d);
    auto instance = InstanceOf(aSetup);
    const int state = instance ? StateOf(instance.instance) : -1;
    uint64_t instanceClass = 0;
    if (instance)
    {
        if (auto* type = instance.instance->GetType())
            instanceClass = type->GetName().hash;
        // S24's class diagnostic (vtable slots and fields, for the render proxies' offsets on 2.5) is
        // off: its memory checks cost about 0.5 s per class on the game thread, inside a pick (0.95.2's
        // retest). The offsets are known; call LogInstanceClass here again to see a new class.
    }
    std::string resource, appearance;
    ResourceOf(d.node, d.nodeType, resource, appearance);
    std::string out = "{\"id\":" + JsonString(IdOf(d.sector, d.instance));
    out += ",\"kind\":" + JsonString(ClassName(d.nodeType));
    out += ",\"instanceKind\":" + (instanceClass ? JsonString(ClassName(instanceClass)) : std::string("null"));
    out += ",\"sector\":" + JsonString(Hex(d.sector));
    out += ",\"instance\":" + std::to_string(d.instance) + ",\"instanceCount\":" + std::to_string(d.instanceCount);
    out += ",\"index\":" + std::to_string(d.index) + ",\"nodeCount\":" + std::to_string(d.nodeCount);
    out += ",\"nodeId\":" + (d.nodeId ? JsonString(Hex(d.nodeId)) : std::string("null"));
    out += ",\"proxyId\":" + (d.proxyId ? JsonString(Hex(d.proxyId)) : std::string("null"));
    out += ",\"flags\":" + std::to_string(d.flags);
    out += ",\"position\":" + Vec(d.pos, 3) + ",\"orientation\":" + Vec(d.rot, 4) + ",\"scale\":" + Vec(d.scale, 3);
    out += ",\"bounds\":{\"min\":" + Vec(d.min, 3) + ",\"max\":" + Vec(d.max, 3) + "}";
    out += std::string(",\"boundsFrom\":") + (d.boxFromMesh ? "\"mesh\"" : d.boxFromScale ? "\"scale\"" : "\"place\"");
    out += ",\"resource\":" + (resource.empty() ? std::string("null") : JsonString(resource));
    out += ",\"appearance\":" + (appearance.empty() ? std::string("null") : JsonString(appearance));
    out += std::string(",\"streamed\":") + (instance ? "true" : "false");
    out += ",\"attached\":" + std::string(state < 0 ? "null" : (state & 1) ? "true" : "false");
    out += ",\"visible\":" + std::string(state < 0 ? "null" : (state & 2) ? "true" : "false");
    out += std::string(",\"hidden\":") + (g_hidden.count(IdOf(d.sector, d.instance)) ? "true" : "false");
    if (instance)
    {
        if (const uint64_t entity = EntityOf(instance.instance))
            out += ",\"entity\":" + JsonString(std::to_string(entity));
        else if (d.nodeId && IsEntityNodeType(d.nodeType))
        {
            // N2e (#52): whether its working entity is in the world (after a load with the node
            // hidden, only its proxy came back in EDGEbuilder's D1a).
            const bool inWorld = EntityInWorld(d.nodeId);
            if (inWorld)
                out += ",\"entity\":" + JsonString(std::to_string(d.nodeId));
            out += std::string(",\"entityInWorld\":") + (inWorld ? "true" : "false");
        }
    }
    if (aExtra)
        out += aExtra;
    return out + "}";
}

bool ReadVec(const json::Value* aV, float aOut[3])
{
    if (!aV || aV->kind != Value::Kind::Array || aV->items.size() < 3)
        return false;
    for (int i = 0; i < 3; ++i)
        aOut[i] = static_cast<float>(aV->items[i].number);
    return true;
}
double NumberOr(const json::Value& aParams, const char* aKey, double aDefault)
{
    const auto* v = aParams.Get(aKey);
    return v && v->kind == Value::Kind::Number ? v->number : aDefault;
}
bool BoolOr(const json::Value& aParams, const char* aKey, bool aDefault)
{
    const auto* v = aParams.Get(aKey);
    return v && v->kind == Value::Kind::Bool ? v->boolean : aDefault;
}
std::string StringOr(const json::Value& aParams, const char* aKey)
{
    const auto* v = aParams.Get(aKey);
    return v && v->kind == Value::Kind::String ? v->text : std::string();
}

std::string Start(bool aInstances, std::string& aError)
{
    const auto* sdk = GetSdk();
    if (!sdk || !sdk->hooking)
    {
        aError = "RED4ext's hooking is not available";
        return {};
    }
    const struct
    {
        uint32_t hash;
        void* detour;
        void** original;
        const char* name;
    } hooks[] = {
        {SectorReadyHash, reinterpret_cast<void*>(&SectorReadyDetour), reinterpret_cast<void**>(&g_sectorReady), "sectorReady"},
        {SectorDtorHash, reinterpret_cast<void*>(&SectorDtorDetour), reinterpret_cast<void**>(&g_sectorDtor), "sectorGone"},
        {NodeInitializeHash, reinterpret_cast<void*>(&NodeInitializeDetour), reinterpret_cast<void**>(&g_nodeInitialize), "nodeInitialize"},
        {NodeAttachHash, reinterpret_cast<void*>(&NodeAttachDetour), reinterpret_cast<void**>(&g_nodeAttach), "nodeAttach"},
    };
    g_nodeVisibility = reinterpret_cast<NodeVisibility_t>(Resolve(NodeVisibilityHash));
    g_proxyHighlight = reinterpret_cast<ProxyHighlight_t>(Resolve(ProxyHighlightHash));
    g_proxyScanning = reinterpret_cast<ProxyScanning_t>(Resolve(ProxyScanningHash));
    g_hitObject = reinterpret_cast<HitObject_t>(Resolve(PhysicsHitObjectHash));
    g_proxyUpdate = reinterpret_cast<ProxyUpdate_t>(Resolve(ProxyUpdateVisibilityHash));
    // Checked before anything is attached: the OnReady hook alone would record sectors that are
    // never taken out when the game frees them (game 2.51's address list has no destructor hash,
    // so there it is found in the sector's vtable).
    const char* dtorHow = "";
    const uintptr_t dtorAt = g_attached[1] ? 0 : SectorDtorPlace(dtorHow);
    if (!g_attached[1] && !dtorAt)
    {
        aError = "the world node registry is not available on this game version: the sector destructor is neither in "
                 "RED4ext's address list nor found in the sector's vtable";
        return {};
    }
    std::string attached = "[";
    std::string missing;
    for (size_t i = 0; i < std::size(hooks); ++i)
    {
        if (i >= 2 && !aInstances)
            continue;
        if (!g_attached[i])
        {
            const uintptr_t at = i == 1 ? dtorAt : Resolve(hooks[i].hash);
            if (!at)
            {
                // Game 2.51 builds the node attach into the streaming jobs, so its address list has
                // none: UpdateWorldNodes hides hidden nodes again by their state bits instead.
                if (i == 3)
                {
                    static bool said = false;
                    if (!said)
                        Log("World nodes: nodeAttach is not in this game's address list; hidden nodes are hidden again by a "
                            "check of their state each frame");
                    said = true;
                    continue;
                }
                missing += std::string(missing.empty() ? "" : ", ") + hooks[i].name;
                continue;
            }
            g_places[i] = reinterpret_cast<void*>(at);
            g_attached[i] = sdk->hooking->Attach(GetHandle(), g_places[i], hooks[i].detour, hooks[i].original);
            Log("World nodes: %s hook at +0x%llx %s", hooks[i].name, static_cast<unsigned long long>(Rva(g_places[i])),
                g_attached[i] ? "attached" : "NOT attached");
        }
        if (g_attached[i])
            attached += std::string(attached.size() > 1 ? "," : "") + JsonString(hooks[i].name);
    }
    attached += "]";
    // The sector's destructor is needed too: without it the registry would keep sectors the game
    // has freed (game 2.51's address list has no hash for it).
    if (!g_attached[0] || !g_attached[1] || (aInstances && !g_attached[2]))
    {
        aError = "the world node hooks could not be attached" + (missing.empty() ? std::string() : " (missing: " + missing + ")");
        return {};
    }
    return "{\"attached\":" + attached + ",\"note\":" +
           JsonString("Sectors that load from now on are recorded: load a save so the sectors around V load again") + "}";
}

std::string State()
{
    AcquireSRWLockShared(&g_lock);
    const size_t setups = g_setups.size();
    size_t live = 0;
    for (const auto& [s, w] : g_setupInstance)
        live += w.weak.Lock() ? 1 : 0;
    const size_t hidden = g_hidden.size();
    ReleaseSRWLockShared(&g_lock);
    const int which = g_layout.load();
    std::string out = "{\"attached\":[";
    const char* names[] = {"sectorReady", "sectorGone", "nodeInitialize", "nodeAttach"};
    bool first = true;
    for (int i = 0; i < 4; ++i)
    {
        if (!g_attached[i])
            continue;
        out += std::string(first ? "" : ",") + JsonString(names[i]);
        first = false;
    }
    out += "],\"layout\":";
    if (which < 0)
        out += "null";
    else
    {
        const auto& c = Candidates[which];
        char buf[160];
        std::snprintf(buf, sizeof(buf), "\"buffer +0x%zx, nodes +0x%zx, index +0x%zx%s\"", c.buffer, c.nodes, c.index,
                      c.wide ? " (19 bits)" : "");
        out += buf;
    }
    out += ",\"sectors\":" + std::to_string(g_sectors.load()) + ",\"badSectors\":" + std::to_string(g_badSectors.load());
    out += ",\"setups\":" + std::to_string(setups) + ",\"instances\":" + std::to_string(live);
    out += ",\"initialized\":" + std::to_string(g_initialized.load());
    out += ",\"hidden\":" + std::to_string(hidden) + ",\"refused\":" + std::to_string(g_refused.load());
    out += ",\"sectorMs\":" + Num(g_sectorMs10.load() / 10.0) + ",\"forgotten\":" + std::to_string(g_forgotten.load()) +
           ",\"forgetMs\":" + Num(g_forgetMs10.load() / 10.0);
    out += ",\"boxesAhead\":" + std::to_string(g_boxesAhead) + ",\"boxAheadMs\":" + Num(g_boxAheadMs) +
           ",\"boxWorstUs\":" + Num(g_boxWorstUs);
    out += std::string(",\"canHide\":") + (g_nodeVisibility ? "true" : "false");
    out += std::string(",\"canHighlight\":") + (g_proxyHighlight ? "true" : "false") + "}";
    return out;
}

std::string Pick(const json::Value& aParams, std::string& aError)
{
    const auto started = std::chrono::steady_clock::now();
    float from[3], dir[3];
    if (!ReadVec(aParams.Get("from"), from) || !ReadVec(aParams.Get("dir"), dir))
    {
        pins::Camera cam;
        if (!ReadCamera(cam, aError) || !GameCameraForward(dir, aError))
            return {};
        from[0] = cam.px;
        from[1] = cam.py;
        from[2] = cam.pz;
    }
    const float len = std::sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]);
    if (len < 1e-6f)
    {
        aError = "dir must not be zero";
        return {};
    }
    for (float& c : dir)
        c /= len;
    const float max = static_cast<float>(NumberOr(aParams, "max", 50));
    const int limit = static_cast<int>(NumberOr(aParams, "limit", 20));
    const bool all = BoolOr(aParams, "all", false);
    std::unordered_set<std::string> kinds, exclude;
    if (const auto* k = aParams.Get("kinds"); k && k->kind == Value::Kind::Array)
        for (const auto& item : k->items)
            kinds.insert(item.text);
    if (const auto* k = aParams.Get("exclude"); k && k->kind == Value::Kind::Array)
        for (const auto& item : k->items)
            exclude.insert(item.text);
    std::unordered_map<uint64_t, bool> wantedCache; // N2c: a class's name is made once per pick, not per node
    auto wanted = [&](uint64_t aType) {
        if (kinds.empty() && exclude.empty())
            return true;
        const auto c = wantedCache.find(aType);
        if (c != wantedCache.end())
            return c->second;
        const std::string name = ClassName(aType);
        const bool ok = (kinds.empty() || kinds.count(name)) && !exclude.count(name);
        wantedCache.emplace(aType, ok);
        return ok;
    };

    bool hit = false;
    float point[3] = {};
    std::string hitGroup;
    RayTrace trace;
    if (BoolOr(aParams, "physics", true))
    {
        // #60: the groups to cast over, nearest hit across them. N2a: entities too by default:
        // "Dynamic" (props, EDGEbuilder's bakes), "Vehicle" (cars) and "AI" and "Ragdoll" (people);
        // the first run (0.93.1) cast over Static and Dynamic only and passed through cars and people.
        std::vector<std::string> groups;
        if (!ReadGroups(aParams.Get("groups"), groups, aError))
            return {};
        if (groups.empty())
            groups = {"Static", "Dynamic", "Vehicle", "AI", "Ragdoll"};
        const float to[3] = {from[0] + dir[0] * max, from[1] + dir[1] * max, from[2] + dir[2] * max};
        RaycastGroupsTrace(from, to, groups, trace, hitGroup);
        hit = trace.hit;
        std::memcpy(point, trace.point, sizeof(point));
    }

    // N2a: what the line hit, by its physics proxy: a node instance, or an entity (two tries, as
    // RED Hot Tools: index 0 and 1). Read before the lock; mapped to a node under it.
    Handle<ISerializable> hitObjects[2];
    std::string objectClass;
    uint64_t hitEntity = 0;
    if (hit && g_hitObject && trace.proxyId)
    {
        for (uint32_t i = 0; i < 2; ++i)
        {
            g_hitObject(hitObjects[i], trace.proxyId, i);
            if (!hitObjects[i])
                continue;
            if (auto* type = hitObjects[i]->GetType(); type && objectClass.empty())
                objectClass = ClassName(type->GetName().hash);
            if (!hitEntity)
                hitEntity = EntityIdOf(*reinterpret_cast<Handle<IScriptable>*>(&hitObjects[i]));
        }
    }

    struct Hit
    {
        const void* setup;
        float t;
        float volume;
        bool holds;
        bool real; // the box comes from the node's mesh
    };
    // "fit" (the default with a collision hit): the boxes that hold the hit point first, the
    // smallest first, then the rest by distance. The ray often starts inside large boxes (a road,
    // a terrain piece) that hold the hit too: by distance alone they came first (0.66.4's test).
    const bool fit = StringOr(aParams, "order") != "nearest";
    const bool helpers = BoolOr(aParams, "helpers", false);
    std::vector<Hit> hits;
    size_t looked = 0;
    // Shared: the streaming threads record sectors under the exclusive lock, and right after a load
    // a pick waited on them (and they on it) for up to 2 s (N2a's and N2b's runs). Only the game
    // thread writes the box fields, so reading under the shared lock is enough.
    const auto waitStarted = std::chrono::steady_clock::now();
    AcquireSRWLockShared(&g_lock);
    const double waitMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - waitStarted).count();
    for (auto& [setup, d] : g_setups)
    {
        const float dx = d.pos[0] - from[0], dy = d.pos[1] - from[1], dz = d.pos[2] - from[2];
        if (dx * dx + dy * dy + dz * dz > (max + 300) * (max + 300))
            continue;
        if (!wanted(d.nodeType))
            continue;
        if (!helpers && kinds.empty() && IsHelper(d.nodeType))
            continue;
        if (!all)
        {
            auto instance = InstanceOf(setup);
            const int state = instance ? StateOf(instance.instance) : -1;
            if (state < 0 || !(state & 1))
                continue;
        }
        if (!d.boxDone)
        {
            // A box not worked out yet costs about 40 us (N2c's follow-up): only for a node whose
            // centre is within 60 m of the line itself. Farther ones reach the line only if very
            // large, and WorkOutBoxesAhead works those out (to 400 m, nearest first).
            const float along = std::clamp(dx * dir[0] + dy * dir[1] + dz * dir[2], 0.0f, max);
            const float px = dx - dir[0] * along, py = dy - dir[1] * along, pz = dz - dir[2] * along;
            if (px * px + py * py + pz * pz > 60.0f * 60.0f)
                continue;
            WorkOutBox(setup, d);
        }
        ++looked;
        const float t = RayBox(from, dir, d.min, d.max);
        if (t < 0 || t > max)
            continue;
        const bool holds = hit && point[0] >= d.min[0] - 0.05f && point[0] <= d.max[0] + 0.05f &&
                           point[1] >= d.min[1] - 0.05f && point[1] <= d.max[1] + 0.05f && point[2] >= d.min[2] - 0.05f &&
                           point[2] <= d.max[2] + 0.05f;
        const float volume = (d.max[0] - d.min[0]) * (d.max[1] - d.min[1]) * (d.max[2] - d.min[2]);
        hits.push_back({setup, t, volume, holds, d.boxFromMesh});
    }
    std::sort(hits.begin(), hits.end(), [fit](const Hit& a, const Hit& b) {
        if (fit && a.holds != b.holds)
            return a.holds;
        if (fit && a.holds && a.real != b.real)
            return a.real; // a mesh's own box before a box made up for a node without one
        if (fit && a.holds)
            return a.volume < b.volume;
        return a.t < b.t;
    });
    // N2a: the node the line hit, when the registry knows it: its own instance, or the entity
    // node whose global id is the hit entity's id (a static entity's id is its node's).
    const void* hitSetup = nullptr;
    for (const auto& object : hitObjects)
    {
        if (!object || hitSetup)
            continue;
        if (const auto s = g_instanceSetup.find(object.instance); s != g_instanceSetup.end())
            hitSetup = s->second;
    }
    if (!hitSetup && hitEntity)
    {
        for (const auto& [setup, d] : g_setups)
        {
            if (d.nodeId == hitEntity)
            {
                hitSetup = setup;
                break;
            }
        }
    }
    // A sector's cooked collision (worldCookedCollisionNode) holds the collision of many objects,
    // a street lamp's among them (N2a's first run, 2026-12-13): it is a helper, not what was aimed
    // at, so it is named as collision and not put first; the fit order finds the object's mesh.
    bool hitCollision = false;
    if (hitSetup && IsHelper(g_setups.at(hitSetup).nodeType) && !helpers)
    {
        hitCollision = true;
        hitSetup = nullptr;
    }
    if (hitSetup && !wanted(g_setups.at(hitSetup).nodeType))
        hitSetup = nullptr;
    if (hitSetup)
    {
        const auto at = std::find_if(hits.begin(), hits.end(), [&](const Hit& h) { return h.setup == hitSetup; });
        Hit first = at != hits.end() ? *at : Hit{hitSetup, 0, 0, true, false};
        if (at != hits.end())
            hits.erase(at);
        hits.insert(hits.begin(), first);
    }
    std::string list = "[";
    for (int i = 0; i < static_cast<int>(hits.size()) && i < limit; ++i)
    {
        auto& d = g_setups.at(hits[i].setup);
        std::string extra = ",\"distance\":" + Num(hits[i].t) + ",\"volume\":" + Num(hits[i].volume);
        if (hits[i].setup == hitSetup)
            extra += ",\"fromHit\":true";
        if (hit)
        {
            extra += std::string(",\"holdsHit\":") + (hits[i].holds ? "true" : "false");
        }
        list += (i ? "," : "") + NodeJson(hits[i].setup, d, extra.c_str());
    }
    list += "]";
    const std::string hitNode = hitSetup ? IdOf(g_setups.at(hitSetup).sector, g_setups.at(hitSetup).instance) : std::string();
    std::string collisionNode;
    if (hitCollision)
        for (const auto& object : hitObjects)
            if (const auto s = object ? g_instanceSetup.find(object.instance) : g_instanceSetup.end(); s != g_instanceSetup.end())
                collisionNode = IdOf(g_setups.at(s->second).sector, g_setups.at(s->second).instance);
    ReleaseSRWLockShared(&g_lock);
    std::string object = "null";
    if (hitObjects[0] || hitObjects[1])
    {
        object = std::string("{\"kind\":") +
                 (hitEntity ? "\"entity\"" : hitSetup ? "\"node\"" : hitCollision ? "\"collision\"" : "\"other\"") +
                 ",\"class\":" + JsonString(objectClass) +
                 ",\"node\":" + (hitNode.empty() ? (collisionNode.empty() ? std::string("null") : JsonString(collisionNode)) : JsonString(hitNode)) +
                 ",\"entity\":" + (hitEntity ? JsonString(std::to_string(hitEntity)) : std::string("null")) + "}";
    }
    const float hitDistance =
        hit ? std::sqrt((point[0] - from[0]) * (point[0] - from[0]) + (point[1] - from[1]) * (point[1] - from[1]) +
                        (point[2] - from[2]) * (point[2] - from[2]))
            : 0;
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return "{\"hits\":" + list + ",\"found\":" + std::to_string(hits.size()) + ",\"physicsHit\":" +
           (hit ? "{\"point\":" + Vec(point, 3) + ",\"distance\":" + Num(hitDistance) + ",\"group\":" + JsonString(hitGroup) +
                      ",\"object\":" + object + "}"
                : std::string("null")) +
           ",\"from\":" + Vec(from, 3) + ",\"dir\":" + Vec(dir, 3) + ",\"looked\":" + std::to_string(looked) +
           ",\"ms\":" + Num(ms) + ",\"waitMs\":" + Num(waitMs) + "}";
}

// N2c: the nearest point of a box to a point, as a distance.
float BoxDistance(const float aAt[3], const float aMin[3], const float aMax[3])
{
    float d2 = 0;
    for (int i = 0; i < 3; ++i)
    {
        const float c = aAt[i] < aMin[i] ? aMin[i] - aAt[i] : aAt[i] > aMax[i] ? aAt[i] - aMax[i] : 0;
        d2 += c * c;
    }
    return std::sqrt(d2);
}

std::unordered_set<std::string> NameSet(const json::Value& aParams, const char* aKey)
{
    std::unordered_set<std::string> out;
    if (const auto* k = aParams.Get(aKey); k && k->kind == Value::Kind::Array)
        for (const auto& item : k->items)
            out.insert(item.text);
    return out;
}

// N2c: the nodes around a point, nearest first (by their box).
std::string Near(const json::Value& aParams, std::string& aError)
{
    const auto started = std::chrono::steady_clock::now();
    float at[3];
    if (!ReadVec(aParams.Get("at"), at))
    {
        pins::Camera cam;
        if (!ReadCamera(cam, aError))
            return {};
        at[0] = cam.px;
        at[1] = cam.py;
        at[2] = cam.pz;
    }
    const float radius = static_cast<float>(std::clamp(NumberOr(aParams, "radius", 30), 0.0, 1000.0));
    const int limit = static_cast<int>(std::clamp(NumberOr(aParams, "limit", 50), 1.0, 1000.0));
    const bool all = BoolOr(aParams, "all", false);
    const bool helpers = BoolOr(aParams, "helpers", false);
    const auto kinds = NameSet(aParams, "kinds");
    const auto exclude = NameSet(aParams, "exclude");
    std::unordered_map<uint64_t, bool> wantedCache;
    auto wanted = [&](uint64_t aType) {
        const auto c = wantedCache.find(aType);
        if (c != wantedCache.end())
            return c->second;
        bool ok = true;
        if (!kinds.empty() || !exclude.empty())
        {
            const std::string name = ClassName(aType);
            ok = (kinds.empty() || kinds.count(name)) && !exclude.count(name);
        }
        if (ok && !helpers && kinds.empty() && IsHelper(aType))
            ok = false;
        wantedCache.emplace(aType, ok);
        return ok;
    };
    struct Found
    {
        const void* setup;
        float distance;
    };
    std::vector<Found> found;
    size_t looked = 0;
    const float reach = radius + 50;
    const auto waitStarted = std::chrono::steady_clock::now();
    AcquireSRWLockShared(&g_lock);
    const double waitMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - waitStarted).count();
    for (auto& [setup, d] : g_setups)
    {
        const float dx = d.pos[0] - at[0], dy = d.pos[1] - at[1], dz = d.pos[2] - at[2];
        if (dx * dx + dy * dy + dz * dz > reach * reach)
            continue;
        if (!wanted(d.nodeType))
            continue;
        if (!all)
        {
            auto instance = InstanceOf(setup);
            const int state = instance ? StateOf(instance.instance) : -1;
            if (state < 0 || !(state & 1))
                continue;
        }
        ++looked;
        if (!d.boxDone)
            WorkOutBox(setup, d);
        const float distance = BoxDistance(at, d.min, d.max);
        if (distance <= radius)
            found.push_back({setup, distance});
    }
    std::sort(found.begin(), found.end(), [](const Found& a, const Found& b) { return a.distance < b.distance; });
    std::string list = "[";
    for (int i = 0; i < static_cast<int>(found.size()) && i < limit; ++i)
    {
        const std::string extra = ",\"distance\":" + Num(found[i].distance);
        list += (i ? "," : "") + NodeJson(found[i].setup, g_setups.at(found[i].setup), extra.c_str());
    }
    list += "]";
    ReleaseSRWLockShared(&g_lock);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return "{\"nodes\":" + list + ",\"found\":" + std::to_string(found.size()) + ",\"at\":" + Vec(at, 3) +
           ",\"looked\":" + std::to_string(looked) + ",\"ms\":" + Num(ms) + ",\"waitMs\":" + Num(waitMs) + "}";
}

const void* SetupFor(const std::string& aId);

// N2c: a node by a registry id, a node reference or a global id hash.
std::string Lookup(const json::Value& aParams, std::string& aError)
{
    std::string text = StringOr(aParams, "text");
    while (!text.empty() && std::isspace(static_cast<unsigned char>(text.back())))
        text.pop_back();
    while (!text.empty() && std::isspace(static_cast<unsigned char>(text.front())))
        text.erase(0, 1);
    if (text.empty())
    {
        aError = "nodes.lookup needs text: a node id (\"0x<sector>:<entry>\"), a node reference (\"#name\", \"$/...\") or a hash";
        return {};
    }
    std::string list = "[";
    uint64_t hash = 0;
    // A node reference is resolved by the game first (aliases are not the hash of their text);
    // NodeRef's own hash is the fallback when the game does not know it.
    std::string by = "hash";
    uint64_t resolved = 0;
    if (text[0] == '#' || text[0] == '$')
    {
        std::string why;
        resolved = ResolveNodeRefHash(text, why);
        if (resolved)
            by = "game";
    }
    AcquireSRWLockShared(&g_lock);
    if (text.rfind("0x", 0) == 0 && text.find(':') != std::string::npos)
    {
        if (const void* setup = SetupFor(text))
            list += NodeJson(setup, g_setups.at(setup), nullptr);
    }
    else
    {
        const bool digits = text.find_first_not_of("0123456789") == std::string::npos && text.size() <= 20;
        const bool hex = text.rfind("0x", 0) == 0 && text.size() > 2 && text.size() <= 18 &&
                         text.find_first_not_of("0123456789abcdefABCDEF", 2) == std::string::npos;
        hash = resolved ? resolved
               : digits ? std::strtoull(text.c_str(), nullptr, 10)
               : hex    ? std::strtoull(text.c_str() + 2, nullptr, 16)
                        : NodeRef(text.c_str()).hash;
        bool first = true;
        for (auto& [setup, d] : g_setups)
        {
            if (!hash || d.nodeId != hash)
                continue;
            list += (first ? "" : ",") + NodeJson(setup, d, nullptr);
            first = false;
        }
    }
    ReleaseSRWLockShared(&g_lock);
    return "{\"hash\":" + (hash ? JsonString(std::to_string(hash)) : std::string("null")) + ",\"by\":" + JsonString(by) +
           ",\"nodes\":" + list + "]}";
}

// N2a: the node classes the registry has recorded, with how many and how many are streamed in.
std::string Kinds()
{
    struct Count
    {
        size_t all = 0, streamed = 0;
    };
    std::unordered_map<uint64_t, Count> counts;
    AcquireSRWLockShared(&g_lock);
    for (const auto& [setup, d] : g_setups)
    {
        auto& c = counts[d.nodeType];
        c.all += 1;
        if (InstanceOf(setup))
            c.streamed += 1;
    }
    ReleaseSRWLockShared(&g_lock);
    std::vector<std::pair<uint64_t, Count>> list(counts.begin(), counts.end());
    std::sort(list.begin(), list.end(), [](const auto& a, const auto& b) { return a.second.all > b.second.all; });
    std::string out = "{\"kinds\":[";
    for (size_t i = 0; i < list.size(); ++i)
        out += (i ? "," : "") + std::string("{\"kind\":") + JsonString(ClassName(list[i].first)) +
               ",\"count\":" + std::to_string(list[i].second.all) + ",\"streamed\":" + std::to_string(list[i].second.streamed) + "}";
    return out + "]}";
}

const void* SetupFor(const std::string& aId)
{
    const auto it = g_byId.find(aId);
    return it == g_byId.end() ? nullptr : it->second;
}

// The render proxy's own visibility, as the game's RenderProxy_SetVisibility does it.
void ProxyVisible(void* aProxy, bool aVisible)
{
    auto* flags = static_cast<uint8_t*>(aProxy) + 0x23;
    const uint8_t was = *flags;
    const uint8_t now = aVisible ? static_cast<uint8_t>(was | 2) : static_cast<uint8_t>(was & ~2);
    *flags = now;
    if (((was & 6) == 6) != ((now & 6) == 6))
        g_proxyUpdate(aProxy);
}

bool ApplyVisible(void* aInstance, bool aVisible)
{
    if (!g_nodeVisibility || !aInstance)
        return false;
    g_nodeVisibility(aInstance, aVisible);
    if (g_proxyUpdate)
        if (void* proxy = ProxyOf(aInstance))
            ProxyVisible(proxy, aVisible);
    return true;
}

// "entity:<hash>" -> the hash; 0 for another id.
uint64_t EntityIdIn(const std::string& aId)
{
    if (aId.rfind("entity:", 0) != 0)
        return 0;
    try
    {
        return std::stoull(aId.substr(7), nullptr, 0);
    }
    catch (...)
    {
        return 0;
    }
}

std::string OutlineEntity(uint64_t aEntity, const json::Value& aParams)
{
    const bool on = BoolOr(aParams, "on", true);
    std::string why;
    const bool ok = EntityOutline(aEntity, on, static_cast<uint8_t>(NumberOr(aParams, "outline", 1)),
                                  static_cast<uint8_t>(NumberOr(aParams, "fill", 0)), BoolOr(aParams, "seeThrough", false),
                                  static_cast<float>(NumberOr(aParams, "opacity", 1)), why);
    return ok ? std::string("{\"done\":true,\"entity\":") + JsonString(std::to_string(aEntity)) + "}"
              : "{\"done\":false,\"why\":" + JsonString("the entity: " + why) + "}";
}

std::string Highlight(const json::Value& aParams, std::string& aError)
{
    const std::string id = StringOr(aParams, "id");
    if (const uint64_t entity = EntityIdIn(id))
        return OutlineEntity(entity, aParams);
    if (!g_proxyHighlight)
    {
        aError = "this game version's address list lacks the render proxy's highlight";
        return {};
    }
    const bool on = BoolOr(aParams, "on", true);
    HighlightParams params{};
    if (on)
    {
        params.seeThroughWalls = BoolOr(aParams, "seeThrough", false);
        params.fillIndex = static_cast<uint8_t>(std::max(1.0, NumberOr(aParams, "fill", 1)));
        params.outlineIndex = static_cast<uint8_t>(NumberOr(aParams, "outline", 1));
        params.opacity = static_cast<float>(NumberOr(aParams, "opacity", 1));
        params.forced = true;
    }
    AcquireSRWLockShared(&g_lock);
    const void* setup = SetupFor(id);
    auto instance = setup ? InstanceOf(setup) : Handle<ISerializable>{};
    ReleaseSRWLockShared(&g_lock);
    if (!instance)
        return "{\"done\":false,\"why\":" + JsonString(setup ? "not streamed in" : "no such node now") + "}";
    void* proxy = ProxyOf(instance.instance);
    if (!proxy)
        if (const uint64_t entity = EntityOf(instance.instance))
            return OutlineEntity(entity, aParams); // an entity node: its entity's own outline
    if (!proxy)
        return "{\"done\":false,\"why\":\"no render proxy REDnode knows for this kind on game 2.5 (meshes, decals and bent meshes only)\"}";
    g_proxyHighlight(proxy, &params);
    if (g_proxyScanning)
        g_proxyScanning(proxy, on ? 4 /* Complete */ : 0 /* Off */);
    return "{\"done\":true}";
}

std::string Visible(const json::Value& aParams, std::string& aError)
{
    const std::string id = StringOr(aParams, "id");
    if (id.empty())
    {
        aError = "nodes.visible needs an id, such as \"0x1234:56\"";
        return {};
    }
    const bool visible = BoolOr(aParams, "visible", false);
    if (const uint64_t entity = EntityIdIn(id))
    {
        int count = 0;
        std::string why;
        if (!EntityShow(entity, visible, count, why))
            return "{\"done\":false,\"id\":" + JsonString(id) + ",\"why\":" + JsonString("the entity: " + why) + "}";
        return "{\"done\":" + std::string(count ? "true" : "false") + ",\"id\":" + JsonString(id) +
               ",\"components\":" + std::to_string(count) + (count ? "" : ",\"why\":\"the entity has no visual components\"") + "}";
    }
    AcquireSRWLockExclusive(&g_lock);
    if (visible)
        g_hidden.erase(id);
    else
        g_hidden.insert(id);
    g_hiddenCount = g_hidden.size();
    const void* setup = SetupFor(id);
    auto instance = setup ? InstanceOf(setup) : Handle<ISerializable>{};
    ReleaseSRWLockExclusive(&g_lock);
    if (!instance)
        return "{\"done\":false,\"id\":" + JsonString(id) + ",\"why\":" +
               JsonString(visible ? "not streamed in (off the hidden list)" : "not streamed in (hidden when it streams in)") + "}";
    const int state = StateOf(instance.instance);
    const bool ok = ApplyVisible(instance.instance, visible);
    std::string entity;
    AcquireSRWLockShared(&g_lock);
    const auto d = g_setups.find(setup);
    const uint64_t nodeId = d != g_setups.end() && IsEntityNodeType(d->second.nodeType) ? d->second.nodeId : 0;
    ReleaseSRWLockShared(&g_lock);
    if (nodeId)
        entity = std::string(",\"entityInWorld\":") + (EntityInWorld(nodeId) ? "true" : "false");
    return "{\"done\":" + std::string(ok ? "true" : "false") + ",\"id\":" + JsonString(id) +
           ",\"was\":" + (state < 0 ? std::string("null") : (state & 2) ? "true" : "false") + entity + "}";
}
} // namespace

bool IsWorldNodesMethod(const std::string& aMethod)
{
    return aMethod.rfind("nodes.", 0) == 0 || aMethod.rfind("stream.", 0) == 0;
}

// ---- N2d: the point the world streams around ----

constexpr uint32_t CollectNodeParallelHash = 288107567; // StreamingSystem_CollectNodeParallel
using Collect_t = void (*)(void*, void*, float*, void*, uint32_t);
Collect_t g_collect = nullptr;
void* g_collectPlace = nullptr;
bool g_collectHooked = false;
std::atomic<bool> g_streamActive{false};
std::atomic<float> g_streamAt[3] = {};

// Both places (0.96.2, the spike after N2d's first run, where V's ground unloaded): the collect
// function adds one job per 16,384 nodes; each job (the worker) tests its nodes' distance to the
// job's position and writes one bit per node into a shared bit array, a byte per 8 nodes (a plain
// store, so a second collect would overwrite, racing), the last nodes of a list bit by bit with bts.
// Each job owns its range of bytes. So the worker is hooked: it runs for V's position as the game
// asked, its bytes are kept, it runs again for the other point, and the kept bytes are ORed back:
// every node near either point streams in. Job data (static reading, 2.5 +0x56b604 and 2.51
// +0xfb5740 read the same): +0x00 the node arrays, +0x08 the first node, +0x0C how many, +0x10 x,
// +0x14 y, +0x18 z, +0x20 the output (its first field the bit array), +0x28 the reach.
// The worker has no hash: found by its first 43 bytes, unique in 2.51 (not in 2.5).
constexpr const char* StreamWorkerPattern =
    "48 89 5C 24 10 48 89 6C 24 18 48 89 74 24 20 57 48 83 EC 50 44 8B 41 08 45 33 D2 48 8B 11 4C 8B C9 0F 29 7C 24 30 "
    "F3 0F 10 79 28";
using Worker_t = void (*)(uint8_t*);
Worker_t g_worker = nullptr;
void* g_workerPlace = nullptr;
bool g_workerHooked = false;
std::atomic<uint64_t> g_workerRuns{0};

void WorkerDetour(uint8_t* aJob)
{
    g_worker(aJob); // V's own place, as the game asked
    if (!aJob || !g_streamActive.load(std::memory_order_acquire))
        return;
    uint32_t first = 0, count = 0;
    std::memcpy(&first, aJob + 0x08, 4);
    std::memcpy(&count, aJob + 0x0C, 4);
    uint8_t** output = *reinterpret_cast<uint8_t***>(aJob + 0x20);
    if (!output || !*output || count == 0 || count > 0x4000 || (first & 7))
        return;
    uint8_t* bits = *output + (first >> 3);
    const size_t bytes = ((static_cast<size_t>(first) + count + 7) >> 3) - (first >> 3);
    uint8_t kept[0x4000 / 8 + 2];
    std::memcpy(kept, bits, bytes);
    float own[3];
    std::memcpy(own, aJob + 0x10, sizeof(own));
    const float other[3] = {g_streamAt[0].load(std::memory_order_relaxed), g_streamAt[1].load(std::memory_order_relaxed),
                            g_streamAt[2].load(std::memory_order_relaxed)};
    std::memcpy(aJob + 0x10, other, sizeof(other));
    g_worker(aJob); // the other point
    std::memcpy(aJob + 0x10, own, sizeof(own));
    for (size_t i = 0; i < bytes; ++i)
        bits[i] |= kept[i];
    g_workerRuns.fetch_add(1, std::memory_order_relaxed);
}

const uint8_t* FindStreamWorker()
{
    const auto* image = reinterpret_cast<const uint8_t*>(GetModuleHandleW(nullptr));
    const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(image + reinterpret_cast<const IMAGE_DOS_HEADER*>(image)->e_lfanew);
    const IMAGE_SECTION_HEADER* section = IMAGE_FIRST_SECTION(nt);
    const uint8_t* found = nullptr;
    int total = 0;
    for (WORD i = 0; i < nt->FileHeader.NumberOfSections; i++, section++)
    {
        if (!(section->Characteristics & IMAGE_SCN_MEM_EXECUTE))
            continue;
        int count = 0;
        const uint8_t* at = bones::FindPattern(image + section->VirtualAddress,
                                               image + section->VirtualAddress + section->Misc.VirtualSize, StreamWorkerPattern, &count);
        total += count;
        if (at && !found)
            found = at;
    }
    return total == 1 ? found : nullptr;
}

void CollectDetour(void* a1, void* a2, float* aPosition, void* a4, uint32_t a5)
{
    // Runs on the streaming threads: only atomics here. Used only when the worker was not found
    // ("only" mode): the world then streams around the point alone, and V's ground unloads.
    if (aPosition && g_streamActive.load(std::memory_order_acquire))
    {
        aPosition[0] = g_streamAt[0].load(std::memory_order_relaxed);
        aPosition[1] = g_streamAt[1].load(std::memory_order_relaxed);
        aPosition[2] = g_streamAt[2].load(std::memory_order_relaxed);
    }
    g_collect(a1, a2, aPosition, a4, a5);
}

std::string StreamState()
{
    char buf[240];
    std::snprintf(buf, sizeof(buf),
                  "{\"active\":%s,\"at\":[%.3f,%.3f,%.3f],\"hooked\":%s,\"mode\":\"%s\",\"jobs\":%llu}",
                  g_streamActive.load() ? "true" : "false", g_streamAt[0].load(), g_streamAt[1].load(), g_streamAt[2].load(),
                  g_workerHooked || g_collectHooked ? "true" : "false", g_workerHooked ? "both" : "only",
                  static_cast<unsigned long long>(g_workerRuns.load()));
    return buf;
}

std::string Stream(const std::string& aMethod, const json::Value& aParams, std::string& aError)
{
    if (aMethod == "stream.state")
        return StreamState();
    if (aMethod == "stream.clear")
    {
        if (g_streamActive.exchange(false))
            Log("World nodes: the world streams around V again");
        return StreamState();
    }
    if (aMethod != "stream.set")
    {
        aError = "Unknown method: " + aMethod;
        return {};
    }
    float at[3];
    if (!ReadVec(aParams.Get("at"), at) || !std::isfinite(at[0]) || !std::isfinite(at[1]) || !std::isfinite(at[2]))
    {
        aError = "stream.set needs at: [x, y, z]";
        return {};
    }
    if (!g_workerHooked && !g_collectHooked)
    {
        // Both places: the worker, when its pattern is found.
        const auto* sdk = GetSdk();
        if (const uint8_t* worker = sdk && sdk->hooking ? FindStreamWorker() : nullptr)
        {
            g_workerPlace = const_cast<uint8_t*>(worker);
            g_workerHooked = sdk->hooking->Attach(GetHandle(), g_workerPlace, reinterpret_cast<void*>(&WorkerDetour),
                                                  reinterpret_cast<void**>(&g_worker));
            Log("World nodes: streaming worker hook at +0x%llx %s (both V's place and the point stream in)",
                static_cast<unsigned long long>(Rva(g_workerPlace)), g_workerHooked ? "attached" : "NOT attached");
        }
    }
    if (!g_workerHooked && !g_collectHooked)
    {
        const auto* sdk = GetSdk();
        const uintptr_t place = Resolve(CollectNodeParallelHash);
        if (!sdk || !sdk->hooking || !place)
        {
            aError = "the streaming system's collect function is not in this game's address list";
            return {};
        }
        g_collectPlace = reinterpret_cast<void*>(place);
        g_collectHooked = sdk->hooking->Attach(GetHandle(), g_collectPlace, reinterpret_cast<void*>(&CollectDetour),
                                               reinterpret_cast<void**>(&g_collect));
        Log("World nodes: streaming hook at +0x%llx %s (the worker's pattern was not found: the point alone streams in, "
            "and V's ground unloads)",
            static_cast<unsigned long long>(Rva(g_collectPlace)), g_collectHooked ? "attached" : "NOT attached");
        if (!g_collectHooked)
        {
            aError = "the streaming hook could not be attached";
            return {};
        }
    }
    for (int i = 0; i < 3; ++i)
        g_streamAt[i].store(at[i], std::memory_order_relaxed);
    if (!g_streamActive.exchange(true, std::memory_order_release))
        Log("World nodes: the world streams around %.1f, %.1f, %.1f", at[0], at[1], at[2]);
    return StreamState();
}

std::string WorldNodes(const std::string& aMethod, const json::Value& aParams, std::string& aError)
{
    if (aMethod == "nodes.start")
    {
        const auto* v = aParams.Get("instances");
        return Start(!(v && v->kind == Value::Kind::Bool && !v->boolean), aError);
    }
    if (aMethod == "nodes.state")
        return State();
    if (aMethod.rfind("stream.", 0) == 0)
        return Stream(aMethod, aParams, aError);
    if (!g_attached[0])
    {
        aError = "the world node registry is not started: call nodes.start, then load a save";
        return {};
    }
    if (aMethod == "nodes.pick")
        return Pick(aParams, aError);
    if (aMethod == "nodes.get")
    {
        AcquireSRWLockExclusive(&g_lock);
        const void* setup = SetupFor(StringOr(aParams, "id"));
        std::string out = setup ? NodeJson(setup, g_setups[setup], nullptr) : "null";
        ReleaseSRWLockExclusive(&g_lock);
        return out;
    }
    if (aMethod == "nodes.kinds")
        return Kinds();
    if (aMethod == "nodes.near")
        return Near(aParams, aError);
    if (aMethod == "nodes.lookup")
        return Lookup(aParams, aError);
    if (aMethod == "nodes.highlight")
        return Highlight(aParams, aError);
    if (aMethod == "nodes.visible")
        return Visible(aParams, aError);
    aError = "Unknown method: " + aMethod;
    return {};
}

// N2c follow-up: node boxes worked out ahead of the picks, a little each frame, nearest the camera
// first. N2c's test: the first pick after a load spent 2.4 s working out 17,322 boxes (the lock
// waited 0 ms); later picks took 25 ms. A list of setups without a box, live and attached, within
// 400 m of the camera (150 m in 0.95.1), is made every 30 frames; each frame works through it for up to 1 ms.

void WorkOutBoxesAhead()
{
    if (++g_boxFrame % 30 == 0 || g_boxNext >= g_boxWork.size())
    {
        if (g_boxFrame % 30 != 0)
            return; // the list is done: wait for the next one
        pins::Camera cam;
        std::string why;
        if (!ReadCamera(cam, why))
            return;
        const float at[3] = {cam.px, cam.py, cam.pz};
        std::vector<std::pair<float, const void*>> nearby;
        AcquireSRWLockShared(&g_lock);
        for (auto& [setup, d] : g_setups)
        {
            if (d.boxDone)
                continue;
            const float dx = d.pos[0] - at[0], dy = d.pos[1] - at[1], dz = d.pos[2] - at[2];
            const float d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > 400.0f * 400.0f)
                continue;
            nearby.emplace_back(d2, setup);
        }
        ReleaseSRWLockShared(&g_lock);
        std::sort(nearby.begin(), nearby.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
        g_boxWork.clear();
        for (const auto& n : nearby)
            g_boxWork.push_back(n.second);
        g_boxNext = 0;
    }
    if (g_boxNext >= g_boxWork.size())
        return;
    const auto started = std::chrono::steady_clock::now();
    const size_t before = g_boxesAhead;
    AcquireSRWLockShared(&g_lock);
    while (g_boxNext < g_boxWork.size())
    {
        const void* setup = g_boxWork[g_boxNext++];
        const auto it = g_setups.find(setup);
        if (it == g_setups.end() || it->second.boxDone)
            continue;
        // Only once its instance is attached, so its mesh is there: otherwise a later pick does it.
        auto instance = InstanceOf(setup);
        if (!instance || !(StateOf(instance.instance) & 1))
            continue;
        const auto one = std::chrono::steady_clock::now();
        WorkOutBox(setup, it->second);
        const double us = std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - one).count();
        g_boxWorstUs = std::max(g_boxWorstUs, us);
        ++g_boxesAhead;
        if (std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count() >= 1.0)
            break;
    }
    ReleaseSRWLockShared(&g_lock);
    g_boxAheadMs += std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    static auto lastLog = std::chrono::steady_clock::now();
    if (g_boxNext >= g_boxWork.size() && g_boxesAhead != before &&
        std::chrono::steady_clock::now() - lastLog > std::chrono::seconds(5))
    {
        lastLog = std::chrono::steady_clock::now();
        Log("World nodes: boxes worked out ahead: %llu so far, %.1f ms in all (%.1f us each, worst %.0f us)",
            static_cast<unsigned long long>(g_boxesAhead), g_boxAheadMs, g_boxesAhead ? g_boxAheadMs * 1000.0 / g_boxesAhead : 0.0,
            g_boxWorstUs);
    }
}

void UpdateWorldNodes()
{
    if (!g_attached[0])
        return;
    WorkOutBoxesAhead();
    if (g_hiddenCount.load(std::memory_order_relaxed) == 0)
        return;
    std::vector<Handle<ISerializable>> again;
    if (!g_attached[3])
    {
        // No attach hook (game 2.51): a hidden node streamed in again shows as attached and visible
        // (state bits 5 and 9); hide it again. The hidden list is the player's own, so it is short.
        // N2e (#52): an entity node is hidden again only once its entity is in the world (up to
        // 15 s): hidden before its entity spawned, as after a save load, it never spawned, and
        // showing the node again brought back only its proxy (EDGEbuilder's D1a).
        struct Due
        {
            Handle<ISerializable> h;
            std::string id;
            uint64_t entity;
        };
        std::vector<Due> due;
        AcquireSRWLockShared(&g_lock);
        for (const auto& id : g_hidden)
        {
            const void* setup = SetupFor(id);
            if (!setup)
                continue;
            if (auto h = InstanceOf(setup); h && StateOf(h.instance) == 3)
            {
                const auto d = g_setups.find(setup);
                const uint64_t entity = d != g_setups.end() && IsEntityNodeType(d->second.nodeType) ? d->second.nodeId : 0;
                due.push_back({h, id, entity});
            }
        }
        ReleaseSRWLockShared(&g_lock);
        static std::unordered_map<std::string, std::chrono::steady_clock::time_point> waiting;
        const auto now = std::chrono::steady_clock::now();
        for (auto& x : due)
        {
            if (x.entity && !EntityInWorld(x.entity))
            {
                const auto [it, added] = waiting.emplace(x.id, now);
                if (added)
                    Log("World nodes: %s streamed in hidden; waiting for its entity before hiding it again", x.id.c_str());
                if (now - it->second < std::chrono::seconds(15))
                    continue;
                Log("World nodes: %s: its entity did not come in 15 s; hidden anyway", x.id.c_str());
            }
            else if (x.entity && waiting.erase(x.id))
                Log("World nodes: %s: its entity is in the world; hidden again", x.id.c_str());
            waiting.erase(x.id);
            ApplyVisible(x.h.instance, false);
        }
        return;
    }
    AcquireSRWLockExclusive(&g_lock);
    while (!g_attachedQueue.empty())
    {
        const void* instance = g_attachedQueue.front();
        g_attachedQueue.pop_front();
        const auto s = g_instanceSetup.find(instance);
        if (s == g_instanceSetup.end())
            continue;
        const auto d = g_setups.find(s->second);
        if (d == g_setups.end() || !g_hidden.count(IdOf(d->second.sector, d->second.instance)))
            continue;
        if (auto h = InstanceOf(s->second))
            again.push_back(h);
    }
    ReleaseSRWLockExclusive(&g_lock);
    for (auto& h : again)
        ApplyVisible(h.instance, false);
}

void StopWorldNodes()
{
    const auto* sdk = GetSdk();
    g_streamActive = false;
    if (g_collectHooked && sdk && sdk->hooking)
        sdk->hooking->Detach(GetHandle(), g_collectPlace);
    g_collectHooked = false;
    if (g_workerHooked && sdk && sdk->hooking)
        sdk->hooking->Detach(GetHandle(), g_workerPlace);
    g_workerHooked = false;
    for (int i = 0; i < 4; ++i)
    {
        if (g_attached[i] && sdk && sdk->hooking)
            sdk->hooking->Detach(GetHandle(), g_places[i]);
        g_attached[i] = false;
    }
}
} // namespace rednode::overlay::detail
