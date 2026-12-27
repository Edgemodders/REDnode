// Spike S1 of the semi-native apps (docs/semi-native.md): where the game draws its own cursor, each
// frame. REDnodeCursor.reds wraps the game's CursorGameController.OnSetCursorPosition and hands
// each new position to REDnode_GameCursor (main.cpp), which lands here. While a package has asked
// for the probe ({"cmd":"cursor.probe","on":true,...}), the compositor draws REDnode's arrow, a
// copy, where the game's cursor is: a position in the cursor layer's own units turned into
// reference pixels by the probe's scale and offset (to be found by the spike: likely the ink's
// 3840 x 2160 reference). Shown over everything, or only while the copy's tip is over an overlay
// window ("over": true), which is approach B of the design. Every 15 frames the plugin tells the
// host {"event":"game-cursor"} with the last position and how many updates came in a second.

#include "overlay.hpp"

#include "json.hpp"

#include <atomic>
#include <cstdio>
#include <mutex>
#include <string>

namespace rednode::overlay::detail
{
namespace
{
std::atomic<float> g_x{0}, g_y{0};
std::atomic<uint64_t> g_seenMs{0};
std::atomic<uint32_t> g_updates{0}; // since the last event

struct Probe
{
    bool on = false;
    bool over = false; // draw the copy only while its tip is over an overlay window
    float scaleX = 0.5f, scaleY = 0.5f, offX = 0, offY = 0;
    float alpha = 0.75f;
};
std::mutex g_mutex;
Probe g_probe;
uint64_t g_lastEventMs = 0;
constexpr uint64_t StaleMs = 3000; // a position older than this is not drawn (no cursor on screen)
} // namespace

void NoteGameCursor(float aX, float aY)
{
    g_x.store(aX);
    g_y.store(aY);
    g_seenMs.store(NowMs());
    g_updates.fetch_add(1);
}

bool HandleGameCursorCommand(const std::string& aJson)
{
    if (aJson.find("\"cmd\":\"cursor.probe\"") == std::string::npos)
        return false;
    Probe p;
    p.on = aJson.find("\"on\":true") != std::string::npos;
    p.over = aJson.find("\"over\":true") != std::string::npos;
    double v = 0;
    if (json::Number(aJson, "scaleX", v))
        p.scaleX = float(v);
    if (json::Number(aJson, "scaleY", v))
        p.scaleY = float(v);
    if (json::Number(aJson, "offX", v))
        p.offX = float(v);
    if (json::Number(aJson, "offY", v))
        p.offY = float(v);
    if (json::Number(aJson, "alpha", v))
        p.alpha = float(v);
    std::scoped_lock lock(g_mutex);
    if (p.on != g_probe.on)
        Log("Game cursor: the probe is %s", p.on ? "on" : "off");
    g_probe = p;
    return true;
}

bool GameCursorProbeOn()
{
    std::scoped_lock lock(g_mutex);
    return g_probe.on;
}

bool GameCursorCopy(float& aRefX, float& aRefY, float& aAlpha)
{
    Probe p;
    {
        std::scoped_lock lock(g_mutex);
        p = g_probe;
    }
    const uint64_t seen = g_seenMs.load();
    if (!p.on || !seen || NowMs() - seen > StaleMs)
        return false;
    aRefX = g_x.load() * p.scaleX + p.offX;
    aRefY = g_y.load() * p.scaleY + p.offY;
    aAlpha = p.alpha;
    if (p.over && !WindowUnder(aRefX, aRefY))
        return false;
    return true;
}

void UpdateGameCursor(uint64_t aFrame)
{
    if (aFrame % 15 != 0 || !GameCursorProbeOn())
        return;
    const uint64_t now = NowMs();
    const uint64_t since = g_lastEventMs ? now - g_lastEventMs : 0;
    g_lastEventMs = now;
    const uint32_t updates = g_updates.exchange(0);
    const uint64_t seen = g_seenMs.load();
    char buf[256];
    std::snprintf(buf, sizeof(buf),
                  "{\"event\":\"game-cursor\",\"x\":%.1f,\"y\":%.1f,\"ageMs\":%llu,\"updates\":%u,\"overMs\":%llu}",
                  g_x.load(), g_y.load(), (unsigned long long)(seen ? now - seen : 0), updates, (unsigned long long)since);
    SendJson(buf);
}

void ClearGameCursor()
{
    std::scoped_lock lock(g_mutex);
    g_probe = Probe{};
    g_seenMs.store(0);
}
} // namespace rednode::overlay::detail
