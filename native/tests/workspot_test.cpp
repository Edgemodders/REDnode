// workspot.hpp: SendJumpCommandEnt's code read from made-up bytes, and with REDNODE_GAME_EXE set to
// Cyberpunk2077.exe's path, found in the real exe (reads only).

#include "../src/overlay/workspot.hpp"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

using namespace rednode::overlay::workspot;

namespace
{
int g_failed = 0;
void Check(bool aOk, const char* aWhat)
{
    std::printf("%s %s\n", aOk ? "  ok  " : "  FAIL", aWhat);
    if (!aOk)
        ++g_failed;
}

void Put32(std::vector<uint8_t>& aCode, size_t aAt, int32_t aValue)
{
    std::memcpy(aCode.data() + aAt, &aValue, 4);
}

std::vector<uint8_t> Made(size_t aBefore)
{
    std::vector<uint8_t> c(HandlerSize, 0x90);
    for (size_t k = 0; k < PieceSize; ++k)
        c[aBefore + k] = Piece[k] == X ? 0x11 : static_cast<uint8_t>(Piece[k]);
    c[aBefore + 0x03] = 0x40;
    c[aBefore + 0x07] = 0x78;
    Put32(c, aBefore + 0x14, 0x1F0);
    c[aBefore + 0x80] = 0x48;
    Put32(c, aBefore + 0x25, 0x100);
    Put32(c, aBefore + 0x2C, 0x2000);
    Put32(c, aBefore + 0x43, 0x3000);
    Put32(c, aBefore + 0x82, -0x14CC4C);
    Put32(c, aBefore + 0x9F, -0x162E89);
    return c;
}
} // namespace

int main()
{
    {
        Check(PieceSize == 0xA3, "the piece is 0xA3 bytes");
        auto c = Made(0xC6);
        auto r = ReadHandler(c.data(), c.size());
        Check(r.ok && r.at == 0xC6, "a 2.51-shaped function reads");
        Check(r.holder == 0x40 && r.world == 0x78 && r.system == 0x1F0 && r.entityId == 0x48, "the way to the system");
        Check(r.alloc == 0xC6 + 0x29 + 0x100 && r.vtable == 0xC6 + 0x30 + 0x2000, "the alloc and the vtable");
        Check(static_cast<int64_t>(r.send) == 0xC6 + 0x86 - 0x14CC4C, "the queue's function, before this one");
        Check(static_cast<int64_t>(r.release) == 0xC6 + 0xA3 - 0x162E89, "the free");
    }
    {
        auto c = Made(0xC6);
        c[0xC6 + 0x23] = 0x38;
        Check(!ReadHandler(c.data(), c.size()).ok, "a command of another size is refused");
    }
    {
        auto c = Made(0xC6);
        c[0xC6 + 0x5B] = 0x28;
        Check(!ReadHandler(c.data(), c.size()).ok, "a time at another place is refused");
    }
    {
        auto c = Made(0xC6);
        Check(!ReadHandler(c.data(), 0x120).ok, "too few bytes is refused");
    }

#pragma warning(suppress : 4996)
    if (const char* exe = std::getenv("REDNODE_GAME_EXE"))
    {
        std::ifstream f(exe, std::ios::binary);
        std::vector<uint8_t> all((std::istreambuf_iterator<char>(f)), {});
        size_t n = 0;
        for (size_t i = 0; i + PieceSize <= all.size(); ++i)
        {
            if (all[i] != 0x48 || all[i + 1] != 0x8B || all[i + 2] != 0x46)
                continue;
            const auto r = ReadHandler(all.data() + i, PieceSize);
            if (!r.ok)
                continue;
            ++n;
            std::printf("  file +0x%zx: +0x%x +0x%x +0x%x, id +0x%x\n", i, r.holder, r.world, r.system, r.entityId);
        }
        Check(n == 1, "the piece is in the exe once");
    }
    else
        std::printf("  (set REDNODE_GAME_EXE to check the game exe)\n");

    std::printf("%s\n", g_failed ? "Workspot tests failed" : "Workspot tests passed");
    return g_failed ? 1 : 0;
}
