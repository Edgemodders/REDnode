// Finding a virtual function by a neighbour in its vtable (world node registry on game 2.51).
//
// Game 2.51's address list has no hash for the streaming sector's destructor, and 2.51 builds it
// into the sector's deleting destructor (the vtable's slot 3, as on 2.5, where slot 3 calls the
// destructor). OnReady still has a hash, and sits in the same vtable at slot 5 on 2.5 and 2.51.
// So the deleting destructor is found by looking for the one vtable that holds OnReady at slot 5:
// every 8-byte place in the image's .rdata that holds OnReady's address, its slot 0 to slot 5
// all pointing into code (a static reading of 2.51: vtable +0x45654a8, slot 3 +0xe68110). Header only, so native/tests/vtable_test.cpp checks it with a
// made-up image and, with REDNODE_GAME_EXE set, the real exe.

#pragma once

#include <cstdint>
#include <cstring>
#include <vector>

namespace rednode::overlay::vtable
{
struct Range
{
    const uint8_t* begin;
    const uint8_t* end;
};

inline bool InCode(const std::vector<Range>& aCode, uint64_t aAddress)
{
    for (const auto& r : aCode)
    {
        if (aAddress >= reinterpret_cast<uint64_t>(r.begin) && aAddress < reinterpret_cast<uint64_t>(r.end))
            return true;
    }
    return false;
}

// The address in slot aWant of the one vtable in aData whose slot aKnownSlot holds aKnown, with
// every slot from 0 to the larger of the two pointing into aCode. 0 when there is none or more
// than one (aCount says how many). aKnown is an address as the image is mapped.
inline uint64_t SlotBeside(const std::vector<Range>& aData, const std::vector<Range>& aCode, uint64_t aKnown,
                           int aKnownSlot, int aWant, int* aCount = nullptr)
{
    const int last = aKnownSlot > aWant ? aKnownSlot : aWant;
    uint64_t found = 0;
    int count = 0;
    for (const auto& r : aData)
    {
        const auto first = (reinterpret_cast<uint64_t>(r.begin) + 7) & ~uint64_t{7};
        for (uint64_t at = first; at + 8 <= reinterpret_cast<uint64_t>(r.end); at += 8)
        {
            uint64_t v;
            std::memcpy(&v, reinterpret_cast<const void*>(at), 8);
            if (v != aKnown)
                continue;
            const uint64_t table = at - static_cast<uint64_t>(aKnownSlot) * 8;
            if (table < reinterpret_cast<uint64_t>(r.begin) || table + static_cast<uint64_t>(last + 1) * 8 > reinterpret_cast<uint64_t>(r.end))
                continue;
            bool code = true;
            uint64_t want = 0;
            for (int s = 0; s <= last && code; ++s)
            {
                uint64_t slot;
                std::memcpy(&slot, reinterpret_cast<const void*>(table + static_cast<uint64_t>(s) * 8), 8);
                code = InCode(aCode, slot);
                if (s == aWant)
                    want = slot;
            }
            if (!code)
                continue;
            ++count;
            found = want;
        }
    }
    if (aCount)
        *aCount = count;
    return count == 1 ? found : 0;
}
} // namespace rednode::overlay::vtable
