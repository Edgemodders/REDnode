#pragma once

// Reading the game's own SendJumpCommandEnt, for workspot.cpp (#68, docs/world.md "Pause, resume
// and a moment in a clip"). No game needed: tests/workspot_test.cpp checks it on made-up code, and
// on the real exe with REDNODE_GAME_EXE.
//
// The script call SendJumpCommandEnt(actor, entryId, instant) makes a jump command and hands it to
// the workspot system's signal queue. The command also has a start time inside the clip, which the
// script call always leaves at 0, and the same queue takes signals no script call sends: pause and
// resume. So the plugin reads, from that function's own code, how to reach the system, how a
// command is made and freed, and the queue's function, and sends commands of its own.
//
// Game 2.51's code (the function from its check of the actor on), every byte fixed but the ones
// marked: an address or an offset the plugin takes.

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace rednode::overlay::workspot
{
// How many bytes of the function to read (2.51's piece starts 0xC6 bytes in and is 0xA3 long).
constexpr size_t HandlerSize = 0x180;

// The jump command, as the code fills it.
constexpr size_t CommandSize = 0x30, CommandEntry = 0x08, CommandTag = 0x10, CommandAnim = 0x18, CommandInstant = 0x20,
                 CommandTime = 0x24, CommandFlag = 0x28;
// The signals (bits): a jump, a pause and a resume. Pause and resume come from the static reading
// of the system's update (+0x1d2f450 on 2.51), not from this code.
constexpr uint32_t SignalJump = 0x200, SignalPause = 0x400, SignalResume = 0x800;

struct HandlerCode
{
    bool ok = false;
    size_t at = 0;                                    // where the piece starts in the function
    uint8_t holder = 0, world = 0;                    // script object -> +holder -> +world -> +system
    uint32_t system = 0;                              // the workspot system's place
    uint8_t entityId = 0;                             // an entity's id, in the entity
    size_t alloc = 0, vtable = 0, noEntry = 0, send = 0, release = 0; // each target, from the function's start
};

constexpr int16_t X = -1;
constexpr int16_t Piece[] = {
    0x48, 0x8B, 0x46, X,                         // 00 mov rax, [rsi + holder]
    0x48, 0x8B, 0x48, X,                         // 04 mov rcx, [rax + world]
    0x48, 0x85, 0xC9, 0x0F, 0x84, X, X, X, X,    // 08 test rcx, rcx ; je
    0x48, 0x8B, 0xB9, X, X, X, X,                // 11 mov rdi, [rcx + system]
    0x48, 0x85, 0xFF, 0x0F, 0x84, X, X, X, X,    // 18 test rdi, rdi ; je
    0x8D, 0x4B, 0x30,                            // 21 lea ecx, [rbx + 30h]   the command's size
    0xE8, X, X, X, X,                            // 24 call alloc
    0x48, 0x8D, 0x0D, X, X, X, X,                // 29 lea rcx, [vtable]
    0x48, 0x89, 0x44, 0x24, 0x38,                // 30 mov [rsp+38h], rax
    0x41, 0xB9, 0x00, 0x02, 0x00, 0x00,          // 35 mov r9d, 200h          the signal: a jump
    0x44, 0x8B, 0xC3,                            // 3B mov r8d, ebx           no device
    0x48, 0x89, 0x08,                            // 3E mov [rax], rcx
    0x8B, 0x0D, X, X, X, X,                      // 41 mov ecx, [no entry]
    0x89, 0x48, 0x08,                            // 47 mov [rax+8], ecx
    0x48, 0x8B, 0xCF,                            // 4A mov rcx, rdi
    0xC6, 0x40, 0x20, 0x01,                      // 4D mov byte [rax+20h], 1
    0x48, 0x89, 0x58, 0x10,                      // 51 mov [rax+10h], rbx
    0x48, 0x89, 0x58, 0x18,                      // 55 mov [rax+18h], rbx
    0x89, 0x58, 0x24,                            // 59 mov [rax+24h], ebx     the time in the clip: 0
    0x88, 0x58, 0x28,                            // 5C mov [rax+28h], bl
    0x8B, 0x54, 0x24, 0x30,                      // 5F mov edx, [rsp+30h]
    0x89, 0x50, 0x08,                            // 63 mov [rax+8], edx       the entry
    0x0F, 0xB6, 0x54, 0x24, 0x68,                // 66 movzx edx, byte [rsp+68h]
    0x88, 0x50, 0x20,                            // 6B mov [rax+20h], dl      instant
    0x48, 0x8D, 0x44, 0x24, 0x38,                // 6E lea rax, [rsp+38h]
    0x48, 0x8B, 0x54, 0x24, 0x40,                // 73 mov rdx, [rsp+40h]
    0x48, 0x89, 0x44, 0x24, 0x20,                // 78 mov [rsp+20h], rax
    0x48, 0x8B, 0x52, X,                         // 7D mov rdx, [rdx + entity id]
    0xE8, X, X, X, X,                            // 81 call send
    0x48, 0x8B, 0x5C, 0x24, 0x38,                // 86 mov rbx, [rsp+38h]     left over: free it
    0x48, 0x85, 0xDB, 0x74, 0x13,                // 8B test rbx, rbx ; je
    0x48, 0x8B, 0x03, 0x33, 0xD2,                // 90 mov rax, [rbx] ; xor edx, edx
    0x48, 0x8B, 0xCB, 0xFF, 0x50, 0x10,          // 95 mov rcx, rbx ; call [rax+10h]
    0x48, 0x8B, 0xCB, 0xE8, X, X, X, X,          // 9B mov rcx, rbx ; call release
};
constexpr size_t PieceSize = sizeof(Piece) / sizeof(Piece[0]);

// The target of a rip-relative 32-bit displacement at aAt, whose instruction ends 4 bytes later.
inline size_t Target(const uint8_t* aCode, size_t aAt)
{
    int32_t rel;
    std::memcpy(&rel, aCode + aAt, 4);
    return static_cast<size_t>(static_cast<int64_t>(aAt) + 4 + rel);
}

// aCode: the start of SendJumpCommandEnt's native function, aSize bytes of it (HandlerSize).
// Targets are offsets from aCode, wrapped (a target before it is a large number): add them to it.
inline HandlerCode ReadHandler(const uint8_t* aCode, size_t aSize)
{
    HandlerCode r;
    for (size_t i = 0; i + PieceSize <= aSize; ++i)
    {
        size_t k = 0;
        while (k < PieceSize && (Piece[k] == X || static_cast<uint8_t>(Piece[k]) == aCode[i + k]))
            ++k;
        if (k != PieceSize)
            continue;
        const uint8_t* p = aCode + i;
        r.at = i;
        r.holder = p[0x03];
        r.world = p[0x07];
        std::memcpy(&r.system, p + 0x14, 4);
        r.entityId = p[0x80];
        r.alloc = Target(aCode, i + 0x25);
        r.vtable = Target(aCode, i + 0x2C);
        r.noEntry = Target(aCode, i + 0x43);
        r.send = Target(aCode, i + 0x82);
        r.release = Target(aCode, i + 0x9F);
        r.ok = r.holder < 0x80 && r.world < 0x80 && r.system < 0x10000;
        return r;
    }
    return r;
}
} // namespace rednode::overlay::workspot
