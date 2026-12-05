#pragma once
// A window drawn on a surface in the world (#67, spike R67-1, route C): a rectangle held in an
// entity's own frame (such as the phone in V's hand), its four corners placed in the world each
// frame from the entity's transform, and projected with the game's camera into clip space. The
// compositor draws the window's picture onto those corners; giving the GPU each corner's w keeps
// the picture's perspective right across the face.
//
// Header-only and free of the game, so native/tests/surface_test.cpp checks it.
//
// The rectangle: `size` metres wide (along its own +X) and high (its own +Z), centred on `offset`
// (metres, in the entity's frame), turned by `rotation` (a quaternion, in the entity's frame). Its
// picture faces its own -Y: seen from in front, the page's top left is at (-w/2, 0, +h/2).

#include "pins.hpp"

#include <array>
#include <cmath>

namespace rednode::overlay::surface
{
struct Quat
{
    float i = 0, j = 0, k = 0, r = 1;
};

struct Vec
{
    float x = 0, y = 0, z = 0;
};

// v rotated by q.
inline Vec Rotate(const Quat& q, const Vec& v)
{
    const float tx = 2 * (q.j * v.z - q.k * v.y);
    const float ty = 2 * (q.k * v.x - q.i * v.z);
    const float tz = 2 * (q.i * v.y - q.j * v.x);
    return {v.x + q.r * tx + (q.j * tz - q.k * ty), v.y + q.r * ty + (q.k * tx - q.i * tz), v.z + q.r * tz + (q.i * ty - q.j * tx)};
}

inline Quat Mul(const Quat& a, const Quat& b)
{
    return {a.r * b.i + a.i * b.r + a.j * b.k - a.k * b.j, a.r * b.j - a.i * b.k + a.j * b.r + a.k * b.i,
            a.r * b.k + a.i * b.j - a.j * b.i + a.k * b.r, a.r * b.r - a.i * b.i - a.j * b.j - a.k * b.k};
}

// Yaw about +Z, then pitch about +X, then roll about +Y, in degrees (the game's EulerAngles order
// is unverified; the spike's sliders only need some fixed order).
inline Quat FromEuler(float aYaw, float aPitch, float aRoll)
{
    const float d = 3.14159265f / 360.0f; // half angle, in radians per degree
    const Quat yaw{0, 0, std::sin(aYaw * d), std::cos(aYaw * d)};
    const Quat pitch{std::sin(aPitch * d), 0, 0, std::cos(aPitch * d)};
    const Quat roll{0, std::sin(aRoll * d), 0, std::cos(aRoll * d)};
    return Mul(Mul(yaw, pitch), roll);
}

struct Face
{
    Vec offset;
    Quat rotation;
    float width = 0.07f, height = 0.14f; // metres: about a phone's screen
};

// The corners in the world, in strip order: top left, top right, bottom left, bottom right.
inline std::array<Vec, 4> Corners(const Vec& aAt, const Quat& aTurn, const Face& aFace)
{
    const float hw = aFace.width * 0.5f, hh = aFace.height * 0.5f;
    const Vec local[4] = {{-hw, 0, hh}, {hw, 0, hh}, {-hw, 0, -hh}, {hw, 0, -hh}};
    std::array<Vec, 4> out;
    for (int n = 0; n < 4; ++n)
    {
        const Vec onFace = Rotate(aFace.rotation, local[n]);
        const Vec inEntity{aFace.offset.x + onFace.x, aFace.offset.y + onFace.y, aFace.offset.z + onFace.z};
        const Vec inWorld = Rotate(aTurn, inEntity);
        out[n] = {aAt.x + inWorld.x, aAt.y + inWorld.y, aAt.z + inWorld.z};
    }
    return out;
}

// Clip space for one corner: x and y are NDC times w, w the depth in metres. Drawing x/w, y/w with
// w per vertex is what makes the GPU interpolate the picture with perspective.
struct Clip
{
    float x = 0, y = 0, w = 0;
};

// The nearest a corner may be to the camera and still be drawn (pins::Project holds nearer points
// at this depth, which would bend the face).
constexpr float NearDepth = 0.05f;

// False when any corner is behind (or too close to) the camera: the face is not drawn then.
// aFovDeg overrides the camera's field of view when above 0 (the first-person view draws V's arms
// and what V holds with a field of view of its own, the spike's question 4).
inline bool Project(const pins::Camera& aCam, const std::array<Vec, 4>& aCorners, float aFovDeg, pins::FovMode aMode,
                    std::array<Clip, 4>& aOut)
{
    pins::Camera cam = aCam;
    if (aFovDeg > 0)
        cam.fovDeg = aFovDeg;
    for (int n = 0; n < 4; ++n)
    {
        const auto p = pins::Project(cam, aCorners[n].x, aCorners[n].y, aCorners[n].z, aMode);
        if (p.depth < NearDepth)
            return false;
        aOut[n] = {p.ndcX * p.depth, p.ndcY * p.depth, p.depth};
    }
    return true;
}
} // namespace rednode::overlay::surface
