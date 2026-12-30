<p align="center">
  <img src="docs/assets/brand/banner.png" alt="REDnode: a Node.js modding framework for Cyberpunk 2077 PC. Tier 2 async Node mods, Tier 1 sync interceptors, bridged by a RED4ext plugin." width="100%">
</p>

<p align="center">
  <a href="https://edgemodders.github.io/REDnode/"><img src="docs/assets/brand/badges/docs.svg" alt="docs: read the docs"></a>
  <img src="docs/assets/brand/badges/status.svg" alt="status: 0.106.3 released">
  <img src="docs/assets/brand/badges/game.svg" alt="game: 2.5">
  <img src="docs/assets/brand/badges/red4ext.svg" alt="RED4ext: 1.31">
  <img src="docs/assets/brand/badges/node.svg" alt="Node: 24">
  <a href="LICENSE"><img src="docs/assets/brand/badges/license.svg" alt="license: MIT"></a>
</p>

A Node.js API for scripting Cyberpunk 2077 (PC, single-player).

REDnode attaches to the game through RED4ext and exposes the game's reflection (RTTI) system to TypeScript and JavaScript. Mods are Node packages that run beside the game; overlay apps are web pages drawn over it; both use the `rednode` package, which can call any game function, typed from the game's own data.

**[Read the docs](https://edgemodders.github.io/REDnode/)** &middot; [API reference](https://edgemodders.github.io/REDnode/api/) &middot; [Design](https://edgemodders.github.io/REDnode/design.html)

> [!NOTE]
> **Status: 0.106.3 released on 2026-12-30, for game 2.51** (needs RED4ext 1.32.0 or later; for game 2.5, use 0.84.0; for 2.31, 0.37.0). New: test sessions in which an assistant uses REDnode's own windows only as far as you tick six boxes (look, mods, code, saves, REDagent with a $2.00 cap, tools calling mods), each control checked in the page itself; `sound_trace`, the names of the sounds and voice lines the game starts, for tests without listening; a tool's request that waits 15 minutes and is told "nobody answered" apart from "denied"; and closing a mod while its people speak no longer crashes the game. 0.105.1 brought: keys a mod hears while you play with the overlay closed (`ui.hotkey`), set in the Mod Manager; clicks on a mod's window drawn in the world, such as a phone in V's hand; effects played on a person or at a place (`world.playEffect`); a mod that takes the mouse with no F10, and one in solo mode that hides the other world pins; assistants that press keys in the game and click and type in REDnode's windows, in a test session you allow; archive swaps from tools with the MCP server off; holding a person mid-clip; and a vehicle's template refused instead of crashing the game. Built on RED4ext.SDK's official game 2.51 support. On 2.51, sound archive swaps are still off. 0.98.1 brought the weather calls on 2.51 again, and a mod that animates V can keep V from drawing a weapon or aiming meanwhile. 0.97.0 brought: the world node registry on game 2.51 (pick, find, outline and hide the game's own objects, a scene's removals, the world streamed round another point, MCP tools for assistants); people your mod spawns speak lines with voice, lips and subtitle, and `world.move` moves them for good; test sessions for assistants such as Claude Code; a mod's window drawn on a surface in the world; Drop where I click in the Pins window; Get REDagent in the Mod Manager; and Edit in Mod Editor in every app's title bar. 0.84.0 brought saves for mods (`game.saves()`, `game.load()`, `game.save()` and `game.deleteSave()`) and the new **Save Manager** pack, which shows your saves like files, in folders of your own; places and teleports by a journal path or a node's name (`world.place`); a Running… line in the Console; and Mod Editor 0.3.0, with API Docs, completion as you type and hover help. 0.81.0 brought: under Proton on Linux, the overlay uses far fewer processes (2.6 GB instead of 8.7 GB in our test) and Get REDbridge works there; V as an actor (a workspot played on V, the game's own or one you wrote); `world.bones` for the live pose of a skeleton; `window_places`, where each overlay window is on the screen, for assistants; a resizable Console that asks before closing while its TweakDB changes are in place; and **Edit** in the Mod Manager, which opens a mod in the new Mod Editor. 0.75.0 brought a launcher switch that loads saves made with mods with no Mod Verification popup, and scene loads that read EDGEbuilder's scene format 3. 0.73.1 brought fight events for mods (V entering and leaving combat, and every person downed with their faction and whether V did it), people you spawn standing on the ground, rays and picks that see objects baked by EDGEbuilder, a list of every mod that provides a role, and `agent.ask` with a choice of model and answers with no tools (with REDagent 0.4.6). 0.70.0 brought scene loads that take only a scene's people or leave objects out, tools that call a mod's functions once the player allows them, pins that keep their id and the way V faced, tooltips on mods' controls, and the cursor following the pointer in a windowed game; 0.69.0 brought a launcher switch that hides all of REDnode on a click in the game; 0.68.2 brought a dropdown for mods' windows and pages, each app's version beside its title, and a resizable Mod log; 0.67.3 a key for any app, REDnode hidden in the pause menu, weather for mods, workspots for people you spawn and workspots of your own, your say over which mods call another mod's tools, and an experimental world node registry. Archives hot swap through [REDswap](https://www.nexusmods.com/cyberpunk2077/mods/36172), installed with REDnode. Download it from [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/35419) or [GitHub releases](https://github.com/Edgemodders/REDnode/releases). Optional packs: [Save Manager](https://www.nexusmods.com/cyberpunk2077/mods/39757) (your saves like files in File Explorer, in folders of your own), [UI Tools](https://www.nexusmods.com/cyberpunk2077/mods/36958) (the UI Workbench: inspect the game's own UI and build native UI of your own), [Mod Editor](https://www.nexusmods.com/cyberpunk2077/mods/40125) (write, run and debug REDnode mods inside the game), [Proton Tools](https://www.nexusmods.com/cyberpunk2077/mods/40102) (for the game under Proton on Linux), [Sound Tools](https://www.nexusmods.com/cyberpunk2077/mods/35537) and [Admin Tools](https://www.nexusmods.com/cyberpunk2077/mods/35793). The in-game assistant [REDagent](https://www.nexusmods.com/cyberpunk2077/mods/35670) runs on it. The current work and the roadmap are on the [docs home page](https://edgemodders.github.io/REDnode/).

## How it works

REDnode has two tiers.

| | Tier 2: async mods | Tier 1: interceptors |
|---|---|---|
| Runs in | A separate Node process | The game process, sandboxed |
| Can | Observe events, query state, send commands | Change arguments or return values inside a hook |
| Cannot | Block the game | `await`, do I/O, run long |
| Language | TypeScript / JavaScript with npm | Restricted JavaScript (QuickJS), compiled from TypeScript |

A thin native RED4ext plugin bridges the two. It exposes the game's RTTI over IPC and queues all game access onto the game thread.

```
 Game process                          Node process
 ┌──────────────────────────┐          ┌──────────────────────┐
 │ game thread + hooks      │          │ Tier 2 mods          │
 │ Tier 1 interceptors      │  pipe    │ rednode SDK          │
 │ native plugin (RED4ext)  │◄────────►│ hot reload, tooling  │
 └──────────────────────────┘          └──────────────────────┘
```

Simple synchronous behavior ("multiply incoming damage by 0.5") can also be declared as a native rule that needs no JS engine at all.

## What REDnode is made of

| Part | What it does | In the repo | In the game folder |
|---|---|---|---|
| **Plugin** (`REDnode.dll`) | Runs inside the game, loaded by RED4ext: draws the overlay windows on the game's frame, takes input (F10), runs game calls on the game thread (the generic game API), sends game events, and starts the host | `native/` | `red4ext/plugins/REDnode/REDnode.dll` |
| **Plugin scripts** | Small redscript parts: the game events REDnode sends, and the world support, which compiles only when Codeware is installed | `native/scripts/` | `red4ext/plugins/REDnode/Scripts/` |
| **Overlay host** | An Electron app beside the game: renders overlay apps, runs Node mods in their processes, the kernel MCP server, the agent broker, hot reload, settings | `packages/overlay/` | `red4ext/plugins/REDnode/host/` |
| **Built-in apps** | The launcher, the Mod log and the Mod Manager, inside the host | `packages/overlay/launcher/`, `modlog/`, `manager/` | Inside the host |
| **`rednode` package** | The API mods and apps import: `game`, `api` (typed from the game's own data), `ui`, `world`, `agent`, `pkg`, `secrets`, `kernel`, `channel` | `packages/rednode/` | `host/resources/sdk/` |
| **UI kit** | Web components and themes for overlay apps | `packages/ui/` | Inside the host, served as `rednode://ui/` |
| **Sample packages** | Example apps and mods (Hello mod, Ask mod, World test, Test timer...). Each has its own version | `packages/overlay/apps/` | `red4ext/plugins/REDnode/apps/` |

**Versions.** REDnode has one version, shared by every part above except the samples. It is in `VERSION` at the root of the repo: the plugin's build reads it, and `node tools/version.mjs <version>` copies it into the host, the package, the UI kit and the built-in apps. `tools/build-native.ps1` stops if any part differs. The plugin's log says `REDnode <version> loading`, the host's log `REDnode overlay host <version>`, and the launcher shows it. Releases will ship the parts together as one REDnode bundle.

Also in the repo: `docs/` (the docs site), `gameapi/` (the game's type signatures for the typed API and the game API reference), and `tools/` (build, deploy, packaging and version scripts).

## Roadmap

The full table, with each phase's status and test results, is on the [docs home page](https://edgemodders.github.io/REDnode/).

- **P0 Research, P1 Proof:** done.
- **HTML overlay (O1 to O9):** O1 to O6 and O8 passed in game. O7 Display and O9 Debugger are planned.
- **World API (W1, W2):** placing things in the world, for EDGEbuilder. W1 passed in game.
- **P2 Tier 2:** mostly done through the overlay host. **P3 Rules** and **P4 Tier 1** (sync interceptors in the game) are not started.

## Compatibility goals

REDnode should coexist with Cyber Engine Tweaks, RED4ext plugins, redscript and REDmod. It will use RED4ext's hooking and the Address Library instead of hard-coded offsets, so mods survive game patches.

## Legal

Single-player modding only. This repository contains no game files and no data extracted from them. Check CD Projekt's modding terms before distributing anything built with it.

## License

[MIT](LICENSE)
