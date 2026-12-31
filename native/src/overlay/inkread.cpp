// Reading the game's own UI (UT2, docs/ink.md "UT2: build"): what the UI Workbench's Inspect
// tab shows. On the game thread, as the ink driver. Everything here only reads, except ink.try
// (UT3b), which changes one property of a game widget and keeps the value it had, for ink.reset.
//
//   ink.layers {}
//     -> {"layers":[{"name":"inkHUDLayer","active":true,"interactive":false,"input":"...",
//          "size":[w,h],"window":"w1","children":n,
//          "entries":[{"name":"healthbar","enabled":true,"window":"w5","root":"w6",
//                      "controller":"healthbarWidgetGameController","library":"0x..."}]}]}
//     Every ink layer Codeware lists, in its order, with its window; the HUD layer also lists its
//     entries (each HUD piece the game spawned, with its own window when it has one).
//   ink.read {"id":"w12"} or {"layer":"inkHUDLayer"} or {"ref":{"$ref":n}}, "depth":99, "max":5000
//     -> {"root":{node},"nodes":N,"cut":false,"ms":t}
//     node: {"id","class","name","visible","opacity","box":[x,y,w,h],"controller","text","count",
//            "children":[node...]}; children is left out past the depth or the max (count says how many)
//   ink.inspect {"id":"w12"}
//     -> one widget in full: its class chain, path, box, controllers, where it came from (the
//        library file's hash, its layer, the HUD entry) and every property, plus "ref" for api.
//   ink.at {"x":..,"y":..}
//     -> {"hits":[{"id","class","name","box","layer","entry","depth","path"}],"looked":N,"ms":t}
//     The drawn widgets whose box holds the point, on every active layer, the smallest box first.
//   ink.read's "props":true adds each node's "drawn" size and "props": layout, render transform,
//     size, tint, opacity, child margin, a text's font size, style, case and alignment, an image's
//     atlas (hash) and part: what To source turns into ink markup. Texts come whole.
//   ink.try {"package","id","prop","value"} -> {"id","prop","was","now"}
//     Sets visible, opacity, tint, size, margin, padding, translation, text or fontSize through the
//     widget's native setter, in the game's own types ({"Red","Green","Blue","Alpha"}, {"X","Y"},
//     {"left","top","right","bottom"}). The first try keeps the value it had.
//   ink.reset {"package","id"?,"prop"?} or {"all":true} -> {"reset","gone","errors"}
//     Puts back what was tried. The host calls it when the package stops, and with all at its start.
//   ink.tried {"package"} -> {"tried":[{"id","prop","was"}]}
//   ink.boxes {}
//     -> {"widgets":[{"id","class","name","box","layer","entry","depth"}],"looked":N,"ms":t}
//     Every drawn widget with a box, the smallest first: a page that picks finds what is under the
//     cursor on each move from these, without asking the game each time.
//
// Widget ids ("w12") stay the same for a widget while it lives, so a tree can be read again.
// Boxes come from inkWidgetUtils.LocalToGlobal at the widget's corner and at its size; for a
// HUD entry with a window of its own, the game draws that window into the entry's slot, so its
// boxes are placed at the slot's place, as RED Hot Tools' Ink Inspector does. They came out some
// 15 page pixels off in dpad_hint (0.53.3); scaling by the slot's size over the window's (0.53.4)
// moved them far off, so it is reported (ink.layers' slot, windowSize, scale, and a log line per
// entry once a session), not applied, until the numbers are read in game.
// The structs (ink::Layer, ink::HUDLayer's entries, ink::Widget) are RED4ext.SDK's for game 2.5.

#include "jvalue.hpp"
#include "overlay.hpp"

#include <RED4ext/Scripting/Natives/CResource.hpp>
#include <RED4ext/Scripting/Natives/inkHUDLayer.hpp>
#include <RED4ext/Scripting/Natives/inkHudWidgetSpawnEntry.hpp>
#include <RED4ext/Scripting/Natives/inkLayer.hpp>
#include <RED4ext/Scripting/Natives/inkLayerProxy.hpp>
#include <RED4ext/Scripting/Natives/inkWidget.hpp>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <shared_mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace rednode::overlay::detail
{
namespace
{
using namespace RED4ext;
using json::Value;
using Obj = Handle<IScriptable>;

constexpr int MaxDepth = 99;
constexpr size_t MaxRead = 20000;  // nodes in one ink.read
constexpr size_t MaxLooked = 40000; // widgets ink.at looks at
constexpr size_t MaxHits = 60;
constexpr size_t MaxText = 120; // characters of a text widget's text in a tree

// Widget ids. Never destroyed (weak handles must not be let go at DLL unload); ClearInkRead
// empties them while the game still runs.
std::unordered_map<IScriptable*, uint32_t>& g_ids = *new std::unordered_map<IScriptable*, uint32_t>();
std::unordered_map<uint32_t, WeakHandle<IScriptable>>& g_widgets =
    *new std::unordered_map<uint32_t, WeakHandle<IScriptable>>();
uint32_t g_nextId = 1;
// Each HUD entry's slot numbers as last logged, to log them again only when they change.
std::unordered_map<std::string, std::string>& g_entryLines = *new std::unordered_map<std::string, std::string>();

const CClass* ClassOf(const char* aName)
{
    return CRTTISystem::Get()->GetClass(aName);
}

bool IsA(const Obj& aObject, const char* aClass)
{
    const CClass* c = ClassOf(aClass);
    return aObject && c && aObject->GetType()->IsA(c);
}

std::string ClassName(const Obj& aObject)
{
    return aObject ? std::string(aObject->GetType()->GetName().ToString()) : std::string();
}

std::string IdOf(const Obj& aWidget)
{
    if (!aWidget)
        return {};
    IScriptable* raw = aWidget.GetPtr();
    if (auto it = g_ids.find(raw); it != g_ids.end())
    {
        auto found = g_widgets.find(it->second);
        if (found != g_widgets.end() && found->second.Lock().GetPtr() == raw)
            return "w" + std::to_string(it->second);
    }
    if (g_widgets.size() > 200000)
    {
        for (auto it = g_widgets.begin(); it != g_widgets.end();)
            it = it->second.Lock() ? std::next(it) : g_widgets.erase(it);
        for (auto it = g_ids.begin(); it != g_ids.end();)
            it = g_widgets.contains(it->second) ? std::next(it) : g_ids.erase(it);
    }
    const uint32_t id = g_nextId++;
    g_widgets[id] = WeakHandle<IScriptable>(aWidget);
    g_ids[raw] = id;
    return "w" + std::to_string(id);
}

Obj FromId(const std::string& aId)
{
    if (aId.size() < 2 || aId[0] != 'w')
        return {};
    auto it = g_widgets.find(uint32_t(std::strtoul(aId.c_str() + 1, nullptr, 10)));
    return it == g_widgets.end() ? Obj{} : it->second.Lock();
}

std::string Num(double aValue)
{
    char text[32];
    std::snprintf(text, sizeof(text), "%.6g", aValue);
    return text;
}

Value Number(double aValue)
{
    Value v;
    v.kind = Value::Kind::Number;
    v.number = aValue;
    char text[32];
    std::snprintf(text, sizeof(text), "%.9g", aValue);
    v.text = text;
    return v;
}

Value Vector2(double aX, double aY)
{
    Value v;
    v.kind = Value::Kind::Object;
    v.fields.emplace_back("X", Number(aX));
    v.fields.emplace_back("Y", Number(aY));
    return v;
}

Value Args(std::vector<Value> aItems = {})
{
    Value v;
    v.kind = Value::Kind::Array;
    v.items = std::move(aItems);
    return v;
}

Value Text(std::string aText)
{
    Value v;
    v.kind = Value::Kind::String;
    v.text = std::move(aText);
    return v;
}

ink::Widget* AsWidget(const Obj& aObject)
{
    static const CClass* widget = ClassOf("inkWidget");
    return aObject && widget && aObject->GetType()->IsA(widget) ? reinterpret_cast<ink::Widget*>(aObject.GetPtr())
                                                                : nullptr;
}

// A property's place in an object, by name, when it has the given kind.
template<typename T>
T* PropertyOf(const Obj& aObject, const char* aName)
{
    if (!aObject)
        return nullptr;
    const CName name(aName);
    for (const CClass* c = aObject->GetType(); c; c = c->parent)
    {
        for (const CProperty* p : c->props)
        {
            if (p->name == name)
                return p->GetValuePtr<T>(aObject.GetPtr());
        }
    }
    return nullptr;
}

// A compound widget's children, in their order (its inkMultiChildren's array).
std::vector<Obj> Children(const Obj& aWidget)
{
    std::vector<Obj> out;
    static const CClass* compound = ClassOf("inkCompoundWidget");
    if (!aWidget || !compound || !aWidget->GetType()->IsA(compound))
        return out;
    auto* holder = PropertyOf<Handle<IScriptable>>(aWidget, "children");
    if (!holder || !*holder)
        return out;
    auto* list = PropertyOf<DynArray<Handle<IScriptable>>>(*holder, "children");
    if (!list)
        return out;
    out.reserve(list->Size());
    for (const auto& child : *list)
    {
        if (child)
            out.push_back(child);
    }
    return out;
}

Obj ParentOf(ink::Widget* aWidget)
{
    std::shared_lock lock(aWidget->parentLock);
    return Obj(aWidget->parentWidget.Lock());
}

// The point of a widget's own space on screen (inkWidgetUtils.LocalToGlobal).
bool ToGlobal(const Obj& aWidget, double aX, double aY, double& aOutX, double& aOutY)
{
    Obj none;
    Value arg = RefArg(aWidget);
    Value out;
    std::string error;
    const bool ok =
        CallNativeValue(none, "inkWidgetUtils", "LocalToGlobal", Args({arg, Vector2(aX, aY)}), out, error);
    DropRefArg(arg);
    const Value* x = ok ? out.Get("X") : nullptr;
    const Value* y = ok ? out.Get("Y") : nullptr;
    if (!x || !y)
        return false;
    aOutX = x->number;
    aOutY = y->number;
    return true;
}

struct Box
{
    double x = 0, y = 0, w = 0, h = 0;
    bool known = false;

    bool Holds(double aX, double aY) const
    {
        return known && aX >= x && aY >= y && aX < x + w && aY < y + h;
    }
};

// Where a window's own space lands on screen: none for a layer's window; for a HUD entry with a
// window of its own, the game draws that window into the entry's slot, at the slot's place and
// scaled to the slot's size (0.53.2's run: boxes in dpad_hint were too large and too far right
// with the place alone).
struct Place
{
    double x = 0, y = 0, sx = 1, sy = 1;
};

// The size a widget is drawn at: its desired size (what its content needs, worked out by the
// layout) when it fits its content or has no size of its own, else its size. Found in game
// (0.53.6): REDnode's own ink panels and many of the game's have a size of 0 x 0 and a desired
// size of what they show (the Ink markup sample's column: 0 x 0, desired 401 x 323).
RED4ext::Vector2 DrawnSize(const ink::Widget* aWidget)
{
    const RED4ext::Vector2& size = aWidget->size;
    const RED4ext::Vector2& desired = aWidget->desiredSize;
    if (aWidget->fitToContent || size.X <= 0 || size.Y <= 0)
        return {desired.X > 0 ? desired.X : size.X, desired.Y > 0 ? desired.Y : size.Y};
    return size;
}

// A widget's box on screen, in a window placed by aPlace.
Box BoxOf(const Obj& aWidget, const Place& aPlace = {})
{
    Box box;
    ink::Widget* w = AsWidget(aWidget);
    double x0, y0, x1, y1;
    if (!w)
        return box;
    const RED4ext::Vector2 drawn = DrawnSize(w);
    if (!ToGlobal(aWidget, 0, 0, x0, y0) || !ToGlobal(aWidget, drawn.X, drawn.Y, x1, y1))
        return box;
    box.x = aPlace.x + std::min(x0, x1) * aPlace.sx;
    box.y = aPlace.y + std::min(y0, y1) * aPlace.sy;
    box.w = std::abs(x1 - x0) * aPlace.sx;
    box.h = std::abs(y1 - y0) * aPlace.sy;
    box.known = true;
    return box;
}

std::string BoxJson(const Box& aBox)
{
    return aBox.known ? "[" + Num(aBox.x) + "," + Num(aBox.y) + "," + Num(aBox.w) + "," + Num(aBox.h) + "]" : "null";
}

std::string TextOf(const Obj& aWidget)
{
    if (!IsA(aWidget, "inkTextWidget"))
        return {};
    Obj self = aWidget;
    Value out;
    std::string error;
    if (!CallNativeValue(self, nullptr, "GetText", Args(), out, error) || out.kind != Value::Kind::String)
        return {};
    return out.text;
}

// The library file a widget was spawned from: its own layer proxy's resource, or the nearest
// parent's. Its hash ("0x..."), or empty.
std::string LibraryOf(const Obj& aWidget)
{
    Obj at = aWidget;
    for (int depth = 0; at && depth < 200; ++depth)
    {
        ink::Widget* w = AsWidget(at);
        if (!w)
            break;
        if (w->layerProxy)
        {
            // Its class is only declared in the SDK: held as the resource base it is.
            auto resource = reinterpret_cast<const WeakHandle<ISerializable>*>(&w->layerProxy->resource)->Lock();
            if (resource)
            {
                char hash[24];
                std::snprintf(hash, sizeof(hash), "0x%016llx",
                              static_cast<unsigned long long>(reinterpret_cast<CResource*>(resource.GetPtr())->path.hash));
                return hash;
            }
        }
        at = ParentOf(w);
    }
    return {};
}

std::string LayerOf(const Obj& aWidget)
{
    ink::Widget* w = AsWidget(aWidget);
    if (!w || !w->layerProxy)
        return {};
    auto layer = w->layerProxy->layer.Lock();
    return layer ? std::string(layer->GetType()->GetName().ToString()) : std::string();
}

// ---------- layers ----------

struct Entry
{
    std::string name;
    Obj window; // its own window, or null when it is in the layer's
    Obj root;
    Obj slot;
};

struct Layer
{
    Obj window;
    Handle<ink::Layer> native; // the game's layer, from the window's layer proxy; null if it has none
    ink::Layer* layer = nullptr;
    std::string name;
    std::vector<Entry> entries;
};

// The game's layer behind a window, through the window's layer proxy (RED4ext.SDK's structs).
// The window's own proxy first, then its first children's (unverified which of them has one).
Handle<ink::Layer> NativeLayer(const Obj& aWindow)
{
    ink::Widget* w = AsWidget(aWindow);
    if (w && w->layerProxy)
    {
        if (auto layer = w->layerProxy->layer.Lock())
            return layer;
    }
    int looked = 0;
    for (const auto& child : Children(aWindow))
    {
        ink::Widget* c = AsWidget(child);
        if (c && c->layerProxy)
        {
            if (auto layer = c->layerProxy->layer.Lock())
                return layer;
        }
        if (++looked == 4)
            break;
    }
    return {};
}

std::vector<Layer> Layers(std::string& aError)
{
    std::vector<Layer> out;
    Obj none;
    Obj system;
    if (!CallNative(none, "GameInstance", "GetInkSystem", Args(), &system, aError) || !system)
    {
        aError = "reading the game's UI needs Codeware, which is not installed or not ready (" + aError + ")";
        return out;
    }
    Value list;
    if (!CallNativeValue(system, nullptr, "GetLayers", Args(), list, aError) || list.kind != Value::Kind::Array)
    {
        aError = "Codeware did not list the ink layers" + (aError.empty() ? std::string() : ": " + aError);
        return out;
    }
    // Codeware lists the game's inkLayerWrapper objects (found in game 2.5 with Codeware 1.21):
    // the layer's name and window come from the wrapper's own functions, the layer itself from
    // the window. A list of the layers themselves is taken as well.
    static const CClass* wrapperClass = ClassOf("inkLayerWrapper");
    static const CClass* layerClass = ClassOf("inkLayer");
    static const CClass* hudClass = ClassOf("inkHUDLayer");
    for (const auto& item : list.items)
    {
        Obj object = RefObject(item);
        DropRefArg(item);
        if (!object)
            continue;
        Layer l;
        if (wrapperClass && object->GetType()->IsA(wrapperClass))
        {
            std::string error;
            Value name;
            if (CallNativeValue(object, nullptr, "GetLayerName", Args(), name, error) &&
                name.kind == Value::Kind::String)
                l.name = name.text;
            CallNative(object, nullptr, "GetVirtualWindow", Args(), &l.window, error);
            l.native = NativeLayer(l.window);
        }
        else if (layerClass && object->GetType()->IsA(layerClass))
        {
            l.native = Handle<ink::Layer>(*reinterpret_cast<const Handle<ink::Layer>*>(&object));
            l.window = Obj(*reinterpret_cast<const Handle<IScriptable>*>(&l.native->window));
        }
        else
        {
            continue;
        }
        l.layer = l.native.GetPtr();
        if (l.layer && l.name.empty())
            l.name = l.layer->GetType()->GetName().ToString();
        if (l.layer && hudClass && l.layer->GetType()->IsA(hudClass))
        {
            auto* hud = reinterpret_cast<ink::HUDLayer*>(l.layer);
            for (const auto& e : hud->entries)
            {
                Entry entry;
                entry.name = e.hudEntryName.ToString();
                entry.window = Obj(*reinterpret_cast<const Handle<IScriptable>*>(&e.window));
                entry.root = Obj(*reinterpret_cast<const Handle<IScriptable>*>(&e.rootWidget));
                entry.slot = Obj(*reinterpret_cast<const Handle<IScriptable>*>(&e.slotWidget));
                if (entry.window && l.window && entry.window.GetPtr() == l.window.GetPtr())
                    entry.window = {};
                l.entries.push_back(std::move(entry));
            }
        }
        out.push_back(std::move(l));
    }
    return out;
}

Obj WindowOf(const Layer& aLayer)
{
    return aLayer.window;
}

// A HUD entry's own window on screen: at its slot's place, not scaled. 0.53.4 also scaled by the
// slot's size over the window's, and boxes in the consumables' and ammo counter's windows went
// elsewhere (the scale is far from 1 there, the offset only some pixels): until the numbers are
// read in game (aScale gives the slot's size over the window's, to report), the place alone.
Place PlaceOf(const Entry& aEntry, Box* aSlot = nullptr, Place* aScale = nullptr)
{
    Place place;
    if (!aEntry.slot)
        return place;
    const Box slot = BoxOf(aEntry.slot);
    if (aSlot)
        *aSlot = slot;
    if (!slot.known)
        return place;
    place.x = slot.x;
    place.y = slot.y;
    ink::Widget* window = AsWidget(aEntry.window);
    if (aScale && window && window->size.X > 0 && window->size.Y > 0 && slot.w > 0 && slot.h > 0)
    {
        aScale->sx = slot.w / window->size.X;
        aScale->sy = slot.h / window->size.Y;
    }
    return place;
}

std::string LayersJson(std::string& aError)
{
    auto layers = Layers(aError);
    if (!aError.empty())
        return {};
    std::string out = "{\"layers\":[";
    bool first = true;
    for (const auto& l : layers)
    {
        out += first ? "" : ",";
        first = false;
        Obj window = WindowOf(l);
        // Without the game's layer (a window with no layer proxy): what the window says, active unknown.
        ink::Widget* w = AsWidget(window);
        const RED4ext::Vector2 size = l.layer ? l.layer->size : w ? w->size : RED4ext::Vector2{};
        out += "{\"name\":" + JsonString(l.name) +
               ",\"active\":" + (!l.layer ? "null" : l.layer->active ? "true" : "false") +
               ",\"interactive\":" + (!l.layer ? "null" : l.layer->isInteractive ? "true" : "false") +
               ",\"input\":" + (l.layer ? JsonString(l.layer->inputContext.ToString()) : "null") + ",\"size\":[" +
               Num(size.X) + "," + Num(size.Y) + "],\"window\":" + (window ? JsonString(IdOf(window)) : "null") +
               ",\"children\":" + std::to_string(Children(window).size());
        if (!l.entries.empty())
        {
            out += ",\"entries\":[";
            auto* hud = reinterpret_cast<ink::HUDLayer*>(l.layer);
            for (size_t i = 0; i < l.entries.size(); ++i)
            {
                const auto& e = l.entries[i];
                const auto& raw = hud->entries[uint32_t(i)];
                Obj controller(*reinterpret_cast<const Handle<IScriptable>*>(&raw.gameController));
                char library[24];
                std::snprintf(library, sizeof(library), "0x%016llx",
                              static_cast<unsigned long long>(raw.widgetResource.path.hash));
                out += std::string(i ? "," : "") + "{\"name\":" + JsonString(e.name) +
                       ",\"enabled\":" + (raw.enabled ? "true" : "false") +
                       ",\"window\":" + (e.window ? JsonString(IdOf(e.window)) : "null") +
                       ",\"root\":" + (e.root ? JsonString(IdOf(e.root)) : "null") +
                       ",\"controller\":" + (controller ? JsonString(ClassName(controller)) : "null") +
                       ",\"library\":" + JsonString(library);
                // Where its own window is drawn: the slot's box, the window's size, and the slot's
                // size over the window's (reported, not applied: see PlaceOf). Logged when they
                // change (at the main menu they are all 0, as 0.53.5's run found).
                if (e.window)
                {
                    Box slot;
                    Place scale;
                    PlaceOf(e, &slot, &scale);
                    ink::Widget* ew = AsWidget(e.window);
                    const double ww = ew ? ew->size.X : 0, wh = ew ? ew->size.Y : 0;
                    out += ",\"slot\":" + BoxJson(slot) + ",\"windowSize\":" +
                           (ew ? "[" + Num(ww) + "," + Num(wh) + "]" : std::string("null")) + ",\"scale\":[" +
                           Num(scale.sx) + "," + Num(scale.sy) + "]";
                    char line[256];
                    std::snprintf(line, sizeof(line), "slot %s, window %.0f x %.0f, slot over window %.3f x %.3f",
                                  BoxJson(slot).c_str(), ww, wh, scale.sx, scale.sy);
                    if (std::string& last = g_entryLines[e.name]; last != line)
                    {
                        last = line;
                        Log("Ink entry %s: %s", e.name.c_str(), line);
                    }
                }
                out += "}";
            }
            out += "]";
        }
        out += "}";
    }
    return out + "]}";
}

// The place of each HUD entry's own window, to find the one a widget is in.
struct Offsets
{
    std::unordered_map<IScriptable*, Place> byWindow;     // an entry's own window
    std::unordered_map<IScriptable*, std::string> names; // its name
};

Offsets EntryOffsets(const std::vector<Layer>& aLayers)
{
    Offsets out;
    for (const auto& l : aLayers)
    {
        for (const auto& e : l.entries)
        {
            if (!e.window)
                continue;
            out.byWindow[e.window.GetPtr()] = PlaceOf(e);
            out.names[e.window.GetPtr()] = e.name;
        }
    }
    return out;
}

// The window at the top of a widget's parents, for its entry's offset.
Obj TopOf(const Obj& aWidget)
{
    Obj at = aWidget;
    for (int depth = 0; depth < 200; ++depth)
    {
        ink::Widget* w = AsWidget(at);
        if (!w)
            break;
        Obj parent = ParentOf(w);
        if (!parent)
            return at;
        at = parent;
    }
    return at;
}

// ---------- reading a tree ----------

struct Reader
{
    size_t nodes = 0;
    size_t max = 5000;
    int depth = MaxDepth;
    bool cut = false;
    bool boxes = true;
    bool props = false; // each node's props for To source (UT3b)
    Place place;        // the window's place, for a HUD entry's own window
};

// The properties ink markup can say, read for To source: layout and look, a text's font, an
// image's atlas and part.
const std::vector<const char*> SourceProps = {"fitToContent", "layout", "renderTransform", "size", "tintColor",
                                              "opacity", "childMargin", "fontSize", "fontStyle", "letterCase",
                                              "textHorizontalAlignment", "textureAtlas", "texturePart", "childOrder"};

void NodeJson(Reader& aReader, const Obj& aWidget, int aDepth, std::string& aOut)
{
    ink::Widget* w = AsWidget(aWidget);
    aReader.nodes += 1;
    const auto children = Children(aWidget);
    aOut += "{\"id\":" + JsonString(IdOf(aWidget)) + ",\"class\":" + JsonString(ClassName(aWidget));
    if (w)
    {
        aOut += ",\"name\":" + JsonString(w->name.ToString()) + ",\"visible\":" + (w->visible ? "true" : "false") +
                ",\"opacity\":" + Num(w->opacity);
        if (aReader.boxes)
            aOut += ",\"box\":" + BoxJson(BoxOf(aWidget, aReader.place));
        if (w->logicController)
            aOut += ",\"controller\":" +
                    JsonString(ClassName(Obj(*reinterpret_cast<const Handle<IScriptable>*>(&w->logicController))));
        if (aReader.props)
        {
            const RED4ext::Vector2 drawn = DrawnSize(w);
            aOut += ",\"drawn\":[" + Num(drawn.X) + "," + Num(drawn.Y) + "],\"props\":" + PropertiesJson(aWidget, SourceProps);
        }
    }
    std::string text = TextOf(aWidget);
    if (!text.empty())
    {
        // To source copies a text whole.
        if (text.size() > MaxText && !aReader.props)
            text = text.substr(0, MaxText) + "...";
        aOut += ",\"text\":" + JsonString(text);
    }
    aOut += ",\"count\":" + std::to_string(children.size());
    if (!children.empty() && aDepth < aReader.depth && aReader.nodes < aReader.max)
    {
        aOut += ",\"children\":[";
        for (size_t i = 0; i < children.size(); ++i)
        {
            if (aReader.nodes >= aReader.max)
            {
                aReader.cut = true;
                break;
            }
            aOut += i ? "," : "";
            NodeJson(aReader, children[i], aDepth + 1, aOut);
        }
        aOut += "]";
    }
    else if (!children.empty())
    {
        aReader.cut = true;
    }
    aOut += "}";
}

double Elapsed(std::chrono::steady_clock::time_point aStart)
{
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - aStart).count();
}

int IntField(const Value& aParams, const char* aKey, int aDefault)
{
    const Value* v = aParams.Get(aKey);
    return v && v->kind == Value::Kind::Number ? int(v->number) : aDefault;
}

std::string StringField(const Value& aParams, const char* aKey)
{
    const Value* v = aParams.Get(aKey);
    return v && v->kind == Value::Kind::String ? v->text : std::string();
}

// The widget a request names: "id", "ref" (an api reference) or "layer" (its window).
Obj Target(const Value& aParams, std::string& aError)
{
    if (const std::string id = StringField(aParams, "id"); !id.empty())
    {
        Obj w = FromId(id);
        if (!w)
            aError = "widget " + id + " is gone (the game removed it, or a save was loaded): read the tree again";
        return w;
    }
    if (const Value* ref = aParams.Get("ref"))
    {
        Obj w = RefObject(*ref);
        if (!AsWidget(w))
            aError = "ref is not a live ink widget";
        return AsWidget(w) ? w : Obj{};
    }
    if (const std::string name = StringField(aParams, "layer"); !name.empty())
    {
        auto layers = Layers(aError);
        for (const auto& l : layers)
        {
            if (l.name == name)
            {
                Obj window = WindowOf(l);
                if (!window)
                    aError = name + " has no window now";
                return window;
            }
        }
        if (aError.empty())
            aError = "no ink layer " + name + " (ink.layers lists them)";
        return {};
    }
    aError = "give id, ref or layer";
    return {};
}

std::string ReadJson(const Value& aParams, std::string& aError)
{
    const auto start = std::chrono::steady_clock::now();
    Obj root = Target(aParams, aError);
    if (!root)
        return {};
    Reader reader;
    reader.depth = std::clamp(IntField(aParams, "depth", MaxDepth), 0, MaxDepth);
    reader.max = size_t(std::clamp(IntField(aParams, "max", 5000), 1, int(MaxRead)));
    const Value* boxes = aParams.Get("boxes");
    reader.boxes = !(boxes && boxes->kind == Value::Kind::Bool && !boxes->boolean);
    const Value* props = aParams.Get("props");
    reader.props = props && props->kind == Value::Kind::Bool && props->boolean;
    if (reader.boxes)
    {
        std::string ignored;
        const auto offsets = EntryOffsets(Layers(ignored));
        if (auto it = offsets.byWindow.find(TopOf(root).GetPtr()); it != offsets.byWindow.end())
            reader.place = it->second;
    }
    std::string node;
    NodeJson(reader, root, 0, node);
    Log("Ink read: %zu widgets%s in %.1f ms", reader.nodes, reader.cut ? " (cut)" : "", Elapsed(start));
    return "{\"root\":" + node + ",\"nodes\":" + std::to_string(reader.nodes) +
           ",\"cut\":" + (reader.cut ? "true" : "false") + ",\"ms\":" + Num(Elapsed(start)) + "}";
}

std::string PathOf(const Obj& aWidget, int& aDepth)
{
    std::vector<std::string> names;
    Obj at = aWidget;
    for (int depth = 0; at && depth < 200; ++depth)
    {
        ink::Widget* w = AsWidget(at);
        if (!w)
            break;
        names.push_back(w->name.ToString());
        at = ParentOf(w);
    }
    aDepth = int(names.size()) - 1;
    std::string out;
    for (auto it = names.rbegin(); it != names.rend(); ++it)
        out += (out.empty() ? "" : "/") + *it;
    return out;
}

std::string WidgetJson(const Value& aParams, std::string& aError)
{
    Obj widget = Target(aParams, aError);
    ink::Widget* w = AsWidget(widget);
    if (!w)
    {
        if (aError.empty())
            aError = "not an ink widget";
        return {};
    }
    std::string ignored;
    const auto layers = Layers(ignored);
    const auto offsets = EntryOffsets(layers);
    const Obj top = TopOf(widget);
    Place place;
    std::string entry;
    if (auto it = offsets.byWindow.find(top.GetPtr()); it != offsets.byWindow.end())
    {
        place = it->second;
        entry = offsets.names.at(top.GetPtr());
    }
    for (const auto& l : layers)
    {
        for (const auto& e : l.entries)
        {
            if (entry.empty() && e.root && e.root.GetPtr() == widget.GetPtr())
                entry = e.name;
        }
    }
    int depth = 0;
    const std::string path = PathOf(widget, depth);
    std::string classes = "[";
    for (const CClass* c = widget->GetType(); c; c = c->parent)
        classes += (classes.size() > 1 ? "," : "") + JsonString(c->GetName().ToString());
    classes += "]";
    std::string controllers = "[";
    if (w->logicController)
        controllers += JsonString(ClassName(Obj(*reinterpret_cast<const Handle<IScriptable>*>(&w->logicController))));
    for (const auto& c : w->secondaryControllers)
    {
        if (c)
            controllers += (controllers.size() > 1 ? "," : "") +
                           JsonString(ClassName(Obj(*reinterpret_cast<const Handle<IScriptable>*>(&c))));
    }
    controllers += "]";
    Obj parent = ParentOf(w);
    std::string children = "[";
    for (const auto& c : Children(widget))
        children += (children.size() > 1 ? "," : "") + JsonString(IdOf(c));
    children += "]";
    Value ref = RefArg(widget); // handed to the caller, for api
    std::string out = "{\"id\":" + JsonString(IdOf(widget)) + ",\"class\":" + JsonString(ClassName(widget)) +
                      ",\"classes\":" + classes + ",\"name\":" + JsonString(w->name.ToString()) +
                      ",\"path\":" + JsonString(path) + ",\"depth\":" + std::to_string(depth) +
                      ",\"parent\":" + (parent ? JsonString(IdOf(parent)) : "null") + ",\"children\":" + children +
                      ",\"box\":" + BoxJson(BoxOf(widget, place)) + ",\"visible\":" + (w->visible ? "true" : "false") +
                      ",\"controllers\":" + controllers + ",\"layer\":" + JsonString(LayerOf(widget)) +
                      ",\"entry\":" + (entry.empty() ? "null" : JsonString(entry)) +
                      ",\"library\":" + JsonString(LibraryOf(widget)) + ",\"ref\":{\"$ref\":" +
                      Num(ref.Get("$ref")->number) + "}";
    // Its parents from the window down, for an inspector to open its tree to it.
    std::vector<Obj> up;
    for (Obj at = parent; at && up.size() < 200;)
    {
        up.push_back(at);
        ink::Widget* aw = AsWidget(at);
        at = aw ? ParentOf(aw) : Obj{};
    }
    out += ",\"ancestors\":[";
    for (size_t i = up.size(); i-- > 0;)
    {
        ink::Widget* aw = AsWidget(up[i]);
        out += std::string(i + 1 == up.size() ? "" : ",") + "{\"id\":" + JsonString(IdOf(up[i])) +
               ",\"name\":" + JsonString(aw ? aw->name.ToString() : "") + ",\"class\":" + JsonString(ClassName(up[i])) +
               "}";
    }
    out += "]";
    const std::string text = TextOf(widget);
    if (!text.empty())
        out += ",\"text\":" + JsonString(text);
    return out + ",\"properties\":" + PropertiesJson(widget) + "}";
}

// ---------- the widgets under a point ----------

struct Hit
{
    Obj widget;
    Box box;
    int depth = 0;
    std::string layer;
    std::string entry;
};

struct Picker
{
    double x = 0, y = 0;
    bool all = false; // ink.boxes: every visible widget with a box, wherever it is
    size_t looked = 0;
    std::vector<Hit> hits;
};

// aOpacity is the parents' opacity together: a widget whose own and parents' opacity come to 0
// is not drawn, though its visible flag is on (the metro map's HUD piece, UT2: its unseen
// layout filled Pick's list and hid the Ink markup panel), so it and its children are skipped.
void Look(Picker& aPicker, const Obj& aWidget, int aDepth, const Place& aPlace, const std::string& aLayer,
          const std::string& aEntry, double aOpacity = 1)
{
    if (aPicker.looked >= MaxLooked)
        return;
    ink::Widget* w = AsWidget(aWidget);
    if (!w || !w->visible)
        return;
    const double opacity = aOpacity * w->opacity;
    if (opacity <= 0.001)
        return;
    aPicker.looked += 1;
    const Box box = BoxOf(aWidget, aPlace);
    if (box.known && box.w > 0 && box.h > 0 && (aPicker.all || box.Holds(aPicker.x, aPicker.y)))
        aPicker.hits.push_back({aWidget, box, aDepth, aLayer, aEntry});
    // Children can draw outside their parent's box, so every drawn child is looked at.
    for (const auto& child : Children(aWidget))
        Look(aPicker, child, aDepth + 1, aPlace, aLayer, aEntry, opacity);
}

// The layers the game draws on the screen. The others draw onto surfaces in the world (signs,
// screens, adverts) or not at all, though active, their 1024 x 1024 windows at 0, 0 (found in
// game, 0.53.6: they came first under every pick).
bool OnScreen(const std::string& aLayer)
{
    return aLayer != "inkWatermarksLayer" && aLayer != "inkOffscreenLayer" && aLayer != "inkAdvertisementsLayer" &&
           aLayer != "inkStreetSignsLayer" && aLayer != "inkWorldLayer";
}

// ink.at, or ink.boxes with aAll: every visible widget's box, for a page to find what is under
// the cursor on each move without asking the game (no paths, which cost a walk up each).
std::string AtJson(const Value& aParams, bool aAll, std::string& aError)
{
    const auto start = std::chrono::steady_clock::now();
    const Value* x = aParams.Get("x");
    const Value* y = aParams.Get("y");
    if (!aAll && (!x || !y || x->kind != Value::Kind::Number || y->kind != Value::Kind::Number))
    {
        aError = "x and y are required";
        return {};
    }
    auto layers = Layers(aError);
    if (!aError.empty())
        return {};
    Picker picker;
    picker.all = aAll;
    picker.x = aAll ? 0 : x->number;
    picker.y = aAll ? 0 : y->number;
    for (const auto& l : layers)
    {
        if ((l.layer && !l.layer->active) || !OnScreen(l.name))
            continue;
        Look(picker, WindowOf(l), 0, Place{}, l.name, {});
        for (const auto& e : l.entries)
        {
            if (!e.window)
                continue;
            Look(picker, e.window, 0, PlaceOf(e), l.name, e.name);
        }
    }
    // The smallest box first, the most particular widget under the point; at the same size, the
    // deepest. (Deepest first, UT2's first order, put deep full-screen layouts of other HUD pieces
    // ahead of a small panel near the top of its own tree.)
    std::stable_sort(picker.hits.begin(), picker.hits.end(), [](const Hit& a, const Hit& b) {
        const double areaA = a.box.w * a.box.h, areaB = b.box.w * b.box.h;
        if (areaA != areaB)
            return areaA < areaB;
        return a.depth > b.depth;
    });
    if (!aAll && picker.hits.size() > MaxHits)
        picker.hits.resize(MaxHits);
    if (aAll)
        Log("Ink boxes: %zu widgets with a box, %zu looked at in %.1f ms", picker.hits.size(), picker.looked,
            Elapsed(start));
    else
        Log("Ink pick at %.0f, %.0f: %zu hit(s), %zu widgets looked at in %.1f ms", picker.x, picker.y,
            picker.hits.size(), picker.looked, Elapsed(start));
    std::string out = aAll ? "{\"widgets\":[" : "{\"hits\":[";
    for (size_t i = 0; i < picker.hits.size(); ++i)
    {
        const auto& h = picker.hits[i];
        ink::Widget* w = AsWidget(h.widget);
        out += std::string(i ? "," : "") + "{\"id\":" + JsonString(IdOf(h.widget)) +
               ",\"class\":" + JsonString(ClassName(h.widget)) + ",\"name\":" + JsonString(w->name.ToString()) +
               ",\"box\":" + BoxJson(h.box) + ",\"layer\":" + JsonString(h.layer) +
               ",\"entry\":" + (h.entry.empty() ? "null" : JsonString(h.entry)) + ",\"depth\":" +
               std::to_string(h.depth);
        if (!aAll)
        {
            int depth = 0;
            out += ",\"path\":" + JsonString(PathOf(h.widget, depth));
        }
        out += "}";
    }
    return out + "],\"looked\":" + std::to_string(picker.looked) + ",\"ms\":" + Num(Elapsed(start)) + "}";
}

// ---------- trying a change on a game widget (UT3b) ----------

// What ink.try may change: the getter that reads the value to keep, and the setter. The plain
// names are the native overloads, which take the game's own types (HDRColor, Vector2,
// inkMargin), so a value read is given back to the setter as it is.
struct TryProp
{
    const char* prop;
    const char* get;
    const char* set;
    const char* cls; // the class it needs, or null for every widget
};
constexpr TryProp TryProps[] = {
    {"visible", "IsVisible", "SetVisible", nullptr},
    {"opacity", "GetOpacity", "SetOpacity", nullptr},
    {"tint", "GetTintColor", "SetTintColor", nullptr},
    {"size", "GetSize", "SetSize", nullptr},
    {"margin", "GetMargin", "SetMargin", nullptr},
    {"padding", "GetPadding", "SetPadding", nullptr},
    {"translation", "GetTranslation", "SetTranslation", nullptr},
    {"text", "GetText", "SetText", "inkTextWidget"},
    {"fontSize", "GetFontSize", "SetFontSize", "inkTextWidget"},
};

// A property tried, with the value it had before the first try.
struct Tried
{
    WeakHandle<IScriptable> widget;
    IScriptable* at = nullptr; // to find it again while it lives
    std::string id;
    std::string prop;
    std::string package;
    Value was;
};
// Never destroyed (weak handles must not be let go at DLL unload); ClearInkRead empties it.
std::vector<Tried>& g_tried = *new std::vector<Tried>();

void ValueJson(const Value& aValue, std::string& aOut)
{
    switch (aValue.kind)
    {
    case Value::Kind::Bool:
        aOut += aValue.boolean ? "true" : "false";
        return;
    case Value::Kind::Number:
        aOut += Num(aValue.number);
        return;
    case Value::Kind::String:
        aOut += JsonString(aValue.text);
        return;
    case Value::Kind::Array:
        aOut += "[";
        for (size_t i = 0; i < aValue.items.size(); ++i)
        {
            aOut += i ? "," : "";
            ValueJson(aValue.items[i], aOut);
        }
        aOut += "]";
        return;
    case Value::Kind::Object:
        aOut += "{";
        for (size_t i = 0; i < aValue.fields.size(); ++i)
        {
            aOut += (i ? "," : "") + JsonString(aValue.fields[i].first) + ":";
            ValueJson(aValue.fields[i].second, aOut);
        }
        aOut += "}";
        return;
    default:
        aOut += "null";
    }
}

const TryProp* TryPropOf(const std::string& aProp)
{
    for (const auto& p : TryProps)
    {
        if (aProp == p.prop)
            return &p;
    }
    return nullptr;
}

bool GetProp(const Obj& aWidget, const TryProp& aProp, Value& aOut, std::string& aError)
{
    Obj self = aWidget;
    return CallNativeValue(self, nullptr, aProp.get, Args(), aOut, aError);
}

bool SetProp(const Obj& aWidget, const TryProp& aProp, const Value& aValue, std::string& aError)
{
    Obj self = aWidget;
    Value out;
    return CallNativeValue(self, nullptr, aProp.set, Args({aValue}), out, aError);
}

// Drops what was tried on widgets the game has removed (a save load rebuilds the HUD).
void PruneTried()
{
    std::erase_if(g_tried, [](const Tried& t) { return !t.widget.Lock(); });
}

//   ink.try {"package":"...","id":"w12","prop":"opacity","value":0.5}
//     -> {"id","prop","was":<the value before the first try>,"now":<read back>}
std::string TryJson(const Value& aParams, std::string& aError)
{
    const std::string package = StringField(aParams, "package");
    if (package.empty())
    {
        aError = "ink.try is for packages";
        return {};
    }
    const std::string propName = StringField(aParams, "prop");
    const TryProp* prop = TryPropOf(propName);
    if (!prop)
    {
        std::string names;
        for (const auto& p : TryProps)
            names += (names.empty() ? "" : ", ") + std::string(p.prop);
        aError = "ink.try cannot change \"" + propName + "\": it changes " + names;
        return {};
    }
    const Value* value = aParams.Get("value");
    if (!value || value->IsNull())
    {
        aError = "ink.try needs a value";
        return {};
    }
    Obj widget = Target(aParams, aError);
    if (!AsWidget(widget))
    {
        if (aError.empty())
            aError = "not an ink widget";
        return {};
    }
    if (prop->cls && !IsA(widget, prop->cls))
    {
        aError = std::string(prop->prop) + " is for " + prop->cls + ", not " + ClassName(widget);
        return {};
    }
    PruneTried();
    auto it = std::find_if(g_tried.begin(), g_tried.end(),
                           [&](const Tried& t) { return t.at == widget.GetPtr() && t.prop == prop->prop; });
    const bool first = it == g_tried.end();
    if (first)
    {
        Tried t;
        if (!GetProp(widget, *prop, t.was, aError))
            return {};
        t.widget = WeakHandle<IScriptable>(widget);
        t.at = widget.GetPtr();
        t.id = IdOf(widget);
        t.prop = prop->prop;
        t.package = package;
        g_tried.push_back(std::move(t));
        it = std::prev(g_tried.end());
    }
    if (!SetProp(widget, *prop, *value, aError))
    {
        if (first)
            g_tried.erase(it);
        return {};
    }
    Value now;
    std::string ignored;
    GetProp(widget, *prop, now, ignored);
    std::string out = "{\"id\":" + JsonString(it->id) + ",\"prop\":" + JsonString(it->prop) + ",\"was\":";
    ValueJson(it->was, out);
    out += ",\"now\":";
    ValueJson(now, out);
    return out + "}";
}

//   ink.reset {"package":"...","id":"w12"?,"prop":"opacity"?} or {"all":true}
//     -> {"reset":n,"gone":n,"errors":[...]}: puts back what the package tried, the newest first
std::string ResetJson(const Value& aParams, std::string& aError)
{
    const std::string package = StringField(aParams, "package");
    const Value* allField = aParams.Get("all");
    const bool all = allField && allField->kind == Value::Kind::Bool && allField->boolean; // the host, at its start
    if (package.empty() && !all)
    {
        aError = "ink.reset is for packages";
        return {};
    }
    const std::string id = StringField(aParams, "id");
    const std::string propName = StringField(aParams, "prop");
    int reset = 0, gone = 0;
    std::string errors = "[";
    for (size_t i = g_tried.size(); i-- > 0;)
    {
        Tried& t = g_tried[i];
        if ((!all && t.package != package) || (!id.empty() && t.id != id) || (!propName.empty() && t.prop != propName))
            continue;
        Obj widget(t.widget.Lock());
        const TryProp* prop = TryPropOf(t.prop);
        std::string e;
        if (!widget || !prop)
            gone += 1;
        else if (SetProp(widget, *prop, t.was, e))
            reset += 1;
        else
            errors += (errors.size() > 1 ? "," : "") + JsonString(t.id + "." + t.prop + ": " + e);
        g_tried.erase(g_tried.begin() + i);
    }
    if (reset || gone)
        Log("Ink reset: %s put back %d change(s)%s", all ? "every package" : package.c_str(), reset,
            gone ? (", " + std::to_string(gone) + " on widgets the game removed").c_str() : "");
    return "{\"reset\":" + std::to_string(reset) + ",\"gone\":" + std::to_string(gone) + ",\"errors\":" + errors + "]}";
}

//   ink.tried {"package":"..."} -> {"tried":[{"id","prop","was"}]}: what it changed and not reset
std::string TriedJson(const Value& aParams)
{
    const std::string package = StringField(aParams, "package");
    PruneTried();
    std::string out = "{\"tried\":[";
    bool first = true;
    for (const auto& t : g_tried)
    {
        if (t.package != package)
            continue;
        out += (first ? "{\"id\":" : ",{\"id\":") + JsonString(t.id) + ",\"prop\":" + JsonString(t.prop) + ",\"was\":";
        first = false;
        ValueJson(t.was, out);
        out += "}";
    }
    return out + "]}";
}
} // namespace

bool IsInkReadMethod(const std::string& aMethod)
{
    return aMethod == "ink.layers" || aMethod == "ink.read" || aMethod == "ink.inspect" || aMethod == "ink.at" ||
           aMethod == "ink.boxes" || aMethod == "ink.try" || aMethod == "ink.reset" || aMethod == "ink.tried";
}

std::string InkRead(const std::string& aMethod, const json::Value& aParams, std::string& aError)
{
    if (aMethod == "ink.try")
        return TryJson(aParams, aError);
    if (aMethod == "ink.reset")
        return ResetJson(aParams, aError);
    if (aMethod == "ink.tried")
        return TriedJson(aParams);
    if (aMethod == "ink.layers")
        return LayersJson(aError);
    if (aMethod == "ink.read")
        return ReadJson(aParams, aError);
    if (aMethod == "ink.inspect")
        return WidgetJson(aParams, aError);
    return AtJson(aParams, aMethod == "ink.boxes", aError);
}

void ClearInkRead()
{
    g_widgets.clear();
    g_ids.clear();
    g_entryLines.clear();
    g_tried.clear();
}

// The game's loading screen (0.107.2): its own full-screen layer, inkLoadingLayer, active with its
// window visible. V attaches to the world while the loading bar is still up (EDGEweb's run of
// 0.107.1), so "world" alone ends a load too early. Found once through Codeware's layer list,
// then held weakly and read each poll; looked up again at most every 2 s while not found.
// 1 shown, 0 not, -1 not readable (no Codeware, or no such layer yet). Game thread.
int LoadingScreenShown()
{
    static WeakHandle<ink::Layer> s_layer;
    static WeakHandle<IScriptable> s_window;
    static uint64_t s_lookedAt = 0;
    auto layer = s_layer.Lock();
    if (!layer)
    {
        const uint64_t now = NowMs();
        if (s_lookedAt && now - s_lookedAt < 2000)
            return -1;
        s_lookedAt = now;
        static const CClass* loadingClass = ClassOf("inkLoadingLayer");
        std::string error;
        for (auto& l : Layers(error))
        {
            const bool named = l.name == "inkLoadingLayer";
            const bool typed = l.layer && loadingClass && l.layer->GetType()->IsA(loadingClass);
            if ((named || typed) && l.native)
            {
                s_layer = l.native;
                s_window = l.window;
                layer = l.native;
                Log("Overlay: the game's loading layer found (%s)", named ? "by name" : "by class");
                break;
            }
        }
        if (!layer)
            return -1;
    }
    if (!layer->active)
        return 0;
    auto window = s_window.Lock();
    ink::Widget* w = window ? AsWidget(window) : nullptr;
    return !w || w->visible ? 1 : 0;
}
} // namespace rednode::overlay::detail
