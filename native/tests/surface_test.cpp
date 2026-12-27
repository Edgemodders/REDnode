// Tests for a window drawn on a surface in the world (src/overlay/surface.hpp, #67 R67-1): the
// face's corners from an entity's transform, and their clip-space places. No game needed.
//
//   .\tools\build-native.ps1 builds and runs it.

#include "../src/overlay/surface.hpp"

#include <cmath>
#include <cstdio>

using namespace rednode::overlay;
using namespace rednode::overlay::surface;

namespace
{
int g_failed = 0;

void Check(bool aOk, const char* aWhat)
{
    std::printf("%s %s\n", aOk ? "ok  " : "FAIL", aWhat);
    if (!aOk)
        ++g_failed;
}

bool Near(float a, float b, float tol = 1e-3f)
{
    return std::fabs(a - b) <= tol;
}

bool NearVec(const Vec& a, float x, float y, float z)
{
    return Near(a.x, x) && Near(a.y, y) && Near(a.z, z);
}

// A camera at the origin looking along +Y, 90 degrees vertical, a square view.
pins::Camera Straight()
{
    pins::Camera c;
    c.fovDeg = 90;
    c.aspect = 1;
    c.valid = true;
    return c;
}

Quat AboutZ(float aDeg)
{
    const float h = aDeg * 3.14159265f / 360.0f;
    return {0, 0, std::sin(h), std::cos(h)};
}
} // namespace

int main()
{
    // Rotate: a quarter turn about +Z takes +X to +Y.
    {
        const Vec v = Rotate(AboutZ(90), {1, 0, 0});
        Check(NearVec(v, 0, 1, 0), "a quarter turn about +Z takes +X to +Y");
    }

    // FromEuler: yaw alone is a turn about +Z; pitch alone about +X; roll alone about +Y.
    {
        Check(NearVec(Rotate(FromEuler(90, 0, 0), {1, 0, 0}), 0, 1, 0), "yaw 90 takes +X to +Y");
        Check(NearVec(Rotate(FromEuler(0, 90, 0), {0, 1, 0}), 0, 0, 1), "pitch 90 takes +Y to +Z");
        Check(NearVec(Rotate(FromEuler(0, 0, 90), {0, 0, 1}), 1, 0, 0), "roll 90 takes +Z to +X");
    }

    // Corners: a 2 x 2 face 2 m in front of the camera, no turns, facing the camera.
    Face face;
    face.width = 2;
    face.height = 2;
    {
        const auto c = Corners({0, 2, 0}, {}, face);
        Check(NearVec(c[0], -1, 2, 1), "top left is left and up");
        Check(NearVec(c[1], 1, 2, 1), "top right");
        Check(NearVec(c[2], -1, 2, -1), "bottom left");
        Check(NearVec(c[3], 1, 2, -1), "bottom right");
    }

    // The offset is in the entity's frame: an entity turned a quarter about +Z carries it round.
    {
        Face f = face;
        f.offset = {1, 0, 0};
        const auto c = Corners({0, 0, 0}, AboutZ(90), f);
        const float cx = (c[0].x + c[3].x) / 2, cy = (c[0].y + c[3].y) / 2;
        Check(Near(cx, 0) && Near(cy, 1), "the offset turns with the entity");
    }

    // The face's own turn: a half turn about +Z flips left and right.
    {
        Face f = face;
        f.rotation = AboutZ(180);
        const auto c = Corners({0, 2, 0}, {}, f);
        Check(NearVec(c[0], 1, 2, 1), "the face's own turn moves its corners");
    }

    // Project: the 2 x 2 face 2 m away fills half the view each way, w is the depth.
    {
        std::array<Clip, 4> clip;
        const bool ok = Project(Straight(), Corners({0, 2, 0}, {}, face), 0, pins::FovMode::Vertical, clip);
        Check(ok, "a face in front is drawn");
        Check(Near(clip[0].x / clip[0].w, -0.5f) && Near(clip[0].y / clip[0].w, 0.5f), "top left at NDC (-0.5, 0.5)");
        Check(Near(clip[3].x / clip[3].w, 0.5f) && Near(clip[3].y / clip[3].w, -0.5f), "bottom right at NDC (0.5, -0.5)");
        Check(Near(clip[0].w, 2), "w is the depth in metres");
    }

    // A face tilted away: its far edge has the larger w, so the GPU shrinks it with perspective.
    {
        Face f = face;
        f.rotation = FromEuler(0, -60, 0); // the top leans away from the camera
        std::array<Clip, 4> clip;
        Project(Straight(), Corners({0, 3, 0}, {}, f), 0, pins::FovMode::Vertical, clip);
        Check(clip[0].w > clip[2].w, "the top, leaning away, is deeper than the bottom");
        const float topWidth = clip[1].x / clip[1].w - clip[0].x / clip[0].w;
        const float bottomWidth = clip[3].x / clip[3].w - clip[2].x / clip[2].w;
        Check(topWidth < bottomWidth, "and drawn narrower");
    }

    // A field of view of its own: 60 degrees in place of 90 draws the face larger.
    {
        std::array<Clip, 4> wide, narrow;
        Project(Straight(), Corners({0, 2, 0}, {}, face), 0, pins::FovMode::Vertical, wide);
        Project(Straight(), Corners({0, 2, 0}, {}, face), 60, pins::FovMode::Vertical, narrow);
        Check(narrow[3].x / narrow[3].w > wide[3].x / wide[3].w, "a narrower field of view draws it larger");
    }

    // Behind the camera, or a corner through the near plane: not drawn.
    {
        std::array<Clip, 4> clip;
        Check(!Project(Straight(), Corners({0, -2, 0}, {}, face), 0, pins::FovMode::Vertical, clip), "a face behind is not drawn");
        Check(!Project(Straight(), Corners({0, 0.5f, 0}, AboutZ(90), face), 0, pins::FovMode::Vertical, clip),
              "a face crossing the near plane is not drawn");
    }

    // #78: a point on screen back to the point of the picture, for clicks on the face.
    {
        // A point of the face in the world: u across from the top left, v down from it.
        auto onFace = [](const std::array<Vec, 4>& c, float u, float v) {
            return Vec{c[0].x + u * (c[1].x - c[0].x) + v * (c[2].x - c[0].x), c[0].y + u * (c[1].y - c[0].y) + v * (c[2].y - c[0].y),
                       c[0].z + u * (c[1].z - c[0].z) + v * (c[2].z - c[0].z)};
        };
        auto roundTrip = [&](const Face& f, const Vec& at, float u, float v, float& gotU, float& gotV) {
            const auto corners = Corners(at, {}, f);
            std::array<Clip, 4> clip;
            Homography m;
            if (!Project(Straight(), corners, 0, pins::FovMode::Vertical, clip) || !FaceMap(clip, m))
                return false;
            const Vec p = onFace(corners, u, v);
            const auto s = pins::Project(Straight(), p.x, p.y, p.z, pins::FovMode::Vertical);
            return ToFace(m, s.ndcX, s.ndcY, gotU, gotV);
        };
        float u = -1, v = -1;
        Check(roundTrip(face, {0, 2, 0}, 0.5f, 0.5f, u, v) && Near(u, 0.5f) && Near(v, 0.5f), "a face straight on: its centre is (0.5, 0.5)");
        Check(roundTrip(face, {0, 2, 0}, 0, 0, u, v) && Near(u, 0) && Near(v, 0), "its top left is (0, 0)");
        Check(roundTrip(face, {0, 2, 0}, 1, 1, u, v) && Near(u, 1) && Near(v, 1), "its bottom right is (1, 1)");
        Check(roundTrip(face, {0, 2, 0}, 0.25f, 0.8f, u, v) && Near(u, 0.25f) && Near(v, 0.8f), "a point a quarter across and 0.8 down maps back");

        // Tilted away with perspective: the map is not linear on screen, and still lands exactly.
        Face tilted = face;
        tilted.rotation = FromEuler(25, -60, 10);
        Check(roundTrip(tilted, {0.3f, 3, -0.2f}, 0.5f, 0.5f, u, v) && Near(u, 0.5f) && Near(v, 0.5f), "tilted: its centre is (0.5, 0.5)");
        Check(roundTrip(tilted, {0.3f, 3, -0.2f}, 0.9f, 0.15f, u, v) && Near(u, 0.9f) && Near(v, 0.15f), "tilted: a point near its top right maps back");
        {
            // The screen half-way between the top and bottom edges is not the face's middle row.
            const auto corners = Corners({0, 3, 0}, {}, tilted);
            std::array<Clip, 4> clip;
            Homography m;
            Project(Straight(), corners, 0, pins::FovMode::Vertical, clip);
            FaceMap(clip, m);
            const float midX = (clip[0].x / clip[0].w + clip[1].x / clip[1].w + clip[2].x / clip[2].w + clip[3].x / clip[3].w) / 4;
            const float midY = (clip[0].y / clip[0].w + clip[1].y / clip[1].w + clip[2].y / clip[2].w + clip[3].y / clip[3].w) / 4;
            ToFace(m, midX, midY, u, v);
            Check(!Near(v, 0.5f, 0.01f), "tilted: the corners' average on screen is not the face's centre (perspective)");
        }

        // Off the face: outside 0 to 1.
        {
            const auto corners = Corners({0, 2, 0}, {}, face);
            std::array<Clip, 4> clip;
            Homography m;
            Project(Straight(), corners, 0, pins::FovMode::Vertical, clip);
            FaceMap(clip, m);
            ToFace(m, 0.9f, 0.9f, u, v);
            Check(u > 1 || v < 0, "a point beside the face falls outside 0 to 1");
        }

        // Turned toward the camera or away from it.
        {
            std::array<Clip, 4> clip;
            Project(Straight(), Corners({0, 2, 0}, {}, face), 0, pins::FovMode::Vertical, clip);
            Check(FacesCamera(clip), "a face whose picture faces -Y, in front of a camera looking along +Y, faces it");
            Project(Straight(), Corners({0, 2, 0}, AboutZ(180), face), 0, pins::FovMode::Vertical, clip);
            Check(!FacesCamera(clip), "the same face turned half round shows its back");
        }

        // Seen edge on: no map.
        {
            std::array<Clip, 4> clip{};
            clip[0] = {0, 0, 1};
            clip[1] = {0, 0, 1};
            clip[2] = {0, 0, 1};
            clip[3] = {0, 0, 1};
            Homography m;
            Check(!FaceMap(clip, m), "a face seen edge on has no map");
        }
    }

    std::printf(g_failed ? "%d failed\n" : "all passed\n", g_failed);
    return g_failed ? 1 : 0;
}
