// A window drawn on a surface in the world (#67, spike R67-1, route C). The host sends the whole
// list with "surface.set" (each: the window, the entity it follows, the face in that entity's
// frame, an optional field of view, whether the window is also drawn flat). Each game frame,
// UpdateSurfaces reads the camera and each entity's transform, and keeps the corners in clip
// space; the compositor draws each window's picture onto them (CollectSurfaceDraws).
//
// With "input": true (#78), the mouse over the drawn face goes to the window at the matching point
// of its picture (windows.cpp asks SurfaceInputs), and its flat place takes none unless it is drawn
// flat too. Without it, picture only: input stays with the window where it is on the screen.

#include "surface.hpp"

#include "json.hpp"
#include "jvalue.hpp"
#include "overlay.hpp"

#include <algorithm>
#include <cmath>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <string>
#include <vector>

namespace rednode::overlay::detail
{
namespace
{
struct Surface
{
    uint32_t window = 0;
    uint64_t entity = 0;
    surface::Face face;
    float fovDeg = 0; // 0: the camera's own
    bool flat = false;
    bool input = false; // #78: the mouse on the face reaches the window
    float lead = 0;     // frames to move the face along the entity's last movement (-1 to 3; 0.107.3)
    bool hasLast = false; // the entity's place the frame before, for lead
    float lastAt[3] = {0, 0, 0};
    float lastTurn[4] = {0, 0, 0, 1};
    // From the last game frame.
    bool shown = false;
    std::array<surface::Clip, 4> clip{};
    std::string why; // why it is not shown, once logged
};

std::mutex g_mutex;
std::vector<Surface> g_list;
pins::FovMode g_fovMode = pins::FovMode::Vertical;
double g_us = 0;
uint32_t g_frames = 0, g_shownFrames = 0;
constexpr uint64_t CostLogEvery = 600;

uint64_t HashOf(const json::Value* aValue)
{
    if (!aValue)
        return 0;
    if (aValue->kind == json::Value::Kind::Number)
        return uint64_t(aValue->number);
    if (aValue->kind == json::Value::Kind::String)
        return std::strtoull(aValue->text.c_str(), nullptr, 10);
    if (aValue->kind == json::Value::Kind::Object)
        return HashOf(aValue->Get("hash"));
    return 0;
}

float NumberOr(const json::Value* aValue, float aDefault)
{
    return aValue && aValue->kind == json::Value::Kind::Number ? float(aValue->number) : aDefault;
}

bool Triple(const json::Value* aValue, float aOut[3])
{
    if (!aValue || aValue->kind != json::Value::Kind::Array || aValue->items.size() < 3)
        return false;
    for (int n = 0; n < 3; ++n)
        aOut[n] = float(aValue->items[n].number);
    return true;
}
} // namespace

bool HandleSurfaceCommand(const std::string& aJson)
{
    if (aJson.find("\"cmd\":\"surface.set\"") == std::string::npos)
        return false;
    json::Value v;
    std::string error;
    if (!json::Parse(aJson, v, error))
    {
        Log("Surfaces: could not read surface.set: %s", error.c_str());
        return true;
    }
    std::vector<Surface> list;
    if (const json::Value* items = v.Get("surfaces"); items && items->kind == json::Value::Kind::Array)
    {
        for (const auto& item : items->items)
        {
            Surface s;
            s.window = uint32_t(NumberOr(item.Get("window"), 0));
            s.entity = HashOf(item.Get("entity"));
            if (!s.window || !s.entity)
                continue;
            float t[3];
            if (Triple(item.Get("offset"), t))
                s.face.offset = {t[0], t[1], t[2]};
            if (const json::Value* r = item.Get("rotation"); r && r->kind == json::Value::Kind::Array && r->items.size() >= 4)
                s.face.rotation = {float(r->items[0].number), float(r->items[1].number), float(r->items[2].number), float(r->items[3].number)};
            else if (Triple(item.Get("euler"), t)) // yaw, pitch, roll in degrees
                s.face.rotation = surface::FromEuler(t[0], t[1], t[2]);
            if (const json::Value* size = item.Get("size"); size && size->kind == json::Value::Kind::Array && size->items.size() >= 2)
            {
                s.face.width = float(size->items[0].number);
                s.face.height = float(size->items[1].number);
            }
            s.fovDeg = NumberOr(item.Get("fov"), 0);
            const json::Value* flat = item.Get("flat");
            s.flat = flat && flat->kind == json::Value::Kind::Bool && flat->boolean;
            const json::Value* input = item.Get("input");
            s.input = input && input->kind == json::Value::Kind::Bool && input->boolean;
            s.lead = std::clamp(NumberOr(item.Get("lead"), 0), -1.0f, 3.0f);
            list.push_back(s);
        }
    }
    std::scoped_lock lock(g_mutex);
    const bool had = !g_list.empty();
    g_list = std::move(list);
    if (const json::Value* fov = v.Get("fovMode"); fov && fov->kind == json::Value::Kind::String)
        g_fovMode = fov->text == "horizontal" ? pins::FovMode::Horizontal : pins::FovMode::Vertical;
    if (had || !g_list.empty())
        Log("Surfaces: %zu window(s) on a surface", g_list.size());
    return true;
}

void UpdateSurfaces(uint64_t aFrame)
{
    std::vector<Surface> work;
    {
        std::scoped_lock lock(g_mutex);
        if (g_list.empty())
            return;
        work = g_list;
    }
    const auto start = std::chrono::steady_clock::now();
    pins::Camera cam;
    std::string camError;
    const bool camOk = ReadCamera(cam, camError);
    for (auto& s : work)
    {
        s.shown = false;
        std::string why;
        float at[3];
        float turn[4];
        if (!camOk)
            why = "no camera: " + camError;
        else if (!EntityTransform(s.entity, at, turn, why))
            why = "the entity: " + why;
        else
        {
            // lead: along the movement since the frame before (the place by a straight line, the turn
            // by a normalised blend of the two quaternions, on the same side).
            float drawAt[3] = {at[0], at[1], at[2]};
            float drawTurn[4] = {turn[0], turn[1], turn[2], turn[3]};
            if (s.lead != 0 && s.hasLast)
            {
                for (int k = 0; k < 3; ++k)
                    drawAt[k] = at[k] + (at[k] - s.lastAt[k]) * s.lead;
                float last[4] = {s.lastTurn[0], s.lastTurn[1], s.lastTurn[2], s.lastTurn[3]};
                if (last[0] * turn[0] + last[1] * turn[1] + last[2] * turn[2] + last[3] * turn[3] < 0)
                    for (float& c : last)
                        c = -c;
                float len = 0;
                for (int k = 0; k < 4; ++k)
                {
                    drawTurn[k] = turn[k] + (turn[k] - last[k]) * s.lead;
                    len += drawTurn[k] * drawTurn[k];
                }
                len = std::sqrt(len);
                if (len > 1e-6f)
                    for (float& c : drawTurn)
                        c /= len;
                else
                    std::copy(turn, turn + 4, drawTurn);
            }
            std::copy(at, at + 3, s.lastAt);
            std::copy(turn, turn + 4, s.lastTurn);
            s.hasLast = true;
            const auto corners = surface::Corners({drawAt[0], drawAt[1], drawAt[2]}, {drawTurn[0], drawTurn[1], drawTurn[2], drawTurn[3]}, s.face);
            s.shown = surface::Project(cam, corners, s.fovDeg, g_fovMode, s.clip);
            if (!s.shown)
                why = "behind the camera";
        }
        if (!s.shown && why != s.why)
            Log("Surfaces: window %u is not drawn on its surface: %s", s.window, why.c_str());
        s.why = s.shown ? "" : why;
    }
    const double us = std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - start).count();

    std::scoped_lock lock(g_mutex);
    // Copy the results back by window and entity, unless a new list came meanwhile.
    for (auto& s : g_list)
    {
        for (const auto& w : work)
        {
            if (w.window != s.window || w.entity != s.entity)
                continue;
            s.shown = w.shown;
            s.clip = w.clip;
            s.why = w.why;
            s.hasLast = w.hasLast;
            std::copy(w.lastAt, w.lastAt + 3, s.lastAt);
            std::copy(w.lastTurn, w.lastTurn + 4, s.lastTurn);
        }
    }
    g_us += us;
    g_frames += 1;
    for (const auto& s : g_list)
        g_shownFrames += s.shown ? 1 : 0;
    if (aFrame % CostLogEvery == 0 && g_frames)
    {
        Log("Surfaces: %zu surface(s), %u shown-frames in the last %u frames, %.1f us a frame (the camera and %zu transform read(s))",
            g_list.size(), g_shownFrames, g_frames, g_us / g_frames, g_list.size());
        g_us = 0;
        g_frames = g_shownFrames = 0;
    }
}

void CollectSurfaceDraws(std::vector<SurfaceDraw>& aOut)
{
    aOut.clear();
    std::scoped_lock lock(g_mutex);
    for (const auto& s : g_list)
    {
        SurfaceDraw d;
        d.window = s.window;
        d.flat = s.flat;
        d.shown = s.shown;
        for (int n = 0; n < 4; ++n)
        {
            d.x[n] = s.clip[n].x;
            d.y[n] = s.clip[n].y;
            d.w[n] = s.clip[n].w;
        }
        aOut.push_back(d);
    }
}

std::vector<SurfaceInput> SurfaceInputs()
{
    std::vector<SurfaceInput> out;
    std::scoped_lock lock(g_mutex);
    for (const auto& s : g_list)
    {
        if (!s.input)
            continue;
        SurfaceInput in;
        in.window = s.window;
        in.flat = s.flat;
        surface::Homography m;
        in.live = s.shown && surface::FacesCamera(s.clip) && surface::FaceMap(s.clip, m);
        in.depth = (s.clip[0].w + s.clip[1].w + s.clip[2].w + s.clip[3].w) / 4;
        const float parts[8] = {m.a, m.b, m.c, m.d, m.e, m.f, m.g, m.h};
        std::copy(parts, parts + 8, in.m);
        out.push_back(in);
    }
    return out;
}

std::vector<uint32_t> SurfaceWindows()
{
    std::vector<uint32_t> out;
    std::scoped_lock lock(g_mutex);
    for (const auto& s : g_list)
        out.push_back(s.window);
    return out;
}

void ClearSurfaces()
{
    std::scoped_lock lock(g_mutex);
    if (!g_list.empty())
        Log("Surfaces: cleared");
    g_list.clear();
}
} // namespace rednode::overlay::detail
