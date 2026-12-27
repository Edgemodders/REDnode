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

// ---------- a point on the face (#78) ----------
//
// A flat rectangle seen in perspective is a homography of the unit square: the four corners on
// screen fix it, and its inverse takes a point on screen back to the point of the picture (u
// across from the left, v down from the top, both 0 to 1 on the face). The GPU's perspective-
// correct drawing of the two triangles lands on the same map, since the face is flat.

struct Homography
{
    // x = (a u + b v + c) / (g u + h v + 1), y = (d u + e v + f) / (g u + h v + 1)
    float a = 1, b = 0, c = 0, d = 0, e = 1, f = 0, g = 0, h = 0;
};

// The corners on screen in NDC (x/w, y/w), in strip order: top left, top right, bottom left,
// bottom right. False when they are degenerate (the face seen edge on).
inline bool FaceMap(const std::array<Clip, 4>& aClip, Homography& aOut)
{
    float px[4], py[4]; // Heckbert's order: (0,0) TL, (1,0) TR, (1,1) BR, (0,1) BL
    const int order[4] = {0, 1, 3, 2};
    for (int n = 0; n < 4; ++n)
    {
        const Clip& c = aClip[order[n]];
        if (c.w <= 0)
            return false;
        px[n] = c.x / c.w;
        py[n] = c.y / c.w;
    }
    const float sx = px[0] - px[1] + px[2] - px[3];
    const float sy = py[0] - py[1] + py[2] - py[3];
    Homography m;
    if (std::fabs(sx) < 1e-9f && std::fabs(sy) < 1e-9f)
    {
        m = {px[1] - px[0], px[3] - px[0], px[0], py[1] - py[0], py[3] - py[0], py[0], 0, 0};
    }
    else
    {
        const float dx1 = px[1] - px[2], dx2 = px[3] - px[2], dy1 = py[1] - py[2], dy2 = py[3] - py[2];
        const float den = dx1 * dy2 - dx2 * dy1;
        if (std::fabs(den) < 1e-12f)
            return false;
        m.g = (sx * dy2 - dx2 * sy) / den;
        m.h = (dx1 * sy - sx * dy1) / den;
        m.a = px[1] - px[0] + m.g * px[1];
        m.b = px[3] - px[0] + m.h * px[3];
        m.c = px[0];
        m.d = py[1] - py[0] + m.g * py[1];
        m.e = py[3] - py[0] + m.h * py[3];
        m.f = py[0];
    }
    // A face squashed to a line or a point (seen edge on) has no inverse.
    const float det = m.a * (m.e - m.f * m.h) - m.b * (m.d - m.f * m.g) + m.c * (m.d * m.h - m.e * m.g);
    if (std::fabs(det) < 1e-12f)
        return false;
    aOut = m;
    return true;
}

// The point of the picture under an NDC point: u, v (0 to 1 on the face; outside it beyond).
// False when the map cannot be inverted there.
inline bool ToFace(const Homography& m, float aX, float aY, float& aU, float& aV)
{
    // The adjugate of [[a b c] [d e f] [g h 1]].
    const float A = m.e - m.f * m.h, B = m.c * m.h - m.b, C = m.b * m.f - m.c * m.e;
    const float D = m.f * m.g - m.d, E = m.a - m.c * m.g, F = m.c * m.d - m.a * m.f;
    const float G = m.d * m.h - m.e * m.g, H = m.b * m.g - m.a * m.h, I = m.a * m.e - m.b * m.d;
    const float w = G * aX + H * aY + I;
    if (std::fabs(w) < 1e-12f)
        return false;
    aU = (A * aX + B * aY + C) / w;
    aV = (D * aX + E * aY + F) / w;
    return true;
}

// The face is turned toward the camera: seen from in front its top right is to the right of its
// top left and its bottom left below it (NDC y goes up), so the corners wind one way; turned away
// they show mirrored and wind the other.
inline bool FacesCamera(const std::array<Clip, 4>& aClip)
{
    const float x0 = aClip[0].x / aClip[0].w, y0 = aClip[0].y / aClip[0].w;
    const float x1 = aClip[1].x / aClip[1].w, y1 = aClip[1].y / aClip[1].w;
    const float x2 = aClip[2].x / aClip[2].w, y2 = aClip[2].y / aClip[2].w;
    return (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0) < 0;
}
} // namespace rednode::overlay::surface
