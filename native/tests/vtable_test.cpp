// Unit tests for vtable.hpp: a slot found beside a known one in a made-up image. With
// REDNODE_GAME_EXE set to Cyberpunk2077.exe's path, also finds the streaming sector's deleting
// destructor beside OnReady (its address from cyberpunk2077_addresses.json beside the exe).

#include "../src/overlay/bones.hpp"
#include "../src/overlay/vtable.hpp"

#include <Windows.h>

#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

using namespace rednode::overlay::vtable;

namespace
{
int g_failed = 0;

void Check(bool aOk, const char* aWhat)
{
    std::printf("%s %s\n", aOk ? "  ok  " : "  FAIL", aWhat);
    if (!aOk)
        g_failed++;
}

void MadeUp()
{
    static uint8_t code[256];
    alignas(8) static uint64_t data[32] = {};
    const auto c = reinterpret_cast<uint64_t>(code);
    std::vector<Range> codeRanges{{code, code + sizeof(code)}};
    std::vector<Range> dataRanges{{reinterpret_cast<const uint8_t*>(data), reinterpret_cast<const uint8_t*>(data + 32)}};
    const uint64_t onReady = c + 0x50;
    // A table with OnReady at slot 5 and its destructor at slot 3.
    for (int s = 0; s < 8; ++s)
        data[2 + s] = c + 0x10 * s;
    data[2 + 3] = c + 0x33;
    data[2 + 5] = onReady;
    // OnReady's address again where slot 0 to 4 are not code: not a vtable.
    data[20] = 7;
    data[25] = onReady;
    int count = 0;
    Check(SlotBeside(dataRanges, codeRanges, onReady, 5, 3, &count) == c + 0x33 && count == 1,
          "the slot beside a known one, in the only table that has it");
    data[14] = c;
    data[15] = c;
    data[16] = c;
    data[17] = c + 0x44;
    data[18] = c;
    data[19] = onReady;
    Check(SlotBeside(dataRanges, codeRanges, onReady, 5, 3, &count) == 0 && count == 2, "two tables: none chosen");
    Check(SlotBeside(dataRanges, codeRanges, c + 0x99, 5, 3, &count) == 0 && count == 0, "no table: none");
}

uint32_t OffsetOf(const std::wstring& aExe, const char* aHash)
{
    const auto dir = aExe.substr(0, aExe.find_last_of(L"\\/") + 1);
    std::ifstream in(dir + L"cyberpunk2077_addresses.json", std::ios::binary);
    std::stringstream ss;
    ss << in.rdbuf();
    const std::string text = ss.str();
    const auto at = text.find(std::string("\"") + aHash + "\"");
    if (at == std::string::npos)
        return 0;
    const auto off = text.find("\"offset\"", at);
    const auto colon = text.find(':', text.find('"', off + 8) + 1);
    return off == std::string::npos || colon == std::string::npos
               ? 0
               : static_cast<uint32_t>(std::stoul(text.substr(colon + 1, 8), nullptr, 16));
}

void RealExe()
{
    wchar_t exe[MAX_PATH];
    if (!GetEnvironmentVariableW(L"REDNODE_GAME_EXE", exe, MAX_PATH))
    {
        std::printf("  (set REDNODE_GAME_EXE to check the game exe)\n");
        return;
    }
    HMODULE mapped = LoadLibraryExW(exe, nullptr, LOAD_LIBRARY_AS_IMAGE_RESOURCE);
    Check(mapped != nullptr, "the game exe maps");
    if (!mapped)
        return;
    const auto* image = reinterpret_cast<const uint8_t*>(reinterpret_cast<uintptr_t>(mapped) & ~uintptr_t{3});
    const auto* nt =
        reinterpret_cast<const IMAGE_NT_HEADERS64*>(image + reinterpret_cast<const IMAGE_DOS_HEADER*>(image)->e_lfanew);
    const IMAGE_SECTION_HEADER* section = IMAGE_FIRST_SECTION(nt);
    std::vector<Range> code, data;
    uint32_t firstSection = 0;
    for (WORD i = 0; i < nt->FileHeader.NumberOfSections; i++, section++)
    {
        const Range r{image + section->VirtualAddress, image + section->VirtualAddress + section->Misc.VirtualSize};
        if (i == 0)
            firstSection = section->VirtualAddress;
        if (section->Characteristics & IMAGE_SCN_MEM_EXECUTE)
            code.push_back(r);
        else if (std::strncmp(reinterpret_cast<const char*>(section->Name), ".rdata", 8) == 0)
            data.push_back(r);
    }
    // The mapped image keeps the exe's preferred base in its pointers only after relocation, and
    // an image resource is not relocated: its vtables hold addresses at the preferred base.
    const uint64_t preferred = nt->OptionalHeader.ImageBase;
    const uint32_t onReadyRva = OffsetOf(exe, "3972601611") + firstSection;
    Check(onReadyRva > firstSection, "OnReady's address in the address list");
    std::vector<Range> codeAtBase;
    for (const auto& r : code)
        codeAtBase.push_back({reinterpret_cast<const uint8_t*>(preferred + (r.begin - image)),
                              reinterpret_cast<const uint8_t*>(preferred + (r.end - image))});
    int count = 0;
    const uint64_t dtor = SlotBeside(data, codeAtBase, preferred + onReadyRva, 5, 3, &count);
    std::printf("  OnReady +0x%x, tables %d, slot 3 +0x%llx\n", onReadyRva, count,
                static_cast<unsigned long long>(dtor ? dtor - preferred : 0));
    Check(count == 1 && dtor != 0, "one vtable holds OnReady at slot 5");
    if (onReadyRva == 0xe682d0)
        Check(dtor - preferred == 0xe68110, "2.51: the deleting destructor at +0xe68110 (static reading)");
    if (onReadyRva == 0x699b04)
        Check(dtor - preferred == 0xcbcf08, "2.5: the deleting destructor at +0xcbcf08 (static reading)");
    // N2d: the streaming worker WorkerDetour hooks, found by its pattern (worldnodes.cpp
    // StreamWorkerPattern; unique in 2.51 at +0xfb5740, absent in 2.5).
    const char* worker = "48 89 5C 24 10 48 89 6C 24 18 48 89 74 24 20 57 48 83 EC 50 44 8B 41 08 45 33 D2 48 8B 11 4C 8B C9 "
                         "0F 29 7C 24 30 F3 0F 10 79 28";
    int workers = 0;
    const uint8_t* at = nullptr;
    for (const auto& c : code)
    {
        int n = 0;
        const uint8_t* f = rednode::overlay::bones::FindPattern(c.begin, c.end, worker, &n);
        workers += n;
        if (f && !at)
            at = f;
    }
    std::printf("  streaming worker: %d match(es)%s\n", workers, at ? "" : " (none: 2.5 has none)");
    if (onReadyRva == 0xe682d0)
        Check(workers == 1 && at && static_cast<uint64_t>(at - image) == 0xfb5740, "2.51: the streaming worker at +0xfb5740, once");
    FreeLibrary(mapped);
}
} // namespace

int main()
{
    MadeUp();
    RealExe();
    if (g_failed)
    {
        std::printf("%d failure(s)\n", g_failed);
        return 1;
    }
    std::printf("vtable tests passed\n");
    return 0;
}
