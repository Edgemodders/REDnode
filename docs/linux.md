# Linux and Proton

Status: **LX0 passed in game on 2026-11-29** (below): REDnode 0.75.0's Windows player zip runs under Proton as it is, overlay host included (route A). Work goes on the `proton` branch until in-game tests pass. Asked for by the owner on 2026-11-13: REDnode and EDGEkit working on Linux, with the game under Proton. REDbridge's part: its [Linux page](https://github.com/Edgemodders/REDbridge/blob/proton/docs/linux.md) on its `proton` branch (the whole probe passes under Proton in the game's prefix, textures included). The tables after LX0's results are the plan as written before it; LX0 answers several of their "likely"s.

## LX0: results (2026-11-29)

| | |
|---|---|
| Machine | Pop!_OS 22.04 (glibc 2.35), 1920 x 1200, Steam as a Flatpak |
| Game | 2.5 (Steam build 26161058), Proton Experimental 11.0 (20261123b) |
| Installed | RED4ext 1.31.1, redscript 0.5.32, Codeware 1.21.6, REDnode 0.75.0 player zip with REDswap 1.0.3, unchanged |
| Launch option | `WINEDLLOVERRIDES="winmm,version=n,b" %command%` |

| Step | Result |
|---|---|
| RED4ext | First failed with **error 998** ("No access to memory location") and an empty log: Proton's prefix carries Visual C++ runtime 14.28 (2020), too old. Fixed by Microsoft's `vc_redist.x64.exe` (14.44) run in the game's prefix with Proton's own wine. A known Proton issue, not REDnode's |
| redscript | redscript **1.0.2 failed** on Codeware 1.21.6's `Codeware.Global.reds` (`OVERRIDE_RETURN_TYPE_MISMATCH` on `GetInnerNode`); **0.5.32**, the version REDnode was tested with on 2.5, compiles everything. Likely the same on Windows (unverified) |
| Plugins | Codeware, REDnode and REDswap load; RTTI ready (12,132 types) |
| Overlay host (Electron) | **Starts inside Proton**: started by the plugin, connected on `\\.\pipe\rednode-overlay`, launcher and Welcome opened. Route A works with no change |
| Drawing | **The GPU path works** (textures shared and reused), which the plan below expected to fail; no `render=cpu` needed. The overlay costs about 0.1 ms CPU a frame, the game ran near 100 fps |
| Input | F10 cycles passive, interactive and hidden; presses reach windows (themes, Mod Manager, Welcome closed); the arrow drawn every frame |
| In a save | The overlay over gameplay, F10, passive mode giving the mouse back, and the HUD samples reading the game all worked (the owner: "it all works") |
| Not tried | A sound (no sample with one was switched on), REDbridge from the Mod Manager (its install needs `tar.exe` or PowerShell, which the prefix lacks, and .NET by PowerShell; see REDbridge's Linux page) |

Paths seen: the host's files land in the prefix (`C:\users\steamuser\AppData\Local\REDnode\editor.json`), and Proton names the Steam library `S:` (the game at `S:\steamapps\common\Cyberpunk 2077`).

What a Proton player needs beyond the Windows steps: the launch option, Visual C++ 2022 in the prefix, and redscript 0.5.32 while redscript 1.0 rejects Codeware.

## The overlay's memory under Proton (2026-11-30)

Raised by another session: the overlay host looked large. **It is: about 600 MB per Electron process under Proton, against about 80 MB on Windows** (the O6 figure in [overlay.md](overlay.md)). Measured from Linux (`/proc/<pid>/smaps`) with the game running, REDnode 0.75.0, 3 Node mods (Hello mod, Quest test, Proton Tools) and 9 windows open:

| | |
|---|---|
| REDnode's Wine processes | 16: the main host, the GPU and network helpers, a renderer per window, a process per Node mod, Wine's own helpers |
| Each Electron process | 620 to 660 MB of private memory (the network helper 256 MB, the GPU process 398 MB) |
| Together | **8.7 GB** (PSS). Harmless on the 62 GB test PC; a real cost on a 16 GB PC or a Steam Deck |
| The host log's `Mod processes:` line | Shows the same (673 MB each): Electron's working set agrees with Linux |

**Not REDnode's code.** The host's executable run as plain Node (`ELECTRON_RUN_AS_NODE`) with no script work under Proton: V8 reports a 4 MB heap with 2 MB used, Linux counts 608 MB private. It is a fixed cost of starting this executable under Wine.

| Part of each process | Size | Why |
|---|---|---|
| A private copy of `REDnode-overlay.exe` | 232 MB (code 188 MB, read-only data 44 MB) | **Confirmed.** Electron's executable stores its sections at 512-byte steps in the file (`FileAlignment 0x200`, `SectionAlignment 0x1000`, 236 MB image). Wine maps a program's sections from the file, shared by every process, only when they sit at page (4 KB) boundaries; otherwise it reads them into each process's own memory. Windows maps the same file shared |
| One large block in each process that runs JavaScript | about 330 MB | **Unexplained.** Not in the network helper; the GPU process has 166 MB there instead. Not REDnode's JavaScript (the bare Node run has it). The test PC's `ptrace_scope` is 1, so another process's memory cannot be read to see what it holds |
| The rest | 30 to 160 MB | Ordinary per-process data |

What could bring it down, best first (item 1 built in 0.81.0, below):

1. **Fewer processes under Proton:** Node mods in the shared mod process by default under Wine (a choice players already have), and no renderer for a window that is not open. About 600 MB saved per process, with no unknowns.
2. **The executable repacked with 4 KB file alignment** at packaging, so Wine maps it shared: about 230 MB saved in every process. Unverified that Wine then maps it from the file; a copy run as plain Node under Proton shows it (`smaps` file-backed instead of anonymous).
3. **Find the 330 MB block:** Microsoft's plain `node.exe` under the same Proton, to see whether it comes from Electron's V8 setup or from Wine.

### Fewer processes: built (REDnode 0.81.0, 2026-11-30)

Item 1, asked for by the owner the same day, built a little wider than proposed. A spike on Windows with Electron 44 (scratchpad `procs/main.cjs`, 6 offscreen `file://` pages) found which Chromium switches cut the count; "no renderer for a window that is not open" turned out not to be needed, since the host makes a renderer only for a switched-on app:

| Switches | Processes for 6 pages | Renderers |
|---|---|---|
| none (before) | 9 | 6 |
| `--renderer-process-limit=1` | 9 | 6 (no effect on offscreen windows) |
| `--process-per-site` | 4 | 1 (every app page is `file://`, one site) |
| `--enable-features=NetworkServiceInProcess2` | 8 | 6 (no network service process) |

What the host does now, with **fewer processes** on:

| | |
|---|---|
| App pages | Share one renderer (`process-per-site`). Debugger pages (`devtools://`) and frames from other addresses (#31) still get their own |
| The network service | Runs inside the host's main process (`NetworkServiceInProcess2`) |
| Node mods | Share one mod process, unless the player set a mod apart (the Mod Manager's **Shared process** switch, kept in `settings.apps[id].shared`) or it asks for `"isolation": "process"`. A mod being debugged still runs alone |
| When on | `"fewProcesses"` in the host's `settings.json`: `"auto"` (the default: on under Wine, off on Windows), `"on"` or `"off"`. Read before the host starts Chromium, so a change applies at the next start. The host log says which at start: `Fewer processes (under Wine): ...` |

The price: pages that share a renderer share its main thread, so one busy page can slow the others, and a renderer crash ends every page at once. The host now loads a page again when its renderer ends (`render-process-gone`, up to 3 times a minute per window, logged as `page's renderer ended (<reason>): loading it again`), on Windows too, where a crashed page used to stay blank.

On the Linux test PC's figures (about 600 MB per process), the 16 processes of the measured run would come down to about 6: the host, the GPU process, one renderer, one shared mod process and Wine's helpers, so about 6 GB less. Measured under Proton: 4 Electron processes and 2.6 GB (results below the test).

Checked on Windows in the mock (scratchpad `fp/check.mjs`, 17 checks, dev host, with the setting forced on and off): on, one renderer for the launcher and three pages, no network service process, two mods shared while the player's own choice and an isolated mod keep their own; a crash of the shared renderer (DevTools' `Page.crash`) reloads all four pages into one new renderer; off, a renderer per page and a process per mod as before; 5 processes against 10.

### Fewer processes: test

On the Linux laptop under Proton, REDnode 0.81.0 (an update zip over the installed one), the game closed first:

1. Start the game. Check the host log, `red4ext/logs/rednode-overlay.log`. Expect near the top: `Fewer processes (under Wine): app pages share one renderer, the network service runs in the host, and Node mods share one process unless set apart`.
2. F10. Switch on the same Node mods and windows as in the measured run (Hello mod, Quest test, Proton Tools, and the windows you had open). Expect: every window draws and answers clicks as before.
3. After a minute, the log's `Mod processes:` line. Expect one `shared [...]` entry for the three mods, instead of one line each.
4. From Linux, the memory as the other session measured it (`/proc/<pid>/smaps`, PSS summed over REDnode's Wine processes), or `free -h` with the game running. Expect: far less than 8.7 GB, about 6 processes instead of 16.
5. In the Mod Manager, select Hello mod and switch its **Shared process** off. Expect: it restarts in its own process, and stays so after the game restarts (the player's choice wins).
6. On Windows (the laptop or the dev PC), start the game. Expect: `A process per app page and per Node mod` in the host log, and the overlay as before.

### Fewer processes: results (2026-11-30)

On the Linux test PC under Proton Experimental 11, REDnode 0.81.0, the game in a save, measured as before (`/proc/<pid>/smaps_rollup`, PSS). The same 3 Node mods; 8 windows open against 9 (launcher, Mod Manager, coords, kit, Proton Tools, vitals, Hello mod, Quest test):

| | 0.75.0 (2026-11-30, above) | 0.81.0 |
|---|---|---|
| REDnode's processes | 16 | **4 Electron processes**: the host, the GPU process, one renderer, one shared mod process |
| Each | 620 to 660 MB (network helper 256, GPU 398) | host 691, renderer 699, mods 665, GPU 553 MB |
| Together | 8.7 GB | **2.6 GB** (about 70% less) |
| Overlay cost | 0.1 ms CPU a frame, game near 100 fps | 0.10 ms (worst 0.98), game 92 to 109 fps |

| Step | Result |
|---|---|
| 1. The log line | Passed: `Fewer processes (under Wine): ...` after `Render path: gpu` |
| 2. Windows draw and answer | Passed: windows opened and closed, F10 modes, Quest test opened in play |
| 3. `Mod processes:` | Passed: `shared [hello-mod, proton-tools, quest-test] 692 MB`, one entry |
| 4. Memory | Passed: 2.6 GB, 4 processes |
| 5. A mod set apart | Passed (the player): Hello mod restarted in its own process and stayed so after a restart |
| 6. Windows | Passed on the dev PC the same day: `A process per app page and per Node mod` (docs/testing.md) |

What is left is the cost of each process, still about 600 MB: the 232 MB copy of the executable and the 330 MB block are as before; the saving is all in the count. A window or a shared mod no longer adds a process; a mod set apart still adds about 600 MB. Items 2 and 3 above are still open: the repacked executable would save about 230 MB in each of the 4 processes, about 0.9 GB more.

## The short answer

Probably possible. Most of REDnode runs inside the game's own Windows process, where Proton gives it the same Windows it expects. The unknown is REDnode's overlay host (Electron), which runs beside the game. A two-to-three-day spike on a real Linux machine settles it. WSL cannot run the game, so it cannot stand in.

Rough total, if the Windows host runs inside Proton: **4 to 7 weeks** for REDnode, REDbridge and EDGEkit together. If it does not, add 1 to 3 weeks for a native Linux host.

## The pieces

| Piece | Under Linux and Proton | Why |
|---|---|---|
| REDnode's plugin, REDswap, REDnode's scripts | **Likely works** | They run inside the game's process. RED4ext, redscript and CET have Linux and Steam Deck players. RED4ext needs a DLL override in Steam's launch options (`WINEDLLOVERRIDES="winmm,version=n,b" %command%`, as recalled; check RED4ext's docs). Sound patterns, REDswap and TweakDB calls touch only the game's memory |
| The overlay drawn into the game | **Probably works** | The game's D3D12 runs through vkd3d-proton. CET's overlay draws the same way and works there |
| The sound engine (miniaudio) | **Probably works** | It uses WASAPI, which Wine provides over PipeWire or PulseAudio |
| **The overlay host (Electron)** | **Unknown** | The two routes below |
| GPU sharing of window pictures | **Probably not** | `OpenSharedHandle` in compositor.cpp opens textures Chromium shares from another process. Under Proton that crosses D3D11 to D3D12 through Vulkan in two processes, unlikely to work. The CPU path (`render=cpu`) copies pixels instead and would be the default on Linux, at some cost |
| Input (the window hook, raw input, `GetAsyncKeyState`, the cursor) | **Likely works** | Wine provides them; CET does the same things. Unverified for pointer lock and the Keyboard Lock path |
| The fault watch (`faults.cpp`) | **Unknown** | It hooks `NtTerminateProcess` and `RaiseFailFastException` in Wine's ntdll. Research only; may be left off on Linux |
| The MCP server and the editor channel | **Works, with one fix** | Wine's sockets are Linux sockets, so a Linux Claude Code reaches the game on `127.0.0.1`. But `editor.json` and other files under `%LOCALAPPDATA%` land in the Proton prefix (`steamapps/compatdata/1091500/pfx/drive_c/users/steamuser/AppData/Local/...`), and the tools must look there |
| REDbridge | **Partly** | REDbridge's plan: L1 a Linux build without textures (1 to 2 days), L2 textures (1 to 3 weeks: WolvenKit's texture code is Windows-only), L3 the tools that start it (2 to 4 days) |
| Shared keys ([Shared keys](keys.html)) | **Needs a Linux backend** | The store uses DPAPI through PowerShell, and a Proton prefix has no PowerShell. The VS Code extensions keep their keys in VS Code's SecretStorage, which works on Linux (libsecret) |
| REDbridge for players (**Get REDbridge**) | **Needs a choice** | It fetches the `win-x64` zip and .NET 10 per user. Inside Proton that means .NET under Wine (unverified); with a native host, the Linux build instead |

## The overlay host: two routes

| Route | How | Trade-off |
|---|---|---|
| **A. The Windows host inside Proton** (try first) | No change: the plugin starts the host as today. The plugin tells the host it runs under Wine (ntdll's `wine_get_version` export), and the host takes the CPU path | Almost free to try. Chromium under Wine is touchy (its sandbox, the GPU process: `--no-sandbox` and software drawing may be needed), and Node mods run inside Wine too |
| **B. A native Linux host beside the game** | The plugin's link moves from a named pipe (`link.cpp`) to TCP on `127.0.0.1`, which a Linux program can reach. The host is started by a Steam launch-options script, since the plugin's `CreateProcessW` and job object (`host.cpp`) cannot start a Linux program. Paths are translated between `Z:\...` and `/...` both ways | Robust, and matches a Linux REDbridge and a Linux EDGEkit. 1 to 3 weeks |

## EDGEkit

| Part | What it takes |
|---|---|
| The app | Code - OSS supports Linux upstream, and VSCodium's Linux builds are a reference. `tools/build.ps1` is Windows-only: a Linux build in CI, packaged as an AppImage, `.deb` or tarball. Self-update differs on Linux, where packages usually update through the system. About 3 to 5 days |
| The extensions | Mostly TypeScript, with Windows in places. PowerShell calls in EDGEdeck (`bridgeInstall.ts`, `game.ts`, `nxm.ts`), REDcode (`bridgeUpdater.ts`, `library.ts`) and EDGEwave (`player.ts`); `.exe` names; Steam's Windows paths (Linux: `~/.steam` and `libraryfolders.vdf`); the Proton prefix; starting the game through Steam (`steam://rungameid/1091500`) rather than the exe. EDGEdeck's hardlinks work if its library is on the game's drive. About 1 to 2 weeks across the extensions |
| Claude Code and EDGEchat | Already ship for Linux |

## Phases

| Phase | What | Effort |
|---|---|---|
| **LX0 Spike** | On a real Linux machine: the game under Proton; RED4ext, redscript and Codeware; today's REDnode player zip as it is. Read the logs: does the plugin load, does the host start inside Proton (route A), does F10 show windows with `render=cpu`, do sounds play, do a few `api_read` calls from a Linux Claude Code reach the game | 2 to 3 days |
| **LX1 REDnode** | Route A's fixes (the Wine check and the CPU path, Chromium's switches, the Proton prefix paths, a key store backend), or route B if A fails | About 1 week (A), 2 to 4 weeks (B) |
| **LX2 REDbridge** | Its L1 and L3; L2 textures for EDGEmat and texture previews | 1 to 4 weeks |
| **LX3 EDGEkit** | The Linux build and the extensions' Windows-isms | 2 to 3 weeks |

LX2 and LX3 can start before LX0's result; LX1 waits for it.

## Open questions

| Question | Recommendation |
|---|---|
| Which machine for LX0? | A Steam Deck, a dual boot on one of the owner's PCs, or a spare drive. WSL cannot run the game. To decide with the owner |
| Which distribution and Proton? | The current Proton (or Proton Experimental) with Steam's runtime; SteamOS on a Deck, otherwise a common desktop distribution. Settle in LX0 |
| Steam Deck as a target? | Later: its screen, controller-only input and the CPU path's cost on its GPU make it a target of its own |
| Self-contained REDbridge on Linux? | REDbridge's own question (148 MB with .NET inside, against asking players to install .NET 10) |
