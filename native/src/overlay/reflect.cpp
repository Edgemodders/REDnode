// The generic game API: call any game function by name, and read properties,
// with values converted between JSON and the game's types by its RTTI data.
// Runs on the game thread, between frames, from bridge.cpp.
//
//   rtti.call     {"fn":"GetPlayer","args":[{}]}                          a global function
//                 {"class":"GameInstance","fn":"GetStatsSystem","args":[{}]}   a static function
//                 {"self":{"$ref":3},"fn":"GetWorldPosition","args":[]}    a method
//                 -> the return value, or {"result":..., "out":{name: value}} when the
//                    function has out parameters. An argument {"$out":true} asks for that
//                    parameter's value after the call too: native functions such as
//                    CameraSystem.GetActiveCameraWorldTransform write into parameters the
//                    game does not mark as out.
//                 Objects in the answer that only the answer holds (made by the call, such as
//                 the settings system's groups) are kept alive until released.
//   rtti.get      {"self":{"$ref":3},"prop":"quickSlotsManager"}            a property's value
//   rtti.release  {"refs":[3,4]}                                           forget object references:
//                                                                         once per time each was received
//   rtti.new      {"class":"entMeshComponent","props":{"meshAppearance":"default"}}
//                 -> a new object's reference (the reference keeps it alive until
//                    released), or a struct's value
//   rtti.set      {"self":{"$ref":3},"prop":"visualScale","value":{"X":2,"Y":2,"Z":2}}
//
// TweakDB (the TweakDB API, phase T1), read from the game's own database:
//   tweakdb.get      {"path":"Items.money.quality"}   a flat: {"type":"TweakDBID","value":"0x..."},
//                    or null when there is none. The flat carries its own type.
//   tweakdb.record   {"path":"Items.money"}           the record object, {"$ref":n,"$type":"gamedataItem_Record"},
//                    or null
//   tweakdb.records  {"type":"gamedataVehicle_Record"} the ids of every record of that type ("Vehicle_Record"
//                    and "Vehicle" work too): {"type":..., "ids":["0x...", ...]}
//   A path is a record or flat path, or a TweakDBID as "0x...".
//
// Values:
//   Bool, Int8 to Int32, Uint8 to Uint32, Float, Double   JSON booleans and numbers
//   Int64, Uint64, CRUID                                  strings, since JSON numbers lose precision
//   CName, String                                         strings
//   TweakDBID                                             "0x..." strings; a record path such as
//                                                         "Items.money" is accepted as input
//   enums                                                 member names, such as "Health"
//   structs                                               objects of their properties
//   arrays                                                arrays
//   handles and weak handles                              {"$ref": n, "$type": "PlayerPuppet"}, or null
//   Variant                                               {"$type": "Float", "value": 1.5}: a value with its
//                                                         type, by the type's name (Int32, CName, array:CName)
//   script_ref<T> parameters                              a T: the plugin keeps it beside the call and points
//                                                         the game at it; {"$out":true} reads it back after
//   resource references (rRef, raRef, ResRef)             a depot path such as "base\...\crate_a.mesh",
//                                                         or its hash as a decimal or "0x..." string;
//                                                         read back as the hash string (a path needs an
//                                                         asset index, such as REDbridge's)
// Object references point at the object weakly: a call on an object the game
// has deleted fails cleanly. They are all forgotten on every session attach.
//
// World calls (#25): while V is not in the world (the game starting, the main menu, a load),
// rtti.call refuses global and static functions that take a GameInstance, the gates to the
// world's systems, except the few that work without a world (WorksWithoutWorld). GetWeatherSystem
// called while the game started crashed it (EDGEmobile, 2026-10-29).
//
//   loc.text      {"keys":["LocKey#10963", ...]}  -> ["Watson", null, ...]: the game's own text in its
//                 current language (GetLocalizedText), null for a key it does not know (#26)

#include "raygroups.hpp"
#include "jvalue.hpp"
#include "overlay.hpp"
#include "pins.hpp"

#include <RED4ext/CNamePool.hpp>
#include <RED4ext/NodeRef.hpp>
#include <RED4ext/ResourcePath.hpp>
#include <RED4ext/TweakDB.hpp>
#include <RED4ext/ResourceReference.hpp>
#include <RED4ext/Scripting/Natives/ScriptGameInstance.hpp>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
#include <new>
#include <unordered_map>

namespace rednode::overlay::detail
{
namespace
{
using namespace RED4ext;
using json::Value;
using Kind = rtti::ERTTIType;

constexpr int MaxDepth = 6;          // nested structs and arrays written to JSON
constexpr uint32_t MaxElements = 2000; // array elements written to JSON
constexpr size_t MaxRefs = 100000;

bool FillGameInstance(const rtti::IType* aType, void* aMem);

std::string Str(CName aName)
{
    const char* s = aName.ToString();
    return s ? s : std::string{};
}

CClass* ScriptableClass()
{
    static CClass* cls = CRTTISystem::Get()->GetClass("IScriptable");
    return cls;
}

bool IsScriptable(const CClass* aClass)
{
    return aClass && ScriptableClass() && aClass->IsA(ScriptableClass());
}

// A class held by handle that is no IScriptable (entITransformBinding and the rest under
// ISerializable): no reference can name one, so rtti.new returns it by value with its "$type",
// and a handle field takes that value back and builds the object (REDnode 0.102.1, from the IK
// spike's entHardTransformBinding).
CClass* SerializableClass()
{
    static CClass* cls = CRTTISystem::Get()->GetClass("ISerializable");
    return cls;
}

bool IsSerializableOnly(const CClass* aClass)
{
    return aClass && SerializableClass() && aClass->IsA(SerializableClass()) && !IsScriptable(aClass);
}

// ---------- object references ----------

// Each id counts how often it was handed out; rtti.release counts it down. Apps and
// mods may hold the same object, so an id lives until every holder released it.
struct Ref
{
    WeakHandle<IScriptable> object;
    uint32_t count = 0;
    Handle<IScriptable> owned; // set for objects made by rtti.new: nothing else holds them yet
};
// Never destroyed: the DLL's static destructors run at quit, after the game and other
// plugins (Codeware, whose objects Node mods hold too) have gone, and dropping a handle
// then called into unloaded code (0.27.1, at quit). The game's Running state clears it
// while everything is still loaded (ClearGameRefs in OnRunningExit).
std::unordered_map<uint32_t, Ref>& g_refs = *new std::unordered_map<uint32_t, Ref>();
std::unordered_map<IScriptable*, uint32_t> g_refIds;
uint32_t g_nextRef = 1;
// Set while a call's answer is converted: objects nothing else holds are kept (see Invoke).
bool g_keepFresh = false;
// Set while the inspector reads properties (PropertiesJson): objects as their class name, so a
// read hands out no references.
bool g_handleNames = false;

// Forgets references to objects the game has deleted.
void PruneRefs()
{
    for (auto it = g_refs.begin(); it != g_refs.end();)
        it = it->second.object.Lock() ? std::next(it) : g_refs.erase(it);
    for (auto it = g_refIds.begin(); it != g_refIds.end();)
        it = g_refs.contains(it->second) ? std::next(it) : g_refIds.erase(it);
}

uint32_t RefFor(const Handle<IScriptable>& aObject, bool aOwn = false)
{
    IScriptable* raw = aObject.GetPtr();
    if (auto it = g_refIds.find(raw); it != g_refIds.end())
    {
        auto found = g_refs.find(it->second);
        if (found != g_refs.end() && found->second.object.Lock().GetPtr() == raw)
        {
            found->second.count += 1;
            if (aOwn)
                found->second.owned = aObject;
            return it->second;
        }
    }
    if (g_refs.size() >= MaxRefs)
        PruneRefs();
    const uint32_t id = g_nextRef++;
    g_refs[id] = Ref{WeakHandle<IScriptable>(aObject), 1, aOwn ? aObject : Handle<IScriptable>{}};
    g_refIds[raw] = id;
    return id;
}

Handle<IScriptable> FromRef(const Value& aValue, std::string& aError)
{
    const Value* ref = aValue.Get("$ref");
    if (!ref || ref->kind != Value::Kind::Number)
    {
        aError = "expected an object reference, {\"$ref\": n}";
        return {};
    }
    auto it = g_refs.find(uint32_t(ref->number));
    Handle<IScriptable> obj = it == g_refs.end() ? Handle<IScriptable>{} : it->second.object.Lock();
    if (!obj)
        aError = "that game object no longer exists (references are dropped when a save loads)";
    return obj;
}

// ---------- game values to JSON ----------

void Number(std::string& aOut, double aValue, const char* aFormat)
{
    if (aValue != aValue || aValue > 1e308 || aValue < -1e308)
    {
        aOut += "null";
        return;
    }
    char buf[40];
    std::snprintf(buf, sizeof(buf), aFormat, aValue);
    aOut += buf;
}

void Quoted64(std::string& aOut, bool aSigned, uint64_t aValue)
{
    char buf[32];
    if (aSigned)
        std::snprintf(buf, sizeof(buf), "\"%lld\"", static_cast<long long>(aValue));
    else
        std::snprintf(buf, sizeof(buf), "\"%llu\"", static_cast<unsigned long long>(aValue));
    aOut += buf;
}

int64_t ReadSigned(const void* aMem, uint32_t aSize)
{
    switch (aSize)
    {
    case 1:
        return *static_cast<const int8_t*>(aMem);
    case 2:
        return *static_cast<const int16_t*>(aMem);
    case 4:
        return *static_cast<const int32_t*>(aMem);
    default:
        return *static_cast<const int64_t*>(aMem);
    }
}

void WriteInt(void* aMem, uint32_t aSize, uint64_t aValue)
{
    switch (aSize)
    {
    case 1:
        *static_cast<uint8_t*>(aMem) = uint8_t(aValue);
        break;
    case 2:
        *static_cast<uint16_t*>(aMem) = uint16_t(aValue);
        break;
    case 4:
        *static_cast<uint32_t*>(aMem) = uint32_t(aValue);
        break;
    default:
        *static_cast<uint64_t*>(aMem) = aValue;
        break;
    }
}

void ToJson(const rtti::IType* aType, const void* aMem, std::string& aOut, int aDepth);

// Scripts' ResRef (redResourceReferenceScriptToken) is a struct holding one resource
// reference. It reads and writes as the reference itself: a path or a hash.
const CProperty* ResRefResource(const CClass* aClass)
{
    if (!aClass || aClass->GetName() != "redResourceReferenceScriptToken" || aClass->props.Size() != 1)
        return nullptr;
    const CProperty* p = aClass->props[0];
    return p->type->GetType() == Kind::ResourceAsyncReference ? p : nullptr;
}

void StructToJson(const CClass* aClass, const void* aMem, std::string& aOut, int aDepth)
{
    if (aDepth > MaxDepth)
    {
        aOut += "null";
        return;
    }
    // Base class properties first, as the game lays them out.
    std::vector<const CClass*> chain;
    for (const CClass* c = aClass; c; c = c->parent)
        chain.insert(chain.begin(), c);
    aOut += "{";
    bool first = true;
    for (const CClass* c : chain)
    {
        for (const CProperty* p : c->props)
        {
            aOut += first ? "" : ",";
            first = false;
            aOut += JsonString(Str(p->name)) + ":";
            ToJson(p->type, static_cast<const uint8_t*>(aMem) + p->valueOffset, aOut, aDepth + 1);
        }
    }
    aOut += "}";
}

void HandleToJson(const Handle<IScriptable>& aObject, std::string& aOut)
{
    if (!aObject)
    {
        aOut += "null";
        return;
    }
    if (g_handleNames)
    {
        aOut += JsonString(Str(aObject->GetType()->GetName()));
        return;
    }
    // An object only the answer holds would be freed with it, so the reference keeps it.
    const bool keep = g_keepFresh && aObject.GetUseCount() == 1;
    aOut += "{\"$ref\":" + std::to_string(RefFor(aObject, keep)) + ",\"$type\":" +
            JsonString(Str(aObject->GetType()->GetName())) + "}";
}

void ToJson(const rtti::IType* aType, const void* aMem, std::string& aOut, int aDepth)
{
    if (!aType || !aMem)
    {
        aOut += "null";
        return;
    }
    const CName name = aType->GetName();
    switch (aType->GetType())
    {
    case Kind::Fundamental:
        if (name == "Bool")
            aOut += *static_cast<const bool*>(aMem) ? "true" : "false";
        else if (name == "Float")
            Number(aOut, *static_cast<const float*>(aMem), "%.9g");
        else if (name == "Double")
            Number(aOut, *static_cast<const double*>(aMem), "%.17g");
        else if (name == "Int64")
            Quoted64(aOut, true, *static_cast<const uint64_t*>(aMem));
        else if (name == "Uint64")
            Quoted64(aOut, false, *static_cast<const uint64_t*>(aMem));
        else if (name == "Int8" || name == "Int16" || name == "Int32")
            aOut += std::to_string(ReadSigned(aMem, aType->GetSize()));
        else
        {
            uint64_t v = 0;
            std::memcpy(&v, aMem, std::min<uint32_t>(aType->GetSize(), 8));
            aOut += std::to_string(v);
        }
        return;
    case Kind::Name:
        aOut += JsonString(Str(*static_cast<const CName*>(aMem)));
        return;
    case Kind::Simple:
        if (name == "String")
        {
            aOut += JsonString(static_cast<const CString*>(aMem)->c_str());
        }
        else if (name == "TweakDBID")
        {
            char buf[24];
            std::snprintf(buf, sizeof(buf), "\"0x%016llX\"",
                          static_cast<unsigned long long>(static_cast<const TweakDBID*>(aMem)->value));
            aOut += buf;
        }
        else if (name == "CRUID")
        {
            Quoted64(aOut, false, *static_cast<const uint64_t*>(aMem));
        }
        else if (name == "gamedataLocKeyWrapper")
        {
            // A name or description's text key, as "LocKey#<number>".
            aOut += "\"LocKey#" + std::to_string(static_cast<const gamedataLocKeyWrapper*>(aMem)->primaryKey) + "\"";
        }
        else if (name == "Variant")
        {
            // A value with its type: {"$type":"Float","value":1.5}, or null when empty.
            const auto* v = static_cast<const Variant*>(aMem);
            if (v->IsEmpty() || !v->GetType())
            {
                aOut += "null";
                return;
            }
            aOut += "{\"$type\":" + JsonString(Str(v->GetType()->GetName())) + ",\"value\":";
            ToJson(v->GetType(), v->GetDataPtr(), aOut, aDepth + 1);
            aOut += "}";
        }
        else
        {
            CString s;
            aOut += aType->ToString(aMem, s) ? JsonString(s.c_str()) : "null";
        }
        return;
    case Kind::Enum:
    {
        const auto* e = static_cast<const CEnum*>(aType);
        const int64_t v = ReadSigned(aMem, e->actualSize);
        for (uint32_t k = 0; k < e->valueList.Size() && k < e->hashList.Size(); ++k)
        {
            if (e->valueList[k] == v)
            {
                aOut += JsonString(Str(e->hashList[k]));
                return;
            }
        }
        aOut += std::to_string(v);
        return;
    }
    case Kind::BitField:
    {
        uint64_t v = 0;
        std::memcpy(&v, aMem, std::min<uint32_t>(aType->GetSize(), 8));
        aOut += std::to_string(v);
        return;
    }
    case Kind::Class:
    {
        const auto* cls = static_cast<const CClass*>(aType);
        if (IsScriptable(cls))
            aOut += "null"; // objects travel as handles, never by value
        else if (const CProperty* res = ResRefResource(cls))
            ToJson(res->type, static_cast<const uint8_t*>(aMem) + res->valueOffset, aOut, aDepth); // ResRef: its hash
        else
            StructToJson(cls, aMem, aOut, aDepth);
        return;
    }
    case Kind::Array:
    case Kind::StaticArray:
    case Kind::NativeArray:
    case Kind::FixedArray:
    {
        if (aDepth > MaxDepth)
        {
            aOut += "null";
            return;
        }
        const auto* arr = static_cast<const CRTTIBaseArrayType*>(aType);
        void* mem = const_cast<void*>(aMem);
        const uint32_t n = std::min(arr->GetLength(mem), MaxElements);
        aOut += "[";
        for (uint32_t k = 0; k < n; ++k)
        {
            if (k)
                aOut += ",";
            ToJson(arr->GetInnerType(), arr->GetElement(mem, k), aOut, aDepth + 1);
        }
        aOut += "]";
        return;
    }
    case Kind::Handle:
        HandleToJson(*static_cast<const Handle<IScriptable>*>(aMem), aOut);
        return;
    case Kind::WeakHandle:
        HandleToJson(static_cast<const WeakHandle<IScriptable>*>(aMem)->Lock(), aOut);
        return;
    case Kind::ResourceReference:
    case Kind::ResourceAsyncReference:
        // Both start with the path's hash.
        Quoted64(aOut, false, static_cast<const ResourcePath*>(aMem)->hash);
        return;
    case Kind::ScriptReference:
    {
        // The value it points at, as the game left it.
        const auto* ref = static_cast<const ScriptRef<void>*>(aMem);
        ToJson(ref->innerType, ref->ref, aOut, aDepth + 1);
        return;
    }
    default:
    {
        CString s;
        aOut += aType->ToString(aMem, s) ? JsonString(s.c_str()) : "null";
        return;
    }
    }
}

// ---------- JSON to game values ----------

bool FromJson(const rtti::IType* aType, void* aMem, const Value& aValue, std::string& aError, int aDepth);
bool SetProps(const CClass* aClass, void* aInstance, const Value& aProps, std::string& aError);
CClass* FindClass(const std::string& aName);

std::string TypeName(const rtti::IType* aType)
{
    return aType ? Str(aType->GetName()) : std::string("?");
}

bool Expect(bool aOk, const rtti::IType* aType, const char* aWanted, std::string& aError)
{
    if (!aOk)
        aError = TypeName(aType) + " needs " + aWanted;
    return aOk;
}

bool IntFromJson(const rtti::IType* aType, void* aMem, const Value& aValue, std::string& aError)
{
    int64_t s = 0;
    uint64_t u = 0;
    bool negative = false;
    if (!json::Integer(aValue, s, u, negative))
        return Expect(false, aType, "a whole number (64-bit values as a string)", aError);
    const std::string n = TypeName(aType);
    const bool isSigned = n.starts_with("Int");
    const uint32_t bits = aType->GetSize() * 8;
    if (isSigned)
    {
        if (bits < 64)
        {
            const int64_t lo = -(int64_t(1) << (bits - 1));
            const int64_t hi = (int64_t(1) << (bits - 1)) - 1;
            if (s < lo || s > hi)
                return Expect(false, aType, "a number in range", aError);
        }
        WriteInt(aMem, aType->GetSize(), uint64_t(s));
    }
    else
    {
        if (negative || (bits < 64 && u > ((uint64_t(1) << bits) - 1)))
            return Expect(false, aType, "a number in range", aError);
        WriteInt(aMem, aType->GetSize(), u);
    }
    return true;
}

// A resource path's hash, as the game computes it: a decimal or 0x hash passes
// through; anything else is a depot path, hashed after the game's own clean-up.
uint64_t ResourceHash(const std::string& aText)
{
    const bool hex = aText.size() > 2 && aText[0] == '0' && (aText[1] == 'x' || aText[1] == 'X') &&
                     aText.find_first_not_of("0123456789abcdefABCDEF", 2) == std::string::npos;
    const bool decimal = !aText.empty() && aText.find_first_not_of("0123456789") == std::string::npos;
    if (hex)
        return std::strtoull(aText.c_str() + 2, nullptr, 16);
    if (decimal)
        return std::strtoull(aText.c_str(), nullptr, 10);
    return ResourcePath::HashSanitized(aText.c_str(), aText.size());
}

const CProperty* FindProperty(const CClass* aClass, std::string_view aName)
{
    const CName name(std::string(aName).c_str());
    for (const CClass* c = aClass; c; c = c->parent)
    {
        for (const CProperty* p : c->props)
        {
            if (p->name == name)
                return p;
        }
    }
    return nullptr;
}

CBaseFunction* Resolve(const Value& aParams, Handle<IScriptable>& aSelf, size_t aArgs, std::string& aError);
bool SafeExecute(void* aInstance, CBaseFunction* aFn, void* aOut, StackArgs_t* aArgs, unsigned long* aCode);

// A static function of AIPositionSpec, found once.
CBaseFunction* PositionSpecFn(const char* aName, size_t aArgs, std::string& aError)
{
    static std::unordered_map<std::string, CBaseFunction*> found;
    if (auto it = found.find(aName); it != found.end())
        return it->second;
    Value params;
    params.kind = Value::Kind::Object;
    Value cls;
    cls.kind = Value::Kind::String;
    cls.text = "AIPositionSpec";
    Value fn;
    fn.kind = Value::Kind::String;
    fn.text = aName;
    params.fields.emplace_back("class", cls);
    params.fields.emplace_back("fn", fn);
    Handle<IScriptable> none;
    CBaseFunction* f = Resolve(params, none, aArgs, aError);
    if (f)
        found[aName] = f;
    return f;
}

// AIPositionSpec keeps which kind of target it holds, a place or an entity, in bytes the game's
// reflection does not name (RED4ext.SDK's unk00). Filled by its fields alone it reads as empty
// (IsEmpty true, IsWorldPosition false), and a move command given it sent the person to the
// game's invalid position, so they left the world (SC1's first run, 2026-11-27). Its own setter
// writes the kind: SetWorldPosition takes it by script_ref; SetEntity's RTTI says by value, so it
// is called on the struct itself and then checked.
bool MarkPositionSpec(const CClass* aCls, void* aMem, const Value& aValue, std::string& aError)
{
    bool entity = false;
    bool place = false;
    for (const auto& [key, v] : aValue.fields)
    {
        if (key == "entity" && !v.IsNull())
            entity = true;
        else if (key == "worldPosition" && !v.IsNull())
            place = true;
    }
    if (!entity && !place)
        return true;
    const char* setter = entity ? "SetEntity" : "SetWorldPosition";
    const CProperty* field = FindProperty(aCls, entity ? "entity" : "worldPosition");
    CBaseFunction* set = PositionSpecFn(setter, 2, aError);
    CBaseFunction* check = PositionSpecFn(entity ? "IsEntity" : "IsWorldPosition", 1, aError);
    if (!field || !set || !check || set->params.size() < 2 || check->params.size() < 1)
    {
        aError = std::string("AIPositionSpec: the game's ") + setter + " was not found" +
                 (aError.empty() ? "" : " (" + aError + ")");
        return false;
    }
    // The setter writes the struct while it reads the value: give it a copy.
    alignas(16) uint8_t copy[64] = {};
    if (field->type->GetSize() > sizeof(copy))
    {
        aError = "AIPositionSpec: " + Str(field->name) + " is larger than expected";
        return false;
    }
    field->type->Construct(copy);
    field->type->Assign(copy, static_cast<uint8_t*>(aMem) + field->valueOffset);

    ScriptRef<void> ref{};
    StackArgs_t args;
    rtti::IType* first = set->params[0]->type;
    if (first->GetType() == Kind::ScriptReference)
    {
        ref.innerType = const_cast<CClass*>(aCls);
        ref.ref = aMem;
        ref.hash = aCls->GetName();
        args.emplace_back(first, &ref);
    }
    else
        args.emplace_back(first, aMem);
    args.emplace_back(set->params[1]->type, copy);
    unsigned long code = 0;
    const bool ran = SafeExecute(nullptr, set, nullptr, &args, &code);
    field->type->Destruct(copy);
    if (!ran)
    {
        aError = std::string("AIPositionSpec: the game's ") + setter + " failed";
        return false;
    }

    bool is = false;
    StackArgs_t checkArgs;
    checkArgs.emplace_back(check->params[0]->type, aMem);
    if (!SafeExecute(nullptr, check, &is, &checkArgs, &code) || !is)
    {
        aError = entity ? "AIPositionSpec: an entity target could not be set (the game's SetEntity left it "
                          "empty); use worldPosition"
                        : "AIPositionSpec: the game's SetWorldPosition left it empty";
        return false;
    }
    return true;
}

bool FromJson(const rtti::IType* aType, void* aMem, const Value& aValue, std::string& aError, int aDepth)
{
    if (aDepth > 32)
    {
        aError = "value nested too deeply";
        return false;
    }
    const CName name = aType->GetName();
    switch (aType->GetType())
    {
    case Kind::Fundamental:
        if (name == "Bool")
        {
            if (!Expect(aValue.kind == Value::Kind::Bool, aType, "true or false", aError))
                return false;
            *static_cast<bool*>(aMem) = aValue.boolean;
            return true;
        }
        if (name == "Float" || name == "Double")
        {
            if (!Expect(aValue.kind == Value::Kind::Number, aType, "a number", aError))
                return false;
            if (name == "Float")
                *static_cast<float*>(aMem) = float(aValue.number);
            else
                *static_cast<double*>(aMem) = aValue.number;
            return true;
        }
        return IntFromJson(aType, aMem, aValue, aError);
    case Kind::Name:
        if (!Expect(aValue.kind == Value::Kind::String, aType, "a string", aError))
            return false;
        // Into the game's name pool, so the name reads back as text (a hash alone named the ink
        // driver's mounts "" in the UI Workbench, UT2).
        *static_cast<CName*>(aMem) = CNamePool::Add(aValue.text.c_str());
        return true;
    case Kind::Simple:
        if (name == "String")
        {
            if (!Expect(aValue.kind == Value::Kind::String, aType, "a string", aError))
                return false;
            CString s(aValue.text.c_str());
            aType->Assign(aMem, &s);
            return true;
        }
        if (name == "TweakDBID")
        {
            int64_t s = 0;
            uint64_t u = 0;
            bool negative = false;
            if (json::Integer(aValue, s, u, negative) && !negative)
            {
                static_cast<TweakDBID*>(aMem)->value = u;
                return true;
            }
            if (!Expect(aValue.kind == Value::Kind::String && !aValue.text.empty(), aType,
                        "a record path such as \"Items.money\", or a \"0x...\" id", aError))
                return false;
            *static_cast<TweakDBID*>(aMem) = TweakDBID(aValue.text.c_str());
            return true;
        }
        if (name == "CRUID")
        {
            int64_t s = 0;
            uint64_t u = 0;
            bool negative = false;
            if (!Expect(json::Integer(aValue, s, u, negative) && !negative, aType, "a whole number as a string",
                        aError))
                return false;
            *static_cast<uint64_t*>(aMem) = u;
            return true;
        }
        if (name == "gamedataLocKeyWrapper")
        {
            // A text key (EDGEhack's H4.1 spike: an item's displayName): a number, "LocKey#27968", or a
            // named key such as "LocKey#EDGEhack-mod-Name", which TweakXL and ArchiveXL turn into a number
            // with FNV-1a 64, as the SDK's gamedataLocKeyWrapper(const char*) does.
            int64_t s = 0;
            uint64_t u = 0;
            bool negative = false;
            auto* key = static_cast<gamedataLocKeyWrapper*>(aMem);
            if (json::Integer(aValue, s, u, negative) && !negative)
            {
                key->primaryKey = u;
                return true;
            }
            if (!Expect(aValue.kind == Value::Kind::String && !aValue.text.empty(), aType,
                        "a text key: a number, \"LocKey#27968\", or \"LocKey#<a key in an onscreens file>\"", aError))
                return false;
            std::string text = aValue.text;
            if (text.rfind("LocKey#", 0) == 0)
                text = text.substr(7);
            if (text.empty())
            {
                aError = "gamedataLocKeyWrapper: an empty key";
                return false;
            }
            const bool digits = text.find_first_not_of("0123456789") == std::string::npos && text.size() <= 20;
            key->primaryKey = digits ? std::strtoull(text.c_str(), nullptr, 10) : FNV1a64(text.c_str());
            return true;
        }
        if (name == "NodeRef")
        {
            // A place or object by its node reference (#63, EDGEmobile): a name from quest files such
            // as "#sq026_tr_judys_apartment", a path such as "$/03_night_city/...", or the 64-bit hash
            // as a string. Names are hashed as the SDK's NodeRef(const char*) does (FNV-1a 64 without
            // '#' and ';' segments), which gave the same NodeRef as Codeware's CreateNodeRef in the
            // running game (2026-11-30).
            int64_t s = 0;
            uint64_t u = 0;
            bool negative = false;
            if (json::Integer(aValue, s, u, negative) && !negative)
            {
                *static_cast<NodeRef*>(aMem) = NodeRef(u);
                return true;
            }
            if (!Expect(aValue.kind == Value::Kind::String && !aValue.text.empty(), aType,
                        "a node reference such as \"#sq026_tr_judys_apartment\" or \"$/...\", or its hash as a "
                        "string",
                        aError))
                return false;
            *static_cast<NodeRef*>(aMem) = NodeRef(aValue.text.c_str());
            return true;
        }
        if (name == "Variant")
        {
            // {"$type":"Float","value":1.5}: the type by its name, such as Int32, CName,
            // TweakDBID or array:CName, then the value as that type takes it.
            const Value* t = aValue.kind == Value::Kind::Object ? aValue.Get("$type") : nullptr;
            const Value* v = aValue.kind == Value::Kind::Object ? aValue.Get("value") : nullptr;
            if (!Expect(t && t->kind == Value::Kind::String && v, aType,
                        "{\"$type\": a type name such as \"Float\", \"value\": the value}", aError))
                return false;
            const rtti::IType* inner = CRTTISystem::Get()->GetType(CName(t->text.c_str()));
            if (!inner)
            {
                aError = "Variant: no type \"" + t->text + "\"";
                return false;
            }
            auto* variant = static_cast<Variant*>(aMem);
            if (!variant->Init(inner))
            {
                aError = "Variant: cannot hold a " + t->text;
                return false;
            }
            return FromJson(inner, variant->GetDataPtr(), *v, aError, aDepth + 1);
        }
        if (aValue.kind == Value::Kind::String && aType->FromString(aMem, CString(aValue.text.c_str())))
            return true;
        aError = TypeName(aType) + " cannot be set from JSON yet";
        return false;
    case Kind::Enum:
    {
        const auto* e = static_cast<const CEnum*>(aType);
        if (aValue.kind == Value::Kind::String)
        {
            const CName member(aValue.text.c_str());
            for (uint32_t k = 0; k < e->hashList.Size() && k < e->valueList.Size(); ++k)
            {
                if (e->hashList[k] == member)
                {
                    WriteInt(aMem, e->actualSize, uint64_t(e->valueList[k]));
                    return true;
                }
            }
            aError = TypeName(aType) + " has no member \"" + aValue.text + "\"";
            return false;
        }
        if (!Expect(aValue.kind == Value::Kind::Number, aType, "a member name", aError))
            return false;
        WriteInt(aMem, e->actualSize, uint64_t(int64_t(aValue.number)));
        return true;
    }
    case Kind::BitField:
        if (!Expect(aValue.kind == Value::Kind::Number, aType, "a number", aError))
            return false;
        WriteInt(aMem, aType->GetSize(), uint64_t(aValue.number));
        return true;
    case Kind::Class:
    {
        const auto* cls = static_cast<const CClass*>(aType);
        if (IsScriptable(cls))
        {
            aError = TypeName(aType) + " is an object: pass a reference instead";
            return false;
        }
        if (FillGameInstance(aType, aMem))
            return true; // whatever was passed, it means the running game
        if (aValue.IsNull())
            return true; // the default value
        if (const CProperty* res = ResRefResource(cls); res && aValue.kind == Value::Kind::String)
            return FromJson(res->type, static_cast<uint8_t*>(aMem) + res->valueOffset, aValue, aError, aDepth + 1);
        if (!Expect(aValue.kind == Value::Kind::Object, aType, "an object of its properties", aError))
            return false;
        for (const auto& [key, v] : aValue.fields)
        {
            const CProperty* p = FindProperty(cls, key);
            if (!p)
            {
                aError = TypeName(aType) + " has no property \"" + key + "\"";
                return false;
            }
            if (!FromJson(p->type, static_cast<uint8_t*>(aMem) + p->valueOffset, v, aError, aDepth + 1))
            {
                aError = key + ": " + aError;
                return false;
            }
        }
        if (name == "AIPositionSpec")
            return MarkPositionSpec(cls, aMem, aValue, aError);
        return true;
    }
    case Kind::Array:
    case Kind::StaticArray:
    case Kind::NativeArray:
    case Kind::FixedArray:
    {
        if (!Expect(aValue.kind == Value::Kind::Array, aType, "an array", aError))
            return false;
        auto* arr = static_cast<const CRTTIBaseArrayType*>(aType);
        const uint32_t n = uint32_t(aValue.items.size());
        if (aType->GetType() == Kind::Array)
            arr->Resize(aMem, n);
        else if (arr->GetLength(aMem) < n)
            return Expect(false, aType, "fewer elements", aError);
        for (uint32_t k = 0; k < n; ++k)
        {
            if (!FromJson(arr->GetInnerType(), arr->GetElement(aMem, k), aValue.items[k], aError, aDepth + 1))
            {
                aError = "[" + std::to_string(k) + "]: " + aError;
                return false;
            }
        }
        return true;
    }
    case Kind::Handle:
    case Kind::WeakHandle:
    {
        if (aValue.IsNull())
            return true; // an empty handle
        {
            // A handle to a class no reference can name (no IScriptable): built from a value,
            // { "$type": "entHardTransformBinding", "bindName": "root" }, as rtti.new returns it.
            const auto* innerType = aType->GetType() == Kind::Handle ? static_cast<const CRTTIHandleType*>(aType)->innerType
                                                                      : static_cast<const CRTTIWeakHandleType*>(aType)->innerType;
            const auto* innerCls = innerType && innerType->GetType() == Kind::Class ? static_cast<const CClass*>(innerType) : nullptr;
            if (aValue.kind == Value::Kind::Object && !aValue.Get("$ref") && IsSerializableOnly(innerCls))
            {
                if (aType->GetType() == Kind::WeakHandle)
                {
                    aError = TypeName(innerType) + ": a weak handle needs an object the game already holds";
                    return false;
                }
                const Value* typeName = aValue.Get("$type");
                CClass* cls = typeName && typeName->kind == Value::Kind::String ? FindClass(typeName->text) : const_cast<CClass*>(innerCls);
                if (!cls || !cls->IsA(innerCls))
                {
                    aError = "\"$type\" must name " + TypeName(innerType) + " or a class based on it";
                    return false;
                }
                if (cls->flags.isAbstract)
                {
                    aError = Str(cls->GetName()) + " is abstract: give \"$type\", a class based on it";
                    return false;
                }
                auto* built = static_cast<ISerializable*>(cls->CreateInstance(true));
                if (!built)
                {
                    aError = "the game could not build a " + Str(cls->GetName());
                    return false;
                }
                Handle<ISerializable> held(built);
                Value props = aValue;
                props.fields.erase(std::remove_if(props.fields.begin(), props.fields.end(), [](const auto& f) { return f.first == "$type"; }),
                                   props.fields.end());
                if (!SetProps(cls, built, props, aError))
                    return false;
                *static_cast<Handle<ISerializable>*>(aMem) = held;
                return true;
            }
        }
        Handle<IScriptable> obj = FromRef(aValue, aError);
        if (!obj)
            return false;
        const auto* inner = aType->GetType() == Kind::Handle ? static_cast<const CRTTIHandleType*>(aType)->innerType
                                                              : static_cast<const CRTTIWeakHandleType*>(aType)->innerType;
        if (inner && inner->GetType() == Kind::Class && !obj->GetType()->IsA(inner))
        {
            aError = "expected " + TypeName(inner) + ", got " + Str(obj->GetType()->GetName());
            return false;
        }
        if (aType->GetType() == Kind::Handle)
            *static_cast<Handle<IScriptable>*>(aMem) = obj;
        else
            *static_cast<WeakHandle<IScriptable>*>(aMem) = obj;
        return true;
    }
    case Kind::ResourceReference:
    case Kind::ResourceAsyncReference:
    {
        uint64_t hash = 0;
        if (!aValue.IsNull())
        {
            if (!Expect(aValue.kind == Value::Kind::String, aType, "a depot path, or its hash as a string", aError))
                return false;
            hash = ResourceHash(aValue.text);
        }
        if (aType->GetType() == Kind::ResourceAsyncReference)
            static_cast<ResourceAsyncReference<>*>(aMem)->path = ResourcePath(hash);
        else
            *static_cast<ResourceReference<>*>(aMem) = ResourceReference<>(ResourcePath(hash)); // starts loading it
        return true;
    }
    case Kind::ScriptReference:
        aError = TypeName(aType) + ": a script_ref works only as a function's parameter";
        return false;
    default:
        aError = TypeName(aType) + " is not supported yet";
        return false;
    }
}

// ---------- memory for one value ----------

// A GameInstance built from the type data has no game in it, and functions given
// one answer as if nothing existed (GetPlayer returns null). The SDK's constructor
// points it at the running game. (Found in the O6b test.)
bool FillGameInstance(const rtti::IType* aType, void* aMem)
{
    if (aType->GetType() != Kind::Class || aType->GetName() != "ScriptGameInstance")
        return false;
    *static_cast<ScriptGameInstance*>(aMem) = ScriptGameInstance();
    return true;
}

struct Slot
{
    const rtti::IType* type = nullptr;
    void* mem = nullptr;
    size_t align = 8;
    std::unique_ptr<Slot> inner; // what a script_ref points at; outlives the call with it

    explicit Slot(const rtti::IType* aType)
        : type(aType)
    {
        align = std::max<size_t>(aType->GetAlignment(), 8);
        const size_t size = std::max<size_t>(aType->GetSize(), 8);
        mem = ::operator new(size, std::align_val_t(align));
        std::memset(mem, 0, size);
        type->Construct(mem);
        FillGameInstance(type, mem);
    }
    ~Slot()
    {
        type->Destruct(mem);
        ::operator delete(mem, std::align_val_t(align));
    }
    Slot(const Slot&) = delete;
    Slot& operator=(const Slot&) = delete;
};

// ---------- finding a function ----------

// A full name without its "Class::": static functions of script classes are registered as
// globals named "Class::Name;Args", and with class given the caller names them without it.
std::string Local(const std::string& aFull)
{
    const size_t at = aFull.rfind("::", aFull.find(';'));
    return at == std::string::npos ? aFull : aFull.substr(at + 2);
}

bool Matches(const CBaseFunction* aFn, const std::string& aName)
{
    const std::string full = Str(aFn->fullName);
    return Str(aFn->shortName) == aName || full == aName || Local(full) == aName;
}

uint32_t Required(const CBaseFunction* aFn)
{
    uint32_t n = 0;
    for (uint32_t k = 0; k < aFn->params.Size(); ++k)
    {
        if (!aFn->params[k]->flags.isOptional)
            n = k + 1;
    }
    return n;
}

// Picks one function among same-named candidates by the number of arguments.
CBaseFunction* Pick(std::vector<CBaseFunction*>& aCandidates, size_t aArgs, const std::string& aName,
                    std::string& aError)
{
    std::vector<CBaseFunction*> fit;
    for (auto* f : aCandidates)
    {
        if (aArgs <= f->params.Size() && aArgs >= Required(f))
            fit.push_back(f);
    }
    if (fit.size() > 1)
    {
        std::vector<CBaseFunction*> exact;
        for (auto* f : fit)
        {
            if (f->params.Size() == aArgs)
                exact.push_back(f);
        }
        if (exact.size() == 1)
            fit = exact;
    }
    if (fit.size() == 1)
        return fit[0];
    // A name that is one overload's full name picks it. The first overload's full name is
    // often the short name itself (DelayEventNextFrame beside DelayEventNextFrame;inkGame...),
    // so the error's advice to call one by its full name could not reach it.
    for (auto* f : fit)
    {
        if (Str(f->fullName) == aName || Local(Str(f->fullName)) == aName)
            return f;
    }
    if (aCandidates.empty())
    {
        aError = "no game function \"" + aName + "\"";
        return nullptr;
    }
    std::string names;
    for (auto* f : (fit.empty() ? aCandidates : fit))
        names += (names.empty() ? "" : ", ") + Str(f->fullName);
    aError = fit.empty() ? "\"" + aName + "\" takes a different number of arguments: " + names
                         : "\"" + aName + "\" is ambiguous; call one by its full name: " + names;
    return nullptr;
}

CClass* FindClass(const std::string& aName)
{
    auto* rtti = CRTTISystem::Get();
    const CName name(aName.c_str());
    if (auto* c = rtti->GetClass(name))
        return c;
    return rtti->GetClassByScriptName(name);
}

CBaseFunction* Resolve(const Value& aParams, Handle<IScriptable>& aSelf, size_t aArgs, std::string& aError)
{
    const Value* fn = aParams.Get("fn");
    if (!fn || fn->kind != Value::Kind::String || fn->text.empty())
    {
        aError = "fn is required: the function's name";
        return nullptr;
    }
    const std::string& name = fn->text;
    std::vector<CBaseFunction*> candidates;

    if (const Value* self = aParams.Get("self"); self && !self->IsNull())
    {
        aSelf = FromRef(*self, aError);
        if (!aSelf)
            return nullptr;
        // The most derived class that has the name wins, as in scripts.
        for (const CClass* c = aSelf->GetType(); c && candidates.empty(); c = c->parent)
        {
            for (auto* f : c->funcs)
            {
                if (Matches(f, name))
                    candidates.push_back(f);
            }
        }
        if (candidates.empty())
            aError = Str(aSelf->GetType()->GetName()) + " has no method \"" + name + "\"";
        return candidates.empty() ? nullptr : Pick(candidates, aArgs, name, aError);
    }

    auto* rtti = CRTTISystem::Get();
    if (const Value* cls = aParams.Get("class"); cls && cls->kind == Value::Kind::String)
    {
        CClass* c = FindClass(cls->text);
        if (!c)
        {
            aError = "no game class \"" + cls->text + "\"";
            return nullptr;
        }
        for (auto* f : c->staticFuncs)
        {
            if (Matches(f, name))
                candidates.push_back(f);
        }
        if (candidates.empty())
        {
            // Static functions of script classes are registered as globals named "Class::Name;...".
            const std::string native = Str(c->GetName()) + "::";
            const CName* scriptName = rtti->nativeToScript.Get(c->GetName());
            const std::string script = scriptName ? Str(*scriptName) + "::" : native;
            rtti->funcs.ForEach(
                [&](const CName&, CGlobalFunction*& aFunc)
                {
                    const std::string full = Str(aFunc->fullName);
                    if ((full.starts_with(native) || full.starts_with(script)) && Matches(aFunc, name))
                        candidates.push_back(aFunc);
                });
        }
        if (candidates.empty())
        {
            aError = cls->text + " has no static function \"" + name + "\"";
            return nullptr;
        }
        return Pick(candidates, aArgs, name, aError);
    }

    if (auto* exact = rtti->GetFunction(CName(name.c_str())))
        return exact;
    rtti->funcs.ForEach(
        [&](const CName&, CGlobalFunction*& aFunc)
        {
            if (Str(aFunc->shortName) == name && Str(aFunc->fullName).find("::") == std::string::npos)
                candidates.push_back(aFunc);
        });
    return Pick(candidates, aArgs, name, aError);
}

// ---------- calling ----------

// Runs the game function, turning a crash inside it into a failed call. No C++
// objects with destructors may live in this function, because of __try.
bool SafeExecute(void* aInstance, CBaseFunction* aFn, void* aOut, StackArgs_t* aArgs, unsigned long* aCode)
{
    __try
    {
        return ExecuteFunction(aInstance, aFn, aOut, *aArgs);
    }
    __except (EXCEPTION_EXECUTE_HANDLER)
    {
        *aCode = GetExceptionCode();
        return false;
    }
}

std::string Invoke(CBaseFunction* fn, Handle<IScriptable>& self, const Value& aArgs, std::string& aError);

// Functions given a GameInstance that answer safely with no world: GetPlayer answers null, and
// the settings live outside the world (the host reads the volumes at the main menu).
bool WorksWithoutWorld(const std::string& aName)
{
    return aName == "GetPlayer" || aName == "GetSettingsSystem";
}

// A global or static function that takes a GameInstance: a gate to the world's systems.
bool NeedsWorld(CBaseFunction* aFn)
{
    if (!aFn->flags.isStatic || WorksWithoutWorld(Str(aFn->shortName)))
        return false;
    for (uint32_t k = 0; k < aFn->params.Size(); ++k)
        if (aFn->params[k]->type->GetName() == "ScriptGameInstance")
            return true;
    return false;
}

std::string Call(const Value& aParams, std::string& aError)
{
    static const Value noArgs{Value::Kind::Array};
    const Value* args = aParams.Get("args");
    if (!args || args->IsNull())
        args = &noArgs;
    if (args->kind != Value::Kind::Array)
    {
        aError = "args must be an array";
        return {};
    }

    Handle<IScriptable> self;
    CBaseFunction* fn = Resolve(aParams, self, args->items.size(), aError);
    if (!fn)
        return {};
    if (!InWorld() && NeedsWorld(fn))
    {
        aError = "V is not in the world yet: " + Str(fn->shortName) +
                 " reaches the game's world, which does not exist while the game starts, at the main menu or "
                 "during a load. Wait for game.state().world (game.onState tells when it turns true)";
        return {};
    }
    return Invoke(fn, self, *args, aError);
}

// #85: a static script function called from Node ran with no context, and one that calls a native
// static (TweakDBInterface.GetNewPerkRecord) read through it and ended the game (EDGEweb's dump,
// game 2.51). Called from scripts, a static runs in its caller's context; from Node it gets this
// object of REDnode's own, a plain script object kept for the game's run (never freed, as the other
// tables are not, so nothing is released at quit). Null when neither class is there.
IScriptable* StaticContext()
{
    static Handle<IScriptable>* s_context = nullptr;
    if (s_context && *s_context)
        return s_context->GetPtr();
    for (const char* name : {"REDnodeFactListener", "inkMenuScenario"})
    {
        auto* cls = CRTTISystem::Get()->GetClass(name);
        auto* raw = cls ? static_cast<IScriptable*>(cls->CreateInstance(true)) : nullptr;
        if (raw)
        {
            s_context = new Handle<IScriptable>(raw);
            return raw;
        }
    }
    return nullptr;
}

// Converts the arguments and runs the function on the game thread. The arguments stay
// in aSlots (for out parameters) and the answer in aRet. rtti.call and REDnode's own
// native callers (the ink driver, through CallNative) share it.
bool Run(CBaseFunction* fn, Handle<IScriptable>& self, const Value& aArgs, std::vector<std::unique_ptr<Slot>>& slots,
         std::vector<bool>& wanted, std::unique_ptr<Slot>& ret, std::string& aError)
{
    const Value* args = &aArgs;
    if (!fn->flags.isStatic && !self)
    {
        aError = Str(fn->fullName) + " is a method: call it on an object";
        return false;
    }

    wanted.assign(fn->params.Size(), false); // parameters asked for with {"$out":true}
    StackArgs_t stack;
    for (uint32_t k = 0; k < fn->params.Size(); ++k)
    {
        const CProperty* p = fn->params[k];
        auto slot = std::make_unique<Slot>(p->type);
        const Value* arg = k < args->items.size() ? &args->items[k] : nullptr;
        const Value* outFlag = arg ? arg->Get("$out") : nullptr;
        const Value* nullFlag = arg ? arg->Get("$null") : nullptr;
        const Kind kind = p->type->GetType();
        const bool asOut = outFlag && outFlag->kind == Value::Kind::Bool && outFlag->boolean;
        if (kind == Kind::ScriptReference)
        {
            // script_ref<T>: the game reads, and may change, a T it is pointed at. The T lives in
            // the slot beside the reference, filled from the argument, as the game's scripts do.
            const auto* refType = static_cast<const CRTTIScriptReferenceType*>(p->type);
            slot->inner = std::make_unique<Slot>(refType->innerType);
            const bool none = asOut || (nullFlag && nullFlag->kind == Value::Kind::Bool && nullFlag->boolean);
            if (arg && !arg->IsNull() && !none && !FromJson(refType->innerType, slot->inner->mem, *arg, aError, 0))
            {
                aError = "argument " + std::to_string(k + 1) + " (" + Str(p->name) + ", " + TypeName(p->type) +
                         "): " + aError;
                return false;
            }
            auto* ref = static_cast<ScriptRef<void>*>(slot->mem);
            ref->innerType = refType->innerType;
            ref->ref = slot->inner->mem;
            ref->hash = refType->innerType->GetName();
            wanted[k] = asOut;
        }
        else if (asOut)
        {
            wanted[k] = true;
        }
        else if (nullFlag && nullFlag->kind == Value::Kind::Bool && nullFlag->boolean)
        {
            // {"$null": true}: an empty value, on purpose
        }
        else if (arg && arg->IsNull() && (kind == Kind::Handle || kind == Kind::WeakHandle) && !p->flags.isOptional)
        {
            // Many game functions use an object parameter without checking it, and an empty
            // one crashed the game (#18). Only parameters the game marks optional take null.
            aError = "argument " + std::to_string(k + 1) + " (" + Str(p->name) + ", " + TypeName(p->type) +
                     ") is an object the game may use without checking, so null can crash the game: pass a "
                     "reference, or {\"$null\": true} to pass none on purpose";
            return false;
        }
        else if (arg && !arg->IsNull())
        {
            if (!FromJson(p->type, slot->mem, args->items[k], aError, 0))
            {
                aError = "argument " + std::to_string(k + 1) + " (" + Str(p->name) + ", " + TypeName(p->type) +
                         "): " + aError;
                return false;
            }
        }
        stack.emplace_back(p->type, slot->mem);
        slots.push_back(std::move(slot));
    }

    if (fn->returnType)
        ret = std::make_unique<Slot>(fn->returnType->type);

    unsigned long code = 0;
    // A static script function (not a native one) runs in a context of REDnode's own (#85).
    void* instance = self ? self.GetPtr() : (fn->flags.isStatic && !fn->flags.isNative ? StaticContext() : nullptr);
    if (!SafeExecute(instance, fn, ret ? ret->mem : nullptr, &stack, &code))
    {
        if (code)
        {
            char buf[160];
            std::snprintf(buf, sizeof(buf), "%s crashed inside the game (0x%08lX); the game may be unstable now",
                          Str(fn->fullName).c_str(), code);
            Log("Overlay: rtti.call: %s", buf);
            aError = buf;
        }
        else
        {
            aError = Str(fn->fullName) + " failed";
        }
        return false;
    }
    return true;
}

// Converts the arguments, runs the function on the game thread and converts its answer.
std::string Invoke(CBaseFunction* fn, Handle<IScriptable>& self, const Value& aArgs, std::string& aError)
{
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, self, aArgs, slots, wanted, ret, aError))
        return {};

    g_keepFresh = true;
    std::string result;
    if (ret)
        ToJson(ret->type, ret->mem, result, 0);
    else
        result = "null";

    bool hasOut = false;
    std::string out = "{";
    for (uint32_t k = 0; k < fn->params.Size(); ++k)
    {
        const CProperty* p = fn->params[k];
        if (!p->flags.isOut && !wanted[k])
            continue;
        out += hasOut ? "," : "";
        hasOut = true;
        out += JsonString(Str(p->name)) + ":";
        ToJson(p->type, slots[k]->mem, out, 0);
    }
    out += "}";
    g_keepFresh = false;
    return hasOut ? "{\"result\":" + result + ",\"out\":" + out + "}" : result;
}

std::string Get(const Value& aParams, std::string& aError)
{
    const Value* self = aParams.Get("self");
    const Value* prop = aParams.Get("prop");
    if (!self || !prop || prop->kind != Value::Kind::String)
    {
        aError = "self and prop are required";
        return {};
    }
    Handle<IScriptable> obj = FromRef(*self, aError);
    if (!obj)
        return {};
    const CProperty* p = FindProperty(obj->GetType(), prop->text);
    if (!p)
    {
        aError = Str(obj->GetType()->GetName()) + " has no property \"" + prop->text + "\"";
        return {};
    }
    std::string result;
    ToJson(p->type, p->GetValuePtr<void>(obj.GetPtr()), result, 0);
    return result;
}

// Sets properties from a JSON object, as rtti.new's props and rtti.set do.
bool SetProps(const CClass* aClass, void* aInstance, const Value& aProps, std::string& aError)
{
    if (aProps.IsNull())
        return true;
    if (aProps.kind != Value::Kind::Object)
    {
        aError = "props must be an object of property names and values";
        return false;
    }
    for (const auto& [key, v] : aProps.fields)
    {
        const CProperty* p = FindProperty(aClass, key);
        if (!p)
        {
            aError = Str(aClass->GetName()) + " has no property \"" + key + "\"";
            return false;
        }
        // A script class keeps its own fields in a value holder beside the object, not
        // at their offset in it: GetValuePtr finds them, as rtti.get and rtti.set do.
        // Written at the raw offset, a script field overwrote the object's vtable (0.27.0).
        void* field = IsScriptable(aClass) ? p->GetValuePtr<void>(aInstance)
                                           : static_cast<uint8_t*>(aInstance) + p->valueOffset;
        if (!FromJson(p->type, field, v, aError, 0))
        {
            aError = key + " (" + TypeName(p->type) + "): " + aError;
            return false;
        }
    }
    return true;
}

std::string New(const Value& aParams, std::string& aError)
{
    const Value* name = aParams.Get("class");
    if (!name || name->kind != Value::Kind::String || name->text.empty())
    {
        aError = "class is required: the class to build, such as entMeshComponent";
        return {};
    }
    CClass* cls = FindClass(name->text);
    if (!cls)
    {
        aError = "no game class \"" + name->text + "\"";
        return {};
    }
    if (cls->flags.isAbstract)
    {
        aError = name->text + " is abstract: build one of the classes based on it";
        return {};
    }
    static const Value none{};
    const Value* props = aParams.Get("props");
    if (!props)
        props = &none;

    if (!IsScriptable(cls))
    {
        // A struct, or a class under ISerializable that no reference can name: built, filled and
        // returned by value. The class gets its "$type", so a handle field takes it back.
        Slot slot(cls);
        if (!SetProps(cls, slot.mem, *props, aError))
            return {};
        std::string result;
        ToJson(cls, slot.mem, result, 0);
        if (IsSerializableOnly(cls) && result.size() >= 2 && result[0] == '{')
            result.insert(1, "\"$type\":" + JsonString(Str(cls->GetName())) + (result.size() > 2 && result[1] != '}' ? "," : ""));
        return result;
    }

    auto* raw = static_cast<IScriptable*>(cls->CreateInstance(true));
    if (!raw)
    {
        aError = "the game could not build a " + name->text;
        return {};
    }
    Handle<IScriptable> obj(raw);
    if (!SetProps(cls, raw, *props, aError))
        return {};
    // Nothing in the game holds the new object yet: its reference keeps it alive
    // until released, or until a save loads.
    return "{\"$ref\":" + std::to_string(RefFor(obj, true)) + ",\"$type\":" + JsonString(Str(cls->GetName())) + "}";
}

std::string Set(const Value& aParams, std::string& aError)
{
    const Value* self = aParams.Get("self");
    const Value* prop = aParams.Get("prop");
    const Value* value = aParams.Get("value");
    if (!self || !prop || prop->kind != Value::Kind::String || !value)
    {
        aError = "self, prop and value are required";
        return {};
    }
    Handle<IScriptable> obj = FromRef(*self, aError);
    if (!obj)
        return {};
    const CProperty* p = FindProperty(obj->GetType(), prop->text);
    if (!p)
    {
        aError = Str(obj->GetType()->GetName()) + " has no property \"" + prop->text + "\"";
        return {};
    }
    if (!FromJson(p->type, p->GetValuePtr<void>(obj.GetPtr()), *value, aError, 0))
    {
        aError = prop->text + " (" + TypeName(p->type) + "): " + aError;
        return {};
    }
    return "null";
}

std::string Release(const Value& aParams)
{
    if (const Value* refs = aParams.Get("refs"); refs && refs->kind == Value::Kind::Array)
    {
        for (const Value& r : refs->items)
        {
            auto it = g_refs.find(uint32_t(r.number));
            if (it == g_refs.end() || --it->second.count > 0)
                continue;
            for (auto id = g_refIds.begin(); id != g_refIds.end(); ++id)
            {
                if (id->second == it->first)
                {
                    g_refIds.erase(id);
                    break;
                }
            }
            g_refs.erase(it);
        }
    }
    return "{\"refs\":" + std::to_string(g_refs.size()) + "}";
}
// ---------- TweakDB ----------

bool TweakId(const Value& aParams, const char* aKey, TweakDBID& aOut, std::string& aError)
{
    const Value* v = aParams.Get(aKey);
    if (!v || v->kind != Value::Kind::String || v->text.empty())
    {
        aError = std::string("needs params.") + aKey + ", a TweakDB path such as \"Items.money\" or \"0x...\"";
        return false;
    }
    static const rtti::IType* idType = CRTTISystem::Get()->GetType("TweakDBID");
    return FromJson(idType, &aOut, *v, aError, 0);
}

TweakDB* Database(std::string& aError)
{
    TweakDB* db = TweakDB::Get();
    if (!db)
        aError = "TweakDB is not loaded yet";
    return db;
}

std::string TweakGet(const Value& aParams, std::string& aError)
{
    TweakDBID id;
    if (!TweakId(aParams, "path", id, aError))
        return {};
    TweakDB* db = Database(aError);
    if (!db)
        return {};
    // GetFlatValue takes the database's lock itself. The value is read at once, on the game
    // thread, before anything can grow the flat buffer.
    TweakDB::FlatValue* flat = db->GetFlatValue(id);
    if (!flat)
        return "null";
    const CStackType value = flat->GetValue();
    std::string out = "{\"type\":" + JsonString(TypeName(value.type)) + ",\"value\":";
    ToJson(value.type, value.value, out, 0);
    return out + "}";
}

std::string TweakRecord(const Value& aParams, std::string& aError)
{
    TweakDBID id;
    if (!TweakId(aParams, "path", id, aError))
        return {};
    TweakDB* db = Database(aError);
    if (!db)
        return {};
    Handle<IScriptable> record;
    if (!db->TryGetRecord(id, record) || !record)
        return "null";
    std::string out;
    HandleToJson(record, out);
    return out;
}

// A record type by its native name, its script name, or the short name between them.
const rtti::IType* RecordType(const std::string& aName)
{
    auto* rtti = CRTTISystem::Get();
    for (const std::string& name : {aName, "gamedata" + aName, "gamedata" + aName + "_Record"})
    {
        if (const rtti::IType* t = rtti->GetType(CName(name.c_str())))
            return t;
        if (const rtti::IType* t = rtti->GetClassByScriptName(CName(name.c_str())))
            return t;
    }
    return nullptr;
}

std::string TweakRecords(const Value& aParams, std::string& aError)
{
    const Value* typeName = aParams.Get("type");
    if (!typeName || typeName->kind != Value::Kind::String)
    {
        aError = "needs params.type, a record type such as \"gamedataVehicle_Record\" or \"Vehicle\"";
        return {};
    }
    const rtti::IType* type = RecordType(typeName->text);
    if (!type)
    {
        aError = "No record type \"" + typeName->text + "\"";
        return {};
    }
    TweakDB* db = Database(aError);
    if (!db)
        return {};
    DynArray<Handle<IScriptable>> records;
    db->TryGetRecordsByType(const_cast<rtti::IType*>(type), records);
    std::string out = "{\"type\":" + JsonString(TypeName(type)) + ",\"ids\":[";
    bool first = true;
    for (const auto& r : records)
    {
        if (!r)
            continue;
        char buf[24];
        std::snprintf(buf, sizeof(buf), "\"0x%016llX\"",
                      static_cast<unsigned long long>(static_cast<const TweakDBRecord*>(r.GetPtr())->recordID.value));
        if (!first)
            out += ',';
        out += buf;
        first = false;
    }
    return out + "]}";
}
// ---------- TweakDB writes, through TweakXL ----------
//
//   tweakdb.set     {"path":"Items.X.magazineCapacity","value":60}   the flat's own type is kept; a new
//                   flat needs "type", such as "Int32" or "array:CName". Then the record is updated.
//   tweakdb.clone   {"path":"Items.MyGun","base":"Items.Preset_Lexington_Default"}
//   tweakdb.create  {"path":"Items.MyThing","type":"gamedataItem_Record"}
//   tweakdb.update  {"path":"Items.MyGun"}   applies changed flats to the record
// Each answers true or false, as TweakXL does. Without TweakXL they fail and say so.

Value Text(std::string aText)
{
    Value v;
    v.kind = Value::Kind::String;
    v.text = std::move(aText);
    return v;
}

// TweakXL's native TweakDBManager function with this name whose first parameter is a
// TweakDBID (its script overloads take a CName instead).
CBaseFunction* TweakXL(const char* aName, std::string& aError)
{
    CClass* manager = FindClass("TweakDBManager");
    if (!manager)
    {
        aError = "Changing TweakDB needs TweakXL, which is not installed";
        return nullptr;
    }
    for (auto* f : manager->staticFuncs)
    {
        if (Str(f->shortName) == aName && f->params.Size() > 0 && TypeName(f->params[0]->type) == "TweakDBID")
            return f;
    }
    aError = std::string("TweakXL has no TweakDBManager.") + aName + " taking a TweakDBID";
    return nullptr;
}

std::string RunTweakXL(const char* aName, std::vector<Value> aArgs, std::string& aError)
{
    CBaseFunction* fn = TweakXL(aName, aError);
    if (!fn)
        return {};
    Value args;
    args.kind = Value::Kind::Array;
    args.items = std::move(aArgs);
    Handle<IScriptable> none;
    return Invoke(fn, none, args, aError);
}

const Value* Required(const Value& aParams, const char* aKey, std::string& aError)
{
    const Value* v = aParams.Get(aKey);
    if (!v || v->kind != Value::Kind::String || v->text.empty())
    {
        aError = std::string("needs params.") + aKey;
        return nullptr;
    }
    return v;
}

std::string TweakSet(const Value& aParams, std::string& aError)
{
    const Value* path = Required(aParams, "path", aError);
    const Value* value = aParams.Get("value");
    if (!path || !value)
    {
        if (!value)
            aError = "needs params.value";
        return {};
    }
    // The type: given, or the flat's own.
    std::string type;
    if (const Value* t = aParams.Get("type"); t && t->kind == Value::Kind::String)
        type = t->text;
    TweakDBID id;
    if (!TweakId(aParams, "path", id, aError))
        return {};
    if (type.empty())
    {
        TweakDB* db = Database(aError);
        if (!db)
            return {};
        TweakDB::FlatValue* flat = db->GetFlatValue(id);
        if (!flat)
        {
            aError = "No flat \"" + path->text + "\" yet: give its type, such as \"Int32\"";
            return {};
        }
        type = TypeName(flat->GetValue().type);
    }
    Value variant;
    variant.kind = Value::Kind::Object;
    variant.fields.emplace_back("$type", Text(type));
    variant.fields.emplace_back("value", *value);
    std::string ok = RunTweakXL("SetFlat", {*path, variant}, aError);
    if (!aError.empty() || ok != "true")
        return ok;
    // Apply it to the record: the path up to its last dot.
    const auto dot = path->text.rfind('.');
    if (dot != std::string::npos && !path->text.starts_with("0x"))
        RunTweakXL("UpdateRecord", {Text(path->text.substr(0, dot))}, aError);
    aError.clear(); // a flat outside any record has nothing to update
    return ok;
}

std::string TweakClone(const Value& aParams, std::string& aError)
{
    const Value* path = Required(aParams, "path", aError);
    const Value* base = path ? Required(aParams, "base", aError) : nullptr;
    if (!path || !base)
        return {};
    return RunTweakXL("CloneRecord", {*path, *base}, aError);
}

std::string TweakCreate(const Value& aParams, std::string& aError)
{
    const Value* path = Required(aParams, "path", aError);
    const Value* type = path ? Required(aParams, "type", aError) : nullptr;
    if (!path || !type)
        return {};
    const rtti::IType* recordType = RecordType(type->text);
    if (!recordType)
    {
        aError = "No record type \"" + type->text + "\"";
        return {};
    }
    return RunTweakXL("CreateRecord", {*path, Text(TypeName(recordType))}, aError);
}

std::string TweakUpdate(const Value& aParams, std::string& aError)
{
    const Value* path = Required(aParams, "path", aError);
    if (!path)
        return {};
    return RunTweakXL("UpdateRecord", {*path}, aError);
}
} // namespace

// The function a native caller names, found once and remembered: the driver calls the same
// few functions every frame (I2c's bindings), and finding them by name each time cost most of
// a call. By the class (the object's, or the named one) and the name and the argument count.
std::unordered_map<std::string, CBaseFunction*>& g_nativeFns = *new std::unordered_map<std::string, CBaseFunction*>();

CBaseFunction* FindNative(Handle<IScriptable>& aSelf, const char* aClass, const std::string& aFn, size_t aArgs,
                          std::string& aError)
{
    char owner[32];
    std::snprintf(owner, sizeof(owner), "%p", aSelf ? static_cast<const void*>(aSelf->GetType()) : nullptr);
    const std::string key = std::string(owner) + "\n" + (aClass ? aClass : "") + "\n" + aFn + "\n" + std::to_string(aArgs);
    if (auto it = g_nativeFns.find(key); it != g_nativeFns.end())
        return it->second;
    CBaseFunction* fn = nullptr;
    if (aSelf)
    {
        // The most derived class that has the name wins, as in rtti.call.
        std::vector<CBaseFunction*> candidates;
        for (const CClass* c = aSelf->GetType(); c && candidates.empty(); c = c->parent)
        {
            for (auto* f : c->funcs)
            {
                if (Matches(f, aFn))
                    candidates.push_back(f);
            }
        }
        if (candidates.empty())
        {
            aError = Str(aSelf->GetType()->GetName()) + " has no method \"" + aFn + "\"";
            return nullptr;
        }
        fn = Pick(candidates, aArgs, aFn, aError);
    }
    else
    {
        Value params;
        params.kind = Value::Kind::Object;
        if (aClass)
            params.fields.emplace_back("class", Text(aClass));
        params.fields.emplace_back("fn", Text(aFn));
        Handle<IScriptable> none;
        fn = Resolve(params, none, aArgs, aError);
    }
    if (fn)
        g_nativeFns[key] = fn;
    return fn;
}

bool CallNative(Handle<IScriptable>& aSelf, const char* aClass, const std::string& aFn, const json::Value& aArgs,
                Handle<IScriptable>* aObject, std::string& aError)
{
    CBaseFunction* fn = FindNative(aSelf, aClass, aFn, aArgs.items.size(), aError);
    if (!fn)
        return false;

    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, aSelf, aArgs, slots, wanted, ret, aError))
        return false;
    if (aObject)
    {
        *aObject = {};
        if (ret && ret->type->GetType() == Kind::Handle)
            *aObject = *static_cast<Handle<IScriptable>*>(ret->mem);
        else if (ret && ret->type->GetType() == Kind::WeakHandle)
            *aObject = static_cast<WeakHandle<IScriptable>*>(ret->mem)->Lock();
    }
    return true;
}

bool CallNativeValue(Handle<IScriptable>& aSelf, const char* aClass, const std::string& aFn, const json::Value& aArgs,
                     json::Value& aOut, std::string& aError)
{
    CBaseFunction* fn = FindNative(aSelf, aClass, aFn, aArgs.items.size(), aError);
    if (!fn)
        return false;
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, aSelf, aArgs, slots, wanted, ret, aError))
        return false;
    aOut = Value{};
    if (!ret)
        return true;
    // Plain values only (numbers, structs, names): an object answer would be handed a reference.
    const auto kind = ret->type->GetType();
    if (kind == Kind::Handle || kind == Kind::WeakHandle)
    {
        aError = Str(fn->fullName) + " answers an object: use CallNative";
        return false;
    }
    // Objects inside the answer (an array of handles) that only the answer holds are kept by
    // their reference, as rtti.call does, or they are freed with it: Codeware's GetLayers makes
    // its inkLayerWrappers anew each call (UT2's retest found 0 layers). The caller drops them
    // with DropRefArg.
    std::string json;
    g_keepFresh = true;
    ToJson(ret->type, ret->mem, json, 0);
    g_keepFresh = false;
    return json::Parse(json, aOut, aError);
}

json::Value RefArg(const Handle<IScriptable>& aObject)
{
    Value ref;
    ref.kind = Value::Kind::Object;
    Value id;
    id.kind = Value::Kind::Number;
    id.number = double(RefFor(aObject));
    ref.fields.emplace_back("$ref", std::move(id));
    return ref;
}

void DropRefArg(const json::Value& aRef)
{
    const Value* id = aRef.Get("$ref");
    if (!id)
        return;
    auto it = g_refs.find(uint32_t(id->number));
    if (it != g_refs.end() && --it->second.count == 0)
        g_refs.erase(it); // g_refIds is pruned with the rest
}

Handle<IScriptable> RefObject(const json::Value& aRef)
{
    std::string error;
    return aRef.kind == Value::Kind::Object ? FromRef(aRef, error) : Handle<IScriptable>{};
}

std::string PropertiesJson(const Handle<IScriptable>& aObject)
{
    if (!aObject)
        return "null";
    std::vector<const CClass*> chain;
    for (const CClass* c = aObject->GetType(); c; c = c->parent)
        chain.push_back(c);
    std::string out = "{";
    bool first = true;
    g_handleNames = true;
    for (auto it = chain.rbegin(); it != chain.rend(); ++it)
    {
        for (const CProperty* p : (*it)->props)
        {
            out += first ? "" : ",";
            first = false;
            out += JsonString(Str(p->name)) + ":";
            ToJson(p->type, p->GetValuePtr<void>(aObject.GetPtr()), out, 0);
        }
    }
    g_handleNames = false;
    return out + "}";
}

std::string PropertiesJson(const Handle<IScriptable>& aObject, const std::vector<const char*>& aNames)
{
    if (!aObject)
        return "null";
    std::string out = "{";
    bool first = true;
    g_handleNames = true;
    for (const char* name : aNames)
    {
        const CName wanted(name);
        for (const CClass* c = aObject->GetType(); c; c = c->parent)
        {
            const CProperty* found = nullptr;
            for (const CProperty* p : c->props)
            {
                if (p->name == wanted)
                {
                    found = p;
                    break;
                }
            }
            if (!found)
                continue;
            out += first ? "" : ",";
            first = false;
            out += JsonString(name) + ":";
            ToJson(found->type, found->GetValuePtr<void>(aObject.GetPtr()), out, 0);
            break;
        }
    }
    g_handleNames = false;
    return out + "}";
}

// ---------- the world near V (H2c-b) ----------
//   world.near   {"radius":15, "files":false, "hashes":["0x...", ...]}
//                -> {"looked":N, "ms":t, "entities":[{"entity":{"$ref":n, "$type":"..."}, "type":"...",
//                    "id":"...", "distance":d, "appearance":"...", "files":["0x...", ...]}]}
//                Every entity the game has attached within the radius of V, nearest first, V left
//                out. With files (or hashes), each one's files as world.files reads them; with
//                hashes, only the entities that name one of them, and "matches" lists which.
//   world.files  {"self":{"$ref":n}} or {"id":"<entity id hash>"}
//                -> {"template":"0x...", "components":n, "files":["0x...", ...]}
//                The entity's template and every resource its components name directly (meshes,
//                graphs, appearance resources), as path hashes. Needs Codeware (GetComponents,
//                GetTemplatePath); through api the same read took about 130 calls an NPC (H2c-a).
namespace
{
Value NullArgs(size_t aCount)
{
    Value args;
    args.kind = Value::Kind::Array;
    args.items.resize(aCount); // null: a game instance parameter is filled by the slot itself
    return args;
}

// Runs a function with no arguments (or only a game instance) and keeps its answer in aRet.
bool RunPlain(Handle<IScriptable>& aSelf, const char* aClass, const char* aFn, size_t aArgs,
              std::unique_ptr<Slot>& aRet, std::string& aError)
{
    CBaseFunction* fn = FindNative(aSelf, aClass, aFn, aArgs, aError);
    if (!fn)
        return false;
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    return Run(fn, aSelf, NullArgs(aArgs), slots, wanted, aRet, aError) && aRet;
}

std::string Hex(uint64_t aHash)
{
    char buf[24];
    std::snprintf(buf, sizeof(buf), "0x%016llX", static_cast<unsigned long long>(aHash));
    return buf;
}

// The resource hashes an object names in its own properties (not inside structs or arrays).
void ResourcesOf(const Handle<IScriptable>& aObject, std::vector<uint64_t>& aOut)
{
    for (const CClass* c = aObject->GetType(); c; c = c->parent)
    {
        for (const CProperty* p : c->props)
        {
            const void* mem = reinterpret_cast<const uint8_t*>(aObject.GetPtr()) + p->valueOffset;
            const auto kind = p->type->GetType();
            uint64_t hash = 0;
            if (kind == Kind::ResourceReference || kind == Kind::ResourceAsyncReference)
                hash = static_cast<const ResourcePath*>(mem)->hash;
            else if (kind == Kind::Class)
            {
                if (const CProperty* res = ResRefResource(static_cast<const CClass*>(p->type)))
                    hash = reinterpret_cast<const ResourcePath*>(static_cast<const uint8_t*>(mem) + res->valueOffset)->hash;
            }
            if (hash && std::find(aOut.begin(), aOut.end(), hash) == aOut.end())
                aOut.push_back(hash);
        }
    }
}

struct EntityFiles
{
    uint64_t templ = 0;
    uint32_t components = 0;
    std::vector<uint64_t> files; // the template first, when known
};

bool FilesOf(Handle<IScriptable>& aEntity, EntityFiles& aOut, std::string& aError)
{
    std::unique_ptr<Slot> ret;
    std::string ignored;
    if (RunPlain(aEntity, nullptr, "GetTemplatePath", 0, ret, ignored)) // Codeware; optional
    {
        const auto* cls = ret->type->GetType() == Kind::Class ? static_cast<const CClass*>(ret->type) : nullptr;
        if (const CProperty* res = ResRefResource(cls))
            aOut.templ = reinterpret_cast<const ResourcePath*>(static_cast<const uint8_t*>(ret->mem) + res->valueOffset)->hash;
        else if (ret->type->GetType() == Kind::ResourceAsyncReference || ret->type->GetType() == Kind::ResourceReference)
            aOut.templ = static_cast<const ResourcePath*>(ret->mem)->hash;
        if (aOut.templ)
            aOut.files.push_back(aOut.templ);
    }
    ret.reset();
    if (!RunPlain(aEntity, nullptr, "GetComponents", 0, ret, aError)) // Codeware
    {
        aError = "reading an entity's components needs Codeware: " + aError;
        return false;
    }
    const auto kind = ret->type->GetType();
    if (kind != Kind::Array && kind != Kind::NativeArray)
    {
        aError = "GetComponents answered " + TypeName(ret->type);
        return false;
    }
    const auto* arr = static_cast<const CRTTIBaseArrayType*>(ret->type);
    const auto inner = arr->GetInnerType()->GetType();
    const uint32_t n = arr->GetLength(ret->mem);
    for (uint32_t k = 0; k < n; ++k)
    {
        void* el = arr->GetElement(ret->mem, k);
        Handle<IScriptable> component = inner == Kind::Handle ? *static_cast<Handle<IScriptable>*>(el)
                                        : inner == Kind::WeakHandle ? static_cast<WeakHandle<IScriptable>*>(el)->Lock()
                                                                    : Handle<IScriptable>{};
        if (!component)
            continue;
        aOut.components += 1;
        ResourcesOf(component, aOut.files);
    }
    return true;
}

void FilesJson(const std::vector<uint64_t>& aFiles, std::string& aOut)
{
    aOut += "[";
    for (size_t k = 0; k < aFiles.size(); ++k)
        aOut += (k ? ",\"" : "\"") + Hex(aFiles[k]) + "\"";
    aOut += "]";
}

bool HashList(const Value* aList, std::vector<uint64_t>& aOut, std::string& aError)
{
    if (!aList || aList->IsNull())
        return true;
    if (aList->kind != Value::Kind::Array)
    {
        aError = "hashes must be an array of path hashes or depot paths";
        return false;
    }
    for (const Value& v : aList->items)
    {
        if (v.kind == Value::Kind::String)
            aOut.push_back(ResourceHash(v.text));
        else if (v.kind == Value::Kind::Number)
            aOut.push_back(uint64_t(v.number));
    }
    return true;
}

std::string WorldFiles(const Value& aParams, std::string& aError)
{
    const Value* self = aParams.Get("self");
    const Value* id = aParams.Get("id");
    Handle<IScriptable> entity;
    if (self)
    {
        entity = FromRef(*self, aError);
    }
    else if (id && (id->kind == Value::Kind::String || id->kind == Value::Kind::Number))
    {
        // By entity id: FindEntityByID(game, {hash}).
        Value hash;
        hash.kind = Value::Kind::Object;
        hash.fields.emplace_back("hash", id->kind == Value::Kind::String ? Text(id->text) : *id);
        Value args = NullArgs(1);
        args.items.push_back(std::move(hash));
        Handle<IScriptable> none;
        if (CallNative(none, "ScriptGameInstance", "FindEntityByID", args, &entity, aError) && !entity)
            aError = "no entity with that id is in the world";
    }
    else
    {
        aError = "self (an entity) or id (an entity id hash) is required";
    }
    if (!entity)
        return {};
    EntityFiles files;
    if (!FilesOf(entity, files, aError))
        return {};
    std::string out = "{\"template\":" + (files.templ ? "\"" + Hex(files.templ) + "\"" : std::string("null")) +
                      ",\"components\":" + std::to_string(files.components) + ",\"files\":";
    FilesJson(files.files, out);
    return out + "}";
}

// #62: the live pose of an entity's animated components (bones.cpp reads it).
//   world.bones {"self":{"$ref":n}} or {"id":"<entity id hash>"},
//               "components":["root","deformations"]?, "bones":["Hips", ...]?, "space":"local"|"model"|"both",
//               "bind":false
//     -> {"ms":t, "components":[{"name","rig":"0x...", "object","lod","rigs","count","bones":[...]}
//                               | {"name","rig","sameAs":"<component that read the same animated object>"}
//                               | {"name","rig","error"}]}
Handle<IScriptable> EntityOf(const Value& aParams, std::string& aError)
{
    const Value* self = aParams.Get("self");
    const Value* id = aParams.Get("id");
    Handle<IScriptable> entity;
    if (self)
        return FromRef(*self, aError);
    if (id && (id->kind == Value::Kind::String || id->kind == Value::Kind::Number))
    {
        Value hash;
        hash.kind = Value::Kind::Object;
        hash.fields.emplace_back("hash", id->kind == Value::Kind::String ? Text(id->text) : *id);
        Value args = NullArgs(1);
        args.items.push_back(std::move(hash));
        Handle<IScriptable> none;
        if (CallNative(none, "ScriptGameInstance", "FindEntityByID", args, &entity, aError) && !entity)
            aError = "no entity with that id is in the world";
        return entity;
    }
    aError = "self (an entity) or id (an entity id hash) is required";
    return {};
}

bool NameList(const Value* aList, std::vector<uint64_t>& aOut, const char* aWhat, std::string& aError)
{
    if (!aList || aList->IsNull())
        return true;
    if (aList->kind != Value::Kind::Array)
    {
        aError = std::string(aWhat) + " must be an array of names";
        return false;
    }
    for (const Value& v : aList->items)
    {
        if (v.kind != Value::Kind::String)
        {
            aError = std::string(aWhat) + " must be an array of names";
            return false;
        }
        aOut.push_back(CName(v.text.c_str()).hash);
    }
    return true;
}

std::string WorldBones(const Value& aParams, std::string& aError)
{
    const auto started = std::chrono::steady_clock::now();
    {
        uint32_t q = 0, c = 0;
        double m = 0;
        TakeBonesQueryStats(q, c, m); // counts from an earlier call that stopped early
    }
    BonesWanted wanted;
    const Value* space = aParams.Get("space");
    const std::string spaceText = space && space->kind == Value::Kind::String ? space->text : "local";
    if (spaceText != "local" && spaceText != "model" && spaceText != "both")
    {
        aError = "space must be \"local\", \"model\" or \"both\"";
        return {};
    }
    wanted.local = spaceText != "model";
    wanted.model = spaceText != "local";
    const Value* bind = aParams.Get("bind");
    wanted.bind = bind && bind->kind == Value::Kind::Bool && bind->boolean;
    std::vector<uint64_t> only;
    if (!NameList(aParams.Get("bones"), wanted.names, "bones", aError) ||
        !NameList(aParams.Get("components"), only, "components", aError))
        return {};

    Handle<IScriptable> entity = EntityOf(aParams, aError);
    if (!entity)
        return {};
    std::unique_ptr<Slot> ret;
    if (!RunPlain(entity, nullptr, "GetComponents", 0, ret, aError)) // Codeware
    {
        aError = "reading an entity's components needs Codeware: " + aError;
        return {};
    }
    const auto kind = ret->type->GetType();
    if (kind != Kind::Array && kind != Kind::NativeArray)
    {
        aError = "GetComponents answered " + TypeName(ret->type);
        return {};
    }
    CClass* animated = CRTTISystem::Get()->GetClass("entAnimatedComponent");
    if (!animated)
    {
        aError = "the game has no entAnimatedComponent class";
        return {};
    }
    const auto* arr = static_cast<const CRTTIBaseArrayType*>(ret->type);
    const auto inner = arr->GetInnerType()->GetType();
    const uint32_t n = arr->GetLength(ret->mem);
    std::string out = "{\"components\":[";
    int found = 0;
    std::vector<std::string> readBy; // the component that read each object in wanted.skip
    for (uint32_t k = 0; k < n; ++k)
    {
        void* el = arr->GetElement(ret->mem, k);
        Handle<IScriptable> component = inner == Kind::Handle ? *static_cast<Handle<IScriptable>*>(el)
                                        : inner == Kind::WeakHandle ? static_cast<WeakHandle<IScriptable>*>(el)->Lock()
                                                                    : Handle<IScriptable>{};
        if (!component || !component->GetType()->IsA(animated))
            continue;
        uint64_t name = 0, rig = 0;
        for (const CClass* c = component->GetType(); c; c = c->parent)
        {
            for (const CProperty* p : c->props)
            {
                const void* mem = reinterpret_cast<const uint8_t*>(component.GetPtr()) + p->valueOffset;
                if (p->name == CName("name") && p->type->GetType() == Kind::Name)
                    name = static_cast<const CName*>(mem)->hash;
                else if (p->name == CName("rig") && p->type->GetType() == Kind::ResourceReference)
                    rig = static_cast<const ResourcePath*>(mem)->hash;
            }
        }
        if (!only.empty() && std::find(only.begin(), only.end(), name) == only.end())
            continue;
        const char* text = CNamePool::Get(CName(name));
        out += found++ ? ",{" : "{";
        out += "\"name\":" + JsonString(text && *text ? text : "") + ",\"rig\":\"" + Hex(rig) + "\",";
        std::string fields, why;
        const void* object = nullptr;
        if (!ReadBones(component.GetPtr(), wanted, object, fields, why))
            out += "\"error\":" + JsonString(why);
        else if (fields.empty())
        {
            const auto at = std::find(wanted.skip.begin(), wanted.skip.end(), object) - wanted.skip.begin();
            out += "\"sameAs\":" + JsonString(readBy[static_cast<size_t>(at)]);
        }
        else
        {
            out += fields;
            wanted.skip.push_back(object);
            readBy.push_back(text && *text ? text : "");
        }
        out += "}";
    }
    if (!found)
    {
        aError = only.empty() ? "the entity has no animated component" : "the entity has no animated component of those names";
        return {};
    }
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    uint32_t queries = 0, cached = 0;
    double queryMs = 0;
    TakeBonesQueryStats(queries, cached, queryMs);
    char tail[160];
    std::snprintf(tail, sizeof(tail), "],\"ms\":%.2f,\"checks\":{\"queries\":%u,\"cached\":%u,\"ms\":%.2f}}", ms, queries, cached,
                  queryMs);
    return out + tail;
}

std::string WorldNear(const Value& aParams, std::string& aError)
{
    const auto started = std::chrono::steady_clock::now();
    const Value* radiusArg = aParams.Get("radius");
    const double radius = radiusArg && radiusArg->kind == Value::Kind::Number ? radiusArg->number : 15.0;
    std::vector<uint64_t> wanted;
    if (!HashList(aParams.Get("hashes"), wanted, aError))
        return {};
    const Value* filesArg = aParams.Get("files");
    const bool withFiles = !wanted.empty() || (filesArg && filesArg->kind == Value::Kind::Bool && filesArg->boolean);

    Handle<IScriptable> none;
    Handle<IScriptable> player;
    if (!CallNative(none, nullptr, "GetPlayer", NullArgs(1), &player, aError) || !player)
    {
        aError = aError.empty() ? "no player: load a save first" : aError;
        return {};
    }
    std::unique_ptr<Slot> pos;
    if (!RunPlain(player, nullptr, "GetWorldPosition", 0, pos, aError))
        return {};
    const auto* v = static_cast<const float*>(pos->mem);
    const float vx = v[0], vy = v[1], vz = v[2];

    std::unique_ptr<Slot> list;
    if (!RunPlain(none, "ScriptGameInstance", "GetEntityList", 1, list, aError))
        return {};
    const auto* arr = static_cast<const CRTTIBaseArrayType*>(list->type);
    const uint32_t n = arr->GetLength(list->mem);

    struct Found
    {
        Handle<IScriptable> entity;
        double distance;
    };
    std::vector<Found> inRange;
    for (uint32_t k = 0; k < n; ++k)
    {
        Handle<IScriptable> e = *static_cast<Handle<IScriptable>*>(arr->GetElement(list->mem, k));
        if (!e || e.GetPtr() == player.GetPtr())
            continue;
        std::unique_ptr<Slot> at;
        std::string skip;
        if (!RunPlain(e, nullptr, "GetWorldPosition", 0, at, skip))
            continue;
        const auto* p = static_cast<const float*>(at->mem);
        const double dx = p[0] - vx, dy = p[1] - vy, dz = p[2] - vz;
        const double d = std::sqrt(dx * dx + dy * dy + dz * dz);
        if (d <= radius)
            inRange.push_back({e, d});
    }
    std::sort(inRange.begin(), inRange.end(), [](const Found& a, const Found& b) { return a.distance < b.distance; });

    std::string out = "{\"looked\":" + std::to_string(n) + ",\"entities\":[";
    bool first = true;
    for (Found& f : inRange)
    {
        EntityFiles files;
        std::vector<uint64_t> matches;
        if (withFiles)
        {
            std::string skip;
            FilesOf(f.entity, files, skip);
            for (uint64_t h : files.files)
            {
                if (std::find(wanted.begin(), wanted.end(), h) != wanted.end())
                    matches.push_back(h);
            }
            if (!wanted.empty() && matches.empty())
                continue;
        }
        std::string id = "null", look = "\"\"";
        std::unique_ptr<Slot> slot;
        std::string skip;
        if (RunPlain(f.entity, nullptr, "GetEntityID", 0, slot, skip))
        {
            const CProperty* hash = FindProperty(static_cast<const CClass*>(slot->type), "hash");
            id.clear();
            if (hash)
                ToJson(hash->type, static_cast<const uint8_t*>(slot->mem) + hash->valueOffset, id, 0);
            else
                id = "null";
        }
        slot.reset();
        if (RunPlain(f.entity, nullptr, "GetCurrentAppearanceName", 0, slot, skip))
            look = JsonString(Str(*static_cast<const CName*>(slot->mem)));
        out += first ? "{\"entity\":" : ",{\"entity\":";
        first = false;
        HandleToJson(f.entity, out);
        out += ",\"type\":" + JsonString(Str(f.entity->GetType()->GetName()));
        char dist[32];
        std::snprintf(dist, sizeof(dist), "%.2f", f.distance);
        out += ",\"id\":" + id + ",\"distance\":" + dist + ",\"appearance\":" + look;
        if (withFiles)
        {
            out += ",\"components\":" + std::to_string(files.components) + ",\"files\":";
            FilesJson(files.files, out);
            if (!wanted.empty())
            {
                out += ",\"matches\":";
                FilesJson(matches, out);
            }
        }
        out += "}";
    }
    const auto ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    char tail[48];
    std::snprintf(tail, sizeof(tail), "],\"ms\":%.1f}", ms);
    return out + tail;
}

// loc.text (#26): the game's own text for each key, in its current language, through the
// game's GetLocalizedText (a script_ref<String>). A number n means "LocKey#n". The game gives
// back the key, or nothing, for a key it does not know: that is null here (unverified for
// every kind of key).
std::string LocText(const Value& aParams, std::string& aError)
{
    const Value* keys = aParams.Get("keys");
    if (!keys || keys->kind != Value::Kind::Array)
    {
        aError = "keys must be an array of strings";
        return {};
    }
    auto* fn = CRTTISystem::Get()->GetFunction("GetLocalizedText");
    if (!fn || fn->params.Size() != 1)
    {
        aError = "the game has no GetLocalizedText(script_ref<String>)";
        return {};
    }
    std::string out = "[";
    for (size_t k = 0; k < keys->items.size(); ++k)
    {
        const Value& item = keys->items[k];
        out += k ? "," : "";
        std::string key = item.kind == Value::Kind::String ? item.text
                          : item.kind == Value::Kind::Number ? "LocKey#" + item.text
                                                              : std::string();
        if (key.empty())
        {
            out += "null";
            continue;
        }
        Value args{Value::Kind::Array};
        Value v{Value::Kind::String};
        v.text = key;
        args.items.push_back(std::move(v));
        Handle<IScriptable> none;
        std::vector<std::unique_ptr<Slot>> slots;
        std::vector<bool> wanted;
        std::unique_ptr<Slot> ret;
        if (!Run(fn, none, args, slots, wanted, ret, aError))
            return {};
        const char* text = ret ? static_cast<CString*>(ret->mem)->c_str() : nullptr;
        out += (!text || !*text || key == text) ? "null" : JsonString(text);
    }
    return out + "]";
}
} // namespace

bool IsReflectMethod(const std::string& aMethod)
{
    return aMethod == "rtti.call" || aMethod == "rtti.get" || aMethod == "rtti.release" || aMethod == "rtti.new" ||
           aMethod == "rtti.set" || aMethod == "tweakdb.get" || aMethod == "tweakdb.record" ||
           aMethod == "tweakdb.records" || aMethod == "tweakdb.set" || aMethod == "tweakdb.clone" ||
           aMethod == "tweakdb.create" || aMethod == "tweakdb.update" || aMethod == "world.near" ||
           aMethod == "world.files" || aMethod == "world.ray" || aMethod == "world.bones" ||
           aMethod == "loc.text" || aMethod == "world.camera";
}

// #59, #60: a line through the world's collision.
//   world.ray {"from":[x,y,z],"to":[x,y,z],"groups":["Static"]?}
//     -> {"hit":true,"point":[x,y,z],"distance":d,"group":"Static"} | {"hit":false}
// One cast per group (default "Static"), the hit nearest "from" winning.
std::string WorldRay(const json::Value& aParams, std::string& aError)
{
    float from[3], to[3];
    auto vec = [](const json::Value* v, float* out) {
        if (!v || v->kind != json::Value::Kind::Array || v->items.size() < 3)
            return false;
        for (int i = 0; i < 3; ++i)
        {
            if (v->items[i].kind != json::Value::Kind::Number)
                return false;
            out[i] = static_cast<float>(v->items[i].number);
        }
        return true;
    };
    if (!vec(aParams.Get("from"), from) || !vec(aParams.Get("to"), to))
    {
        aError = "world.ray needs from and to, each [x, y, z]";
        return {};
    }
    std::vector<std::string> groups;
    if (!ReadGroups(aParams.Get("groups"), groups, aError))
        return {};
    if (groups.empty())
        groups.push_back("Static");
    bool hit = false;
    float point[3] = {};
    std::string group;
    if (!RaycastGroups(from, to, groups, hit, point, group))
    {
        aError = "the game's ray cast is not available (no spatial queries system: is a game loaded?)";
        return {};
    }
    if (!hit)
        return "{\"hit\":false}";
    const float dx = point[0] - from[0], dy = point[1] - from[1], dz = point[2] - from[2];
    char buf[256];
    std::snprintf(buf, sizeof(buf), "{\"hit\":true,\"point\":[%.4f,%.4f,%.4f],\"distance\":%.4f,\"group\":", point[0],
                  point[1], point[2], std::sqrt(dx * dx + dy * dy + dz * dz));
    return std::string(buf) + JsonString(group) + "}";
}

// #83: the game's camera now, as world pins read it each frame.
//   world.camera {} -> {"position":[x,y,z],"forward":[x,y,z],"fov":deg}
std::string WorldCamera(std::string& aError)
{
    pins::Camera cam;
    if (!ReadCamera(cam, aError) || !cam.valid)
    {
        if (aError.empty())
            aError = "the camera could not be read";
        return {};
    }
    float fx, fy, fz;
    pins::Forward(cam, fx, fy, fz);
    char buf[256];
    std::snprintf(buf, sizeof(buf), "{\"position\":[%.4f,%.4f,%.4f],\"forward\":[%.5f,%.5f,%.5f],\"fov\":%.3f}", cam.px, cam.py, cam.pz,
                  fx, fy, fz, cam.fovDeg);
    return buf;
}

std::string Reflect(const std::string& aMethod, const json::Value& aParams, std::string& aError)
{
    if (aMethod == "world.ray")
        return WorldRay(aParams, aError);
    if (aMethod == "world.camera")
        return WorldCamera(aError);
    if (aMethod == "rtti.call")
        return Call(aParams, aError);
    if (aMethod == "rtti.get")
        return Get(aParams, aError);
    if (aMethod == "rtti.new")
        return New(aParams, aError);
    if (aMethod == "rtti.set")
        return Set(aParams, aError);
    if (aMethod == "tweakdb.get")
        return TweakGet(aParams, aError);
    if (aMethod == "tweakdb.record")
        return TweakRecord(aParams, aError);
    if (aMethod == "tweakdb.records")
        return TweakRecords(aParams, aError);
    if (aMethod == "tweakdb.set")
        return TweakSet(aParams, aError);
    if (aMethod == "tweakdb.clone")
        return TweakClone(aParams, aError);
    if (aMethod == "tweakdb.create")
        return TweakCreate(aParams, aError);
    if (aMethod == "tweakdb.update")
        return TweakUpdate(aParams, aError);
    if (aMethod == "world.near")
        return WorldNear(aParams, aError);
    if (aMethod == "world.files")
        return WorldFiles(aParams, aError);
    if (aMethod == "world.bones")
        return WorldBones(aParams, aError);
    if (aMethod == "loc.text")
        return LocText(aParams, aError);
    return Release(aParams);
}

void ClearRefs()
{
    g_refs.clear();
    g_refIds.clear();
}

// ---- World pins (#43): the active camera, for pins.cpp, on the game thread ----

namespace
{
bool CameraSystem(Handle<IScriptable>& aOut, std::string& aError)
{
    Handle<IScriptable> none;
    if (!CallNative(none, "ScriptGameInstance", "GetCameraSystem", NullArgs(1), &aOut, aError))
        return false;
    if (!aOut)
    {
        aError = "no camera system";
        return false;
    }
    return true;
}

Value NumberValue(double aNumber)
{
    Value v;
    v.kind = Value::Kind::Number;
    v.number = aNumber;
    // A whole number written whole: the conversion of whole-number types reads the text, and
    // "2.000000" is refused (N2a's entity outline, 0.93.2; ink's driver had the same, I2c).
    const bool whole = std::floor(aNumber) == aNumber && std::fabs(aNumber) < 9.0e15;
    v.text = whole ? std::to_string(static_cast<long long>(aNumber)) : std::to_string(aNumber);
    return v;
}
} // namespace

bool ReadCamera(pins::Camera& aOut, std::string& aError)
{
    Handle<IScriptable> sys;
    if (!CameraSystem(sys, aError))
        return false;

    CBaseFunction* fn = FindNative(sys, nullptr, "GetActiveCameraWorldTransform", 1, aError);
    if (!fn)
        return false;
    Value args = NullArgs(1);
    Value out;
    out.kind = Value::Kind::Object;
    Value yes;
    yes.kind = Value::Kind::Bool;
    yes.boolean = true;
    out.fields.emplace_back("$out", yes);
    args.items[0] = out;
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, sys, args, slots, wanted, ret, aError))
        return false;
    if (slots.empty() || slots[0]->type->GetSize() < 32)
    {
        aError = "GetActiveCameraWorldTransform's transform is not 32 bytes";
        return false;
    }
    if (ret && ret->type->GetType() == Kind::Fundamental && !*static_cast<bool*>(ret->mem))
    {
        aError = "no active camera";
        return false;
    }
    // Transform: position (Vector4: X, Y, Z, W), then orientation (Quaternion: i, j, k, r).
    const auto* f = static_cast<const float*>(slots[0]->mem);
    aOut.px = f[0];
    aOut.py = f[1];
    aOut.pz = f[2];
    aOut.qi = f[4];
    aOut.qj = f[5];
    aOut.qk = f[6];
    aOut.qr = f[7];

    std::unique_ptr<Slot> fov;
    if (!RunPlain(sys, nullptr, "GetActiveCameraFOV", 0, fov, aError))
        return false;
    aOut.fovDeg = *static_cast<const float*>(fov->mem);
    std::unique_ptr<Slot> aspect;
    if (RunPlain(sys, nullptr, "GetAspectRatio", 0, aspect, aError))
        aOut.aspect = *static_cast<const float*>(aspect->mem);
    aOut.valid = aOut.fovDeg > 1 && aOut.fovDeg < 179;
    if (!aOut.valid)
        aError = "the camera's field of view reads " + std::to_string(aOut.fovDeg);
    return aOut.valid;
}

bool GameProjectPoint(float aX, float aY, float aZ, float aOut[4], std::string& aError)
{
    Handle<IScriptable> sys;
    if (!CameraSystem(sys, aError))
        return false;
    CBaseFunction* fn = FindNative(sys, nullptr, "ProjectPoint", 1, aError);
    if (!fn)
        return false;
    Value point;
    point.kind = Value::Kind::Object;
    point.fields.emplace_back("X", NumberValue(aX));
    point.fields.emplace_back("Y", NumberValue(aY));
    point.fields.emplace_back("Z", NumberValue(aZ));
    point.fields.emplace_back("W", NumberValue(1));
    Value args;
    args.kind = Value::Kind::Array;
    args.items.push_back(point);
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, sys, args, slots, wanted, ret, aError) || !ret || ret->type->GetSize() < 16)
    {
        if (aError.empty())
            aError = "ProjectPoint answered no Vector4";
        return false;
    }
    std::memcpy(aOut, ret->mem, 4 * sizeof(float));
    return true;
}

bool GameCameraForward(float aOut[3], std::string& aError)
{
    Handle<IScriptable> sys;
    if (!CameraSystem(sys, aError))
        return false;
    std::unique_ptr<Slot> ret;
    if (!RunPlain(sys, nullptr, "GetActiveCameraForward", 0, ret, aError) || ret->type->GetSize() < 16)
        return false;
    std::memcpy(aOut, ret->mem, 3 * sizeof(float));
    return true;
}

// WP2: where an entity a pin follows is now (FindEntityByID, then GetWorldPosition). False with
// the reason when it is not in the world (streamed out, or removed).
bool EntityPosition(uint64_t aHash, float aOut[3], std::string& aError)
{
    Value hash;
    hash.kind = Value::Kind::Object;
    hash.fields.emplace_back("hash", Text(std::to_string(aHash)));
    Value args = NullArgs(1);
    args.items.push_back(std::move(hash));
    Handle<IScriptable> none;
    Handle<IScriptable> entity;
    if (!CallNative(none, "ScriptGameInstance", "FindEntityByID", args, &entity, aError))
        return false;
    if (!entity)
    {
        aError = "not in the world";
        return false;
    }
    std::unique_ptr<Slot> pos;
    if (!RunPlain(entity, nullptr, "GetWorldPosition", 0, pos, aError) || pos->type->GetSize() < 12)
        return false;
    std::memcpy(aOut, pos->mem, 3 * sizeof(float));
    return true;
}

// #67 (R67-1): EntityPosition with the entity's turn too (GetWorldOrientation, a Quaternion).
bool EntityTransform(uint64_t aHash, float aPos[3], float aTurn[4], std::string& aError)
{
    Value hash;
    hash.kind = Value::Kind::Object;
    hash.fields.emplace_back("hash", Text(std::to_string(aHash)));
    Value args = NullArgs(1);
    args.items.push_back(std::move(hash));
    Handle<IScriptable> none;
    Handle<IScriptable> entity;
    if (!CallNative(none, "ScriptGameInstance", "FindEntityByID", args, &entity, aError))
        return false;
    if (!entity)
    {
        aError = "not in the world";
        return false;
    }
    std::unique_ptr<Slot> pos;
    if (!RunPlain(entity, nullptr, "GetWorldPosition", 0, pos, aError) || pos->type->GetSize() < 12)
        return false;
    std::unique_ptr<Slot> turn;
    if (!RunPlain(entity, nullptr, "GetWorldOrientation", 0, turn, aError) || turn->type->GetSize() < 16)
    {
        if (aError.empty())
            aError = "GetWorldOrientation answered no Quaternion";
        return false;
    }
    std::memcpy(aPos, pos->mem, 3 * sizeof(float));
    std::memcpy(aTurn, turn->mem, 4 * sizeof(float));
    return true;
}

// WP2: a ray cast against the world's static collision, from aFrom to aTo
// (SpatialQueriesSystem.SyncRaycastByCollisionGroup with "Static", as WP1's test tried through
// the Console). aHit says whether it hit; aPoint is where.
bool RaycastStatic(const float aFrom[3], const float aTo[3], bool& aHit, float aPoint[3], std::string& aError)
{
    return Raycast(aFrom, aTo, "Static", aHit, aPoint, aError);
}

bool ReadGroups(const json::Value* aGroups, std::vector<std::string>& aOut, std::string& aError)
{
    aOut.clear();
    if (!aGroups || aGroups->kind == json::Value::Kind::Null)
        return true;
    if (aGroups->kind != json::Value::Kind::Array)
    {
        aError = "groups must be a list of collision group names, such as [\"Static\", \"Dynamic\"]";
        return false;
    }
    std::vector<std::string> asked;
    for (const auto& item : aGroups->items)
    {
        if (item.kind != json::Value::Kind::String)
        {
            aError = "groups must be collision group names, such as \"Static\" or \"Dynamic\"";
            return false;
        }
        asked.push_back(item.text);
    }
    return raygroups::Check(asked, aOut, aError);
}

bool RaycastGroups(const float aFrom[3], const float aTo[3], const std::vector<std::string>& aGroups, bool& aHit,
                   float aPoint[3], std::string& aGroup)
{
    aHit = false;
    float best = -1;
    bool any = false;
    for (const auto& group : aGroups)
    {
        bool h = false;
        float p[3] = {};
        std::string why;
        if (!Raycast(aFrom, aTo, group.c_str(), h, p, why))
            continue;
        any = true;
        if (!h)
            continue;
        const float d2 = (p[0] - aFrom[0]) * (p[0] - aFrom[0]) + (p[1] - aFrom[1]) * (p[1] - aFrom[1]) +
                         (p[2] - aFrom[2]) * (p[2] - aFrom[2]);
        if (best < 0 || d2 < best)
        {
            best = d2;
            aHit = true;
            std::memcpy(aPoint, p, 3 * sizeof(float));
            aGroup = group;
        }
    }
    return any;
}

// #60: any collision group. A bake's solid objects (EDGEbuilder's) are in "Dynamic", which a
// "Static" cast passes through.
bool Raycast(const float aFrom[3], const float aTo[3], const char* aGroup, bool& aHit, float aPoint[3], std::string& aError)
{
    RayTrace trace;
    const bool ok = RaycastTrace(aFrom, aTo, aGroup, trace, aError);
    aHit = trace.hit;
    if (trace.hit)
        std::memcpy(aPoint, trace.point, 3 * sizeof(float));
    return ok;
}

// N2a: RaycastGroups with what the nearest hit was: its physics proxy, for PhysicsProxy_GetHitObject.
bool RaycastGroupsTrace(const float aFrom[3], const float aTo[3], const std::vector<std::string>& aGroups, RayTrace& aOut,
                        std::string& aGroup)
{
    aOut = RayTrace{};
    float best = -1;
    bool any = false;
    for (const auto& group : aGroups)
    {
        RayTrace t;
        std::string why;
        if (!RaycastTrace(aFrom, aTo, group.c_str(), t, why))
            continue;
        any = true;
        if (!t.hit)
            continue;
        const float d2 = (t.point[0] - aFrom[0]) * (t.point[0] - aFrom[0]) + (t.point[1] - aFrom[1]) * (t.point[1] - aFrom[1]) +
                         (t.point[2] - aFrom[2]) * (t.point[2] - aFrom[2]);
        if (best < 0 || d2 < best)
        {
            best = d2;
            aOut = t;
            aGroup = group;
        }
    }
    return any;
}

// The cast itself. The TraceResult is native: its position is found by name, its physics proxy
// at RED4ext.SDK's offsets (proxyID +0x48, actorIndex +0x4C, shapeIndex +0x50; 0x60 bytes).
bool RaycastTrace(const float aFrom[3], const float aTo[3], const char* aGroup, RayTrace& aOut, std::string& aError)
{
    bool& aHit = aOut.hit;
    float* aPoint = aOut.point;
    aHit = false;
    Handle<IScriptable> none;
    Handle<IScriptable> sys;
    if (!CallNative(none, "ScriptGameInstance", "GetSpatialQueriesSystem", NullArgs(1), &sys, aError))
        return false;
    if (!sys)
    {
        aError = "no spatial queries system";
        return false;
    }
    CBaseFunction* fn = FindNative(sys, nullptr, "SyncRaycastByCollisionGroup", 6, aError);
    if (!fn)
        return false;
    auto vec = [](const float* p) {
        Value v;
        v.kind = Value::Kind::Object;
        v.fields.emplace_back("X", NumberValue(p[0]));
        v.fields.emplace_back("Y", NumberValue(p[1]));
        v.fields.emplace_back("Z", NumberValue(p[2]));
        v.fields.emplace_back("W", NumberValue(1));
        return v;
    };
    Value no;
    no.kind = Value::Kind::Bool;
    no.boolean = false;
    Value yes = no;
    yes.boolean = true;
    Value out;
    out.kind = Value::Kind::Object;
    out.fields.emplace_back("$out", yes);
    Value args;
    args.kind = Value::Kind::Array;
    args.items.push_back(vec(aFrom));
    args.items.push_back(vec(aTo));
    args.items.push_back(Text(aGroup));
    args.items.push_back(out);
    args.items.push_back(no);
    args.items.push_back(no);
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, sys, args, slots, wanted, ret, aError))
        return false;
    aHit = ret && ret->type->GetType() == Kind::Fundamental && *static_cast<bool*>(ret->mem);
    if (!aHit)
        return true;
    // TraceResult's position (a Vector3), found by name, since the struct is native.
    if (slots.size() < 4 || slots[3]->type->GetType() != Kind::Class)
    {
        aError = "the ray cast gave no TraceResult";
        return false;
    }
    if (slots[3]->type->GetSize() >= 0x5C)
    {
        const auto* mem = static_cast<const uint8_t*>(slots[3]->mem);
        std::memcpy(&aOut.proxyId, mem + 0x48, 4);
        std::memcpy(&aOut.actorIndex, mem + 0x4C, 4);
        std::memcpy(&aOut.shapeIndex, mem + 0x50, 4);
    }
    for (const CClass* c = static_cast<const CClass*>(slots[3]->type); c; c = c->parent)
    {
        for (const CProperty* p : c->props)
        {
            if (Str(p->name) == "position" && p->type->GetSize() >= 12)
            {
                std::memcpy(aPoint, static_cast<const uint8_t*>(slots[3]->mem) + p->valueOffset, 3 * sizeof(float));
                return true;
            }
        }
    }
    aError = "TraceResult has no position";
    return false;
}

// ---- N2a: entities for the world node registry (#24) ----

namespace
{
Handle<IScriptable> FindEntity(uint64_t aHash, std::string& aError)
{
    Value hash;
    hash.kind = Value::Kind::Object;
    hash.fields.emplace_back("hash", Text(std::to_string(aHash)));
    Value args = NullArgs(1);
    args.items.push_back(std::move(hash));
    Handle<IScriptable> none;
    Handle<IScriptable> entity;
    if (CallNative(none, "ScriptGameInstance", "FindEntityByID", args, &entity, aError) && !entity && aError.empty())
        aError = "not in the world";
    return entity;
}

Value BoolValue(bool aOn)
{
    Value v;
    v.kind = Value::Kind::Bool;
    v.boolean = aOn;
    return v;
}
} // namespace

// The game's outline on a whole entity: an entRenderHighlightEvent queued on it (as VATS does
// through the api; RED Hot Tools' inspector too). Off is the same event with indexes 0.
bool EntityOutline(uint64_t aHash, bool aOn, uint8_t aOutline, uint8_t aFill, bool aSeeThrough, float aOpacity,
                   std::string& aError)
{
    Handle<IScriptable> entity = FindEntity(aHash, aError);
    if (!entity)
        return false;
    CClass* cls = CRTTISystem::Get()->GetClass("entRenderHighlightEvent");
    if (!cls)
    {
        aError = "the game has no entRenderHighlightEvent";
        return false;
    }
    auto* raw = static_cast<IScriptable*>(cls->CreateInstance(true));
    if (!raw)
    {
        aError = "the game could not build an entRenderHighlightEvent";
        return false;
    }
    Handle<IScriptable> evt(raw);
    Value props;
    props.kind = Value::Kind::Object;
    props.fields.emplace_back("outlineIndex", NumberValue(aOn ? aOutline : 0));
    props.fields.emplace_back("fillIndex", NumberValue(aOn ? aFill : 0));
    props.fields.emplace_back("seeThroughWalls", BoolValue(aOn && aSeeThrough));
    props.fields.emplace_back("opacity", NumberValue(aOn ? aOpacity : 0));
    if (!SetProps(cls, raw, props, aError))
        return false;
    CBaseFunction* fn = FindNative(entity, nullptr, "QueueEvent", 1, aError);
    if (!fn)
        return false;
    const uint32_t ref = RefFor(evt, true);
    Value refValue;
    refValue.kind = Value::Kind::Object;
    refValue.fields.emplace_back("$ref", NumberValue(ref));
    Value args;
    args.kind = Value::Kind::Array;
    args.items.push_back(std::move(refValue));
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    const bool ok = Run(fn, entity, args, slots, wanted, ret, aError);
    g_refs.erase(ref);
    return ok;
}

// Hides an entity's visual components, or shows them again, with entIVisualComponent's own
// TemporaryHide (Codeware's GetComponents lists them). aCount is how many it changed.
bool EntityShow(uint64_t aHash, bool aVisible, int& aCount, std::string& aError)
{
    aCount = 0;
    Handle<IScriptable> entity = FindEntity(aHash, aError);
    if (!entity)
        return false;
    std::unique_ptr<Slot> ret;
    if (!RunPlain(entity, nullptr, "GetComponents", 0, ret, aError)) // Codeware
    {
        aError = "reading an entity's components needs Codeware: " + aError;
        return false;
    }
    const auto kind = ret->type->GetType();
    if (kind != Kind::Array && kind != Kind::NativeArray)
    {
        aError = "GetComponents answered " + TypeName(ret->type);
        return false;
    }
    static CClass* const visual = CRTTISystem::Get()->GetClass("entIVisualComponent");
    const auto* arr = static_cast<const CRTTIBaseArrayType*>(ret->type);
    const auto inner = arr->GetInnerType()->GetType();
    const uint32_t n = arr->GetLength(ret->mem);
    Value args;
    args.kind = Value::Kind::Array;
    args.items.push_back(BoolValue(!aVisible));
    for (uint32_t k = 0; k < n; ++k)
    {
        void* el = arr->GetElement(ret->mem, k);
        Handle<IScriptable> component = inner == Kind::Handle ? *static_cast<Handle<IScriptable>*>(el)
                                        : inner == Kind::WeakHandle ? static_cast<WeakHandle<IScriptable>*>(el)->Lock()
                                                                    : Handle<IScriptable>{};
        if (!component || !visual || !component->GetType()->IsA(visual))
            continue;
        std::string why;
        CBaseFunction* fn = FindNative(component, nullptr, "TemporaryHide", 1, why);
        if (!fn)
            continue;
        std::vector<std::unique_ptr<Slot>> slots;
        std::vector<bool> wanted;
        std::unique_ptr<Slot> none;
        if (Run(fn, component, args, slots, wanted, none, why))
            aCount += 1;
    }
    return true;
}

// N2c (#24): a node reference resolved by the game, as quests resolve theirs: ResolveNodeRef(ref,
// the world's root). An alias such as "#q001_door_v_flat" is not the hash of its text: the game
// gave 6132383399567759307 for it, the door's global id (2026-12-13), where NodeRef's own hash of
// the name matched no node. 0 when the game does not know it.
uint64_t ResolveNodeRefHash(const std::string& aText, std::string& aError)
{
    Value root;
    root.kind = Value::Kind::Object;
    root.fields.emplace_back("hash", Text(std::to_string(NodeRef::GlobalRoot)));
    Value args;
    args.kind = Value::Kind::Array;
    args.items.push_back(Text(aText));
    args.items.push_back(std::move(root));
    Handle<IScriptable> none;
    CBaseFunction* fn = FindNative(none, nullptr, "ResolveNodeRef", 2, aError);
    if (!fn)
        return 0;
    std::vector<std::unique_ptr<Slot>> slots;
    std::vector<bool> wanted;
    std::unique_ptr<Slot> ret;
    if (!Run(fn, none, args, slots, wanted, ret, aError) || !ret || ret->type->GetSize() < 8)
        return 0;
    uint64_t hash = 0;
    std::memcpy(&hash, ret->mem, 8);
    return hash;
}

// The entity id of an engine object PhysicsProxy_GetHitObject answered, or 0 when it is no entity.
uint64_t EntityIdOf(const Handle<IScriptable>& aObject)
{
    static CClass* const entityClass = CRTTISystem::Get()->GetClass("entEntity");
    if (!aObject || !entityClass || !aObject->GetType()->IsA(entityClass))
        return 0;
    Handle<IScriptable> self = aObject;
    std::unique_ptr<Slot> id;
    std::string why;
    if (!RunPlain(self, nullptr, "GetEntityID", 0, id, why) || id->type->GetSize() < 8)
        return 0;
    uint64_t hash = 0;
    std::memcpy(&hash, id->mem, 8);
    return hash;
}
} // namespace rednode::overlay::detail
