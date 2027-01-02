# Tests

Every test run on REDnode so far: how to run it again, what to expect, and what it showed. Each phase ends with a test in the game on the dev PC; new tests are added here when they are first run. The phase pages keep each test's full history and the reasons behind its changes; this page gathers them for running again.

Last updated 2026-12-07. A step whose result is something to look at (the owner's rule, 2026-12-07) says **Look:** with one yes or no question; when EDGEweb's session runs a test by script, it takes a picture at that step, the owner answers on the night's results page, and the answer is recorded here in the owner's words. REDagent's own tests (C2 to C5, the chat and authoring) are in [its repo](https://github.com/Edgemodders/REDagent); its C1, the kernel MCP server, is here.

## At a glance

| Test | Kind | Phase | Last run | Version | Result |
|---|---|---|---|---|---|
| [Unit tests](#unit-tests) | Automated | All | Every build | 0.24.2 | Pass |
| [Build and type check](#build-and-type-check) | Automated | All | Every build | 0.24.2 | Pass |
| [Mock game](#mock-game) | Automated, by hand | All | 2026-10-16 | 0.24.2 | Pass |
| [G1 REDnode on game 2.5](#g1-rednode-on-game-25) | In the game | Game 2.5 | 2026-10-25 | 0.38.0 | **Pass** (dev PC, 2.5): every step; two errors found, neither from 2.5, both fixed in 0.38.1: the World test crashed when Remove came during Spin, and the UI kit's inputs let the browser's own `input` event through to pages ([results](#g1-results)). 0.38.1's retest passed the same day ([results](#g1-retest-0381-results)). The laptop run was dropped by the player (its game needs a reinstall) |
| [P1 probe](#p1-probe) | In the game | P1 | 2026-10-11 | 0.1.0 | Pass |
| [Overlay proof of concept](#overlay-proof-of-concept) | In the game | Overlay | 2026-10-11 | 0.3.0 | Pass |
| [O1 Windows](#o1-windows) | In the game | O1 | 2026-10-11 | 0.4.0 | Pass |
| [O2 UI kit](#o2-ui-kit) | In the game | O2 | 2026-10-11 | 0.5.0 | Pass |
| [O3 Apps](#o3-apps) | In the game | O3 | 2026-10-11 | 0.6.0 | Pass |
| [O4 HUD widgets](#o4-hud-widgets) | In the game | O4 | 2026-10-11 | 0.7.0 | Pass, one open item |
| [O5 Performance](#o5-performance) | In the game | O5 | 2026-10-12 | 0.8.0 | Pass |
| [O6a Runtime](#o6a-runtime) | In the game | O6a | 2026-10-12 | plugin 0.9.0 | Pass |
| [O6b Game API](#o6b-game-api) | In the game | O6b | 2026-10-12 | plugin 0.10.0 | Pass |
| [C1 Kernel MCP server](#c1-kernel-mcp-server) | In the game, with Claude Code | REDagent C1 | 2026-10-12 | host 0.4.0 | Pass |
| [MCP asks before changes](#mcp-asks-before-changes) | In the game, with Claude Code | MCP | 2026-10-23 | 0.32.1 | **Pass** (laptop, Claude Code in auto mode): reads went through `api_read` with no question, `api_call` asked every time, a denial held, `archives_reload` asked. The first run (0.32.0) asked at step 2: `api_read` refused `GetItemInEquipSlot`, fixed in 0.32.1 ([results](#mcp-asks-before-changes-results)) |
| [O8 Mod Manager](#o8-mod-manager) | In the game | O8 | 2026-10-13 | plugin 0.14.0 | Pass |
| [W1 World API](#w1-world-api) | In the game | W1 | 2026-10-13 | 0.15.0 | Pass |
| [O9 Debugger](#o9-debugger) | In the game | O9 | 2026-10-13 | 0.16.0 | Pass |
| [W2 Packaging](#w2-packaging) | In the game | W2 | 2026-10-14 | 0.17.0 | Pass |
| [O10 Layers](#o10-layers) | In the game | O10 | 2026-10-14 | 0.18.0 | Pass |
| [T1 TweakDB read](#t1-tweakdb-read) | In the game | T1 | 2026-10-14 | 0.19.0 | Pass |
| [T2 TweakDB write](#t2-tweakdb-write) | In the game | T2 | 2026-10-14 | 0.20.0 | Pass |
| [O11 Spaces](#o11-spaces) | In the game | O11 | 2026-10-14 | 0.21.0 | Pass |
| [Pointer lock](#pointer-lock) | In the game | EDGEbuilder #11 | 2026-10-15 | 0.22.0 | Pass |
| [S1 research spike](#s1-research-spike) | In the game | Sound S1 | 2026-10-16 | 0.23.1 | Partial |
| [S1 Play](#s1-play) | In the game | Sound S1 | 2026-10-16 | 0.24.0 | Pass but pan, fixed in 0.24.1 |
| [S1 check, 0.24.1](#s1-check-0241) | In the game | Sound S1 | 2026-10-16 | 0.24.1 | Pass |
| [Polish 0.24.2](#polish-0242) | In the game | Polish | 2026-10-17 | 0.24.4 | **Partly**: tooltips failed, HUD widgets on the boot loading screen; both fixed and passed in Polish 0.24.5 |
| [Polish 0.24.5](#polish-0245) | In the game | Polish | 2026-10-17 | 0.24.7 | Pass |
| [W3 REDbridge for players](#w3-redbridge-for-players) | In the game | W3 | 2026-10-17 | 0.25.0 | Pass (with the retest) |
| [H0 and Welcome](#h0-and-welcome) | In the game | #12, Welcome | 2026-10-18 | 0.25.1 | Pass (laptop, with a retest) |
| [H1 archives.reload](#h1-archivesreload) | In the game | #12 H1 | 2026-10-19 | 0.26.1 | Pass (laptop), with a quoted path |
| [H1b sound pak check](#h1b-sound-pak-check) | In the game | #12 H1b | 2026-10-19 | 0.26.2 | Refusal **pass** (laptop). Spike: crash with sound let through, no fault caught; no crash with the game paused, but the sound did not change |
| [H1c-1 sound state](#h1c-1-sound-state) | In the game | #12 H1c-1 | 2026-10-19 | 0.26.3 | Pass (laptop): the reading holds; the index is never re-read, so the swapped sound played silent |
| [H1c-2 sound index reload](#h1c-2-sound-index-reload) | In the game | #12 H1c-2 | 2026-10-19 | 0.26.4 | **Crash** at step 4 with the setting still "try". Second run with "reload" (still 0.26.4): no crash, the index reloaded; the katana played the base sound after the first swap (held by the game) and **EDGEwave's sound** after the second |
| [H1c-3 held sounds](#h1c-3-held-sounds) | In the game | #12 H1c-3 | 2026-10-19 | 0.26.7 | **Pass** (laptop): four swaps with the audio thread held, no crash; EDGEwave's sound plays after a swap, except a sound that just played, which switches once the weapon is equipped again (not the held-sounds table: a cache not yet found). 0.26.7's arrow shows and stays ([results](world.md#h1c-3-test-results)). The Welcome window's F9 note not checked yet |
| [H1d sound swaps](#h1d-sound-swaps) | In the game | #12 H1d | 2026-10-19 | 0.26.8 | **Pass** (laptop): two sound swaps with the defaults, the old index freed each time (3270 KB), no faults; EDGEwave's katana sound played; no missing sounds or stutter; the Welcome window's F9 note shows ([results](world.md#h1d-test-results)) |
| [SP1 sound spike](#sp1-sound-spike) | In the game | Sound Tools SP1, #14 | 2026-10-20 | 0.26.9 | **Pass** (laptop): the hooks attached at runtime, no cost seen, none dropped; an event and a raw sound played ([results](sound.md#sp1-test-results)) |
| [SP2 Sound Tracer](#sp2-sound-tracer) | In the game | Sound Tools SP2, #14 | 2026-10-20 | 0.26.14 | **Pass** (laptop): the 0.26.13 retest passed but for Play on Played rows; 0.26.14 plays an event's own recordings, passed ([results](sound.md#sp2b-test-results)) |
| [SP3 Sound Search](#sp3-sound-search) | In the game | Sound Tools SP3 | 2026-10-20 | 0.26.15 | **Pass** (laptop): every step, Scratch kept across a game restart ([results](sound.md#sp3-test-results)) |
| [SP4 The pack](#sp4-the-pack) | In the game | Sound Tools SP4 | 2026-10-20 | 0.26.15 + pack 0.1.0 | **Pass** (laptop): installed fresh from the 0.26.15 release and the pack zip; plain and sound swaps, ↻, a trace, a search, Recent kept across a restart ([results](sound.md#sp4-test-results)) |
| [H2a Refresh test](#h2a-refresh-test) | In the game | H2a | Partly run | 0.26.15 + Refresh test 0.1.0, then 0.2.0 | 2026-10-21 (laptop): crashes in some sessions at the first swap (cause open); swaps of a worn garment work, and re-equipping or a save load shows the new version; 0.1.0 never reached the trousers' slot. Refresh test 0.2.0's Scan found no item in Legs either; V wears them in Equipment-EX's Legs Middle. 0.2.2 (18:12): Scan found them; **Off and on** showed B after A to B, but V kept B after B to A while the preview showed A. 2026-10-22: swaps of two new trouser versions crashed several sessions, and the slot was still hard to find (Equipment-EX and an instant wardrobe switcher installed). **Parked** by the player to rethink the approach (world.md, "H2 parked") |
| [RED Hot Tools Edgemodders build and the guard](hot-swap-research.md#the-edgemodders-build-and-the-guard-test) | In the game | HP0 | 2026-10-22 | 0.26.19, RED Hot Tools 1.3.0+edgemodders.1 | **Pass** (laptop): the official RED Hot Tools' swap refused with the message, the game running on; the Edgemodders build's swap went through |
| [H2 resumed](world.md#h2-resumed-test-with-the-fixed-red-hot-tools) | In the game | H2 | 2026-10-22 | 0.26.19, RED Hot Tools 1.3.0+edgemodders.1, Refresh test 0.2.3 | **Pass** (laptop): no crash in five swaps; Reset look showed the new version on the worn item; Off and on both ways |
| [H2b-0 Reset look both ways](world.md#h2b-0-reset-look-both-ways-test) | In the game | H2 | 2026-10-22 | 0.26.19 | **Pass** (laptop): six swaps both ways, each shown by Reset look with the item worn |
| [SV1 Mod services and the Task Manager](services.md#sv1-test) | In the game | SV1 | 2026-10-24 | 0.36.0 | **Pass** (2.31 backup folder): calls, events, timeout, Stop, errors, a stopped provider, the Task Manager, End task on a stuck mod in the shared process, Restart ([results](services.md#sv1-test-results)) |
| [SV2 Service descriptions](services.md#sv2-test) | In the game | SV2 | 2026-10-24 | 0.36.0 | **Pass**: the Mod Manager's Service section, Describe, a bad call refused by the host ([results](services.md#sv2-test-results)) |
| [SV3 Mods' tools and the Tools Manager](services.md#sv3-test) | In the game | SV3 | 2026-10-24 | 0.36.0, REDagent 0.3.1 | **Pass** (second run for steps 3 and 5): the Tools Manager, reads without asking, Claude Code and REDagent asking before a change, the switch ([results](services.md#sv3-test-second-run-steps-3-and-5)) |
| [Admin Tools pack](admin-tools.md#admin-tools-test) | In the game | Admin Tools | 2026-10-24 | 0.37.0 + pack 0.1.0 | **Pass** (2.31 backup folder): the managers as a pack, refused before their grants, End task and Restart, a tool switched, permissions withdrawn and allowed, pinned ([results](admin-tools.md#admin-tools-test-results)). Checked first in the mock game: 16 cases (refused before the grant, with the reason in the window; a package without the permission refused; each app's own grant; tasks, End task's refusal, tools and switches after it; the Mod Manager's warning; withdrawn, refused again) |
| [Builder window scroll](#builder-window-scroll-0382) | In the game | O6a | 2026-10-26 | 0.38.2 (in 0.40.1), game 2.5 | **Pass**: the World objects test's window scrolls down to its log (Live log step not run, not installed) |
| [MCP sign-in (#19)](mcp.md#mcp-sign-in-test-19) | In the game | MCP | 2026-10-26 | 0.40.0 and 0.40.1, game 2.5 | **Pass**: on 0.40.0 steps 1 to 7 passed and step 8 failed ("Unknown client": Revoke deleted the registration Claude Code reuses); 0.40.1's retest passed every step: deny, lapse, allow, sign-in after a revoke ([results](mcp.md#mcp-sign-in-retest-on-0401-2026-10-26-passed)) |
| [H2c-b World objects](world.md#h2c-b-test) | In the game | H2c | 2026-10-26 | 0.40.1 + World objects test 0.2.0 and 0.2.1, game 2.5 | **Pass**: spawns, `world.near` (about 20 ms), the file match, the MCP world tools; the scene steps failed through test app 0.2.0 (it wrote its scene into its own folder and hot reload restarted it) and passed with 0.2.1 ([results](world.md#h2c-b-test-retest-with-world-objects-test-021-2026-10-26-passed)). The refresh after a swap is unverified until RED Hot Tools supports 2.5 |
| [H2c-a World objects test](world.md#h2c-a-test) | In the game | H2c | 2026-10-25 | 0.38.1 + World objects test 0.1.0, game 2.5 | Partly run, passed: spawn, hold, entity list, Keep in saves, Resources (retest). The swap steps on 2.31 (2026-10-26): the match finds the user; respawn refreshes REDnode's spawns; a game entity refreshes through another appearance and back. **Done** |
| [Development folders](#development-folders) | In the game | #16 | 2026-10-23 | 0.33.0 | **Pass** (2.31 backup folder): a folder added in the launcher, its Hello mod copy ran instead of the installed one with the DEV tag, two edits hot-reloaded it, Remove brought the installed copy back, bad paths refused ([results](#development-folders-results)) |
| [Launcher settings drawer](#launcher-settings-drawer) | In the game | Launcher | 2026-10-23 | 0.32.2 | **Pass** (laptop): the player: "It looks perfect". 0.32.3 then shows the version line as "Version 0.32.3" |
| [Q-A Quest API](quests.md#q-a-test) | In the game | Q-A | 2026-10-23 | 0.32.0 | **Pass** (laptop): facts read and set, the watcher heard each change and kept working after a load, the tracked entry read, V teleported back, the MCP tools read without asking and asked to set ([results](quests.md#q-a-test-results)) |
| [I2d Ink language](ink.md#i2d-test) | In the game | I2d | 2026-10-22 | 0.31.0 | **Pass** (laptop): game keys and `t()` in English and French, plurals, V's gender, fallbacks logged once; the language set at the main menu applies with no restart ([results](ink.md#i2d-test-results)) |
| [I2c Ink data](ink.md#i2c-test) | In the game | I2c | 2026-10-22 | 0.30.0 | **Partial** (laptop): bindings, bars, adds, removes, mount.update and the rebuild order passed; list inserts and moves failed (the index written as "0.000000", refused as an Int32) ([first run](ink.md#i2c-test-first-run-0300)). Retest 2026-10-22, 0.30.1: **Pass** (laptop): inserts, moves, removes and gaps right, the order kept across a load, bindings 0.13 to 0.17 ms a frame ([results](ink.md#i2c-retest-results)) |
| [I2b Ink layout and look](ink.md#i2b-test) | In the game | I2b | 2026-10-22 | 0.29.0 | **Pass** (laptop): the game look on REDnode's widgets, styles, tones, align, gap, grow, icons (one game record points at a missing atlas part), rebuilt after a load, nothing at the main menu, no crash ([results](ink.md#i2b-test-results)) |
| [I2a Ink driver](ink.md#i2a-test) | In the game | I2a | 2026-10-22 | 0.28.0 | **Pass** (laptop): Ink Coords on the HUD, hidden with it in menus and photo mode, rebuilt after a load, off and on once, no crash at quit ([results](ink.md#i2a-test-results)) |
| [I1 Ink spike](ink.md#i1-test) | In the game | I1 | 2026-10-22 | 0.27.0 | **Fail** (laptop): crashed at step 5, Menu button; `rtti.new` wrote a script class's property over its vtable ([first run](ink.md#i1-test-first-run-0270)). Codeware's HUD layer showed the text; the health bar's root did not. Second run 2026-10-22, 0.27.1: **partial** ([results](ink.md#i1-test-second-run-0271)): roots, building, a game screen, menu entries and Read screen answered; Speed hit dropped calls past 256; clicks not reached; crash at quit. Third run 2026-10-22, 0.27.2: **Pass** ([results](ink.md#i1-test-third-run-0272)): every step, hover and click reached Node (each click 12 to 14 times), 2000 changes at once in 239 ms, a screen of 4138 widgets read in 2 s, no crash at quit |
| [H2b refinement: Equipment-EX's hidden items](world.md#h2b-refinement-test) | In the game | H2 | 2026-10-22 | 0.26.21 | **Pass** (laptop): three swaps both ways shown on V; only `OutfitSlots.*` refreshed; shorts in the base Legs slot never showed through |
| [Sound Tools 0.1.1 and REDswap 1.0.0](sound-tools.md) | In the game | Sound Tools, H3 | 2026-10-27 | 0.41.0 + REDswap 1.0.0, Sound Tools 0.1.1, game 2.5 | **Pass** (dev PC): REDswap 1.0.0 ready at the first frame; Hot swap said ready with no RED Hot Tools and made seven swaps of `EDGEmatA.archive` (the save already wore V2, so several in step 2; ↻ in step 3), 49 to 61 ms each, 0 faults, V and the inventory preview refreshed each time; Sound Search searched and played; Sound Tracer traced (477 lines in `rednode-sound-trace.log`). The first run of Sound Search and Sound Tracer on game 2.5 |
| [H3a REDswap](world.md#h3a-test) | In the game | H3 | 2026-10-27 | 0.41.0 + REDswap, Refresh test 0.3.1, game 2.5, no RED Hot Tools | **Pass** (dev PC): four swaps through REDswap (three replaces of `EDGEmatA.archive`, one new archive added), 52 to 59 ms each, 0 faults; V and the inventory preview refreshed with no button, inventory open or closed, which also verifies PV-b (0.40.2) on 2.5 ([results](world.md#h3a-test-results-2026-10-27-passed)) |
| [H3b World refresh and sound on 2.5](world.md#h3b-test) | In the game | H3 | 2026-10-27, 2026-10-31 | 0.42.1 + REDswap 1.0.0, then 0.49.5 + REDswap 1.0.3, World objects test 0.2.2, Hot swap 0.1.1, game 2.5 | **Pass** (dev PC): steps 7 to 10 on 2026-10-31 (EDGEwave's 2.5 katana override swapped, its sound heard; #18's checks through MCP). Steps 1 to 6 on 2026-10-27: the spawned box respawned after each of three REDswap swaps (69 to 77 ms), no game entity near V used its mesh, 0 faults. Steps 7 to 10 wait for a new EDGEwave katana override; step 9 checks #18 ([results](world.md#h3b-test)) |
| [O12 Console](#o12-console) | In the game | O12 | 2026-10-27 | 0.42.1, game 2.5 | **Pass** (dev PC): every step. The first run (0.42.0) lost the history at Stop (an unfinished asynchronous write), fixed in 0.42.1 and passed on retest ([results](overlay.md#o12-console-test)). Mock game: 21 checks |
| [Try Live on the editor channel (#44)](#try-live-on-the-editor-channel-44) | In the game, with Claude | Editor channel | Passed 2026-11-11 | 0.62.0, game 2.5 | **Pass**, all 6 steps (dev PC); 0.62.1's repeated try passed with EDGEhack's H4.3 the same day. Built 2026-11-11. Mock game: 21 checks, dev and packaged host (scratchpad `ed/check.mjs`: Deny and its 403s, Allow with the window's label, five ops in order, append adding only what a list lacks, a failing op stopping the batch, a 400-op batch over 16 KB, refresh, give, an unknown item, changes kept by the host's sweep, reset with its count, no editor name) |
| [Editor channel (#17)](#editor-channel-17) | In the game, with Claude | Sound API | 2026-10-29 | 0.45.0, game 2.5 | **Pass** (dev PC): info, play, play and stop a loop, play after the pause menu, the port closed after the quit. Mock game: 15 checks |
| [Shared keys: the Keys view (K2)](#shared-keys-the-keys-view-k2) | In the game | #23 | 2026-10-30 | 0.47.0, game 2.5 | **Pass** (laptop): every step. Found: no sign of the save while a key is encrypted (about 1 s, the box still editable), and an id typed under Other service is saved and logged whatever it is; both changed in 0.47.1; its [retest](#keys-retest-on-0471) **passed** on 2026-10-30 (laptop). Mock game: 23 checks, 30 on 0.47.1 |
| [Shared keys for packages (K3)](#shared-keys-for-packages-k3) | In the game, with Claude | #23 | 2026-10-31 | 0.49.5 + Keys test 0.1.0, REDagent 0.4.0, game 2.5 | **Pass** (dev PC): all nine steps; one `asks for` and one answer line per ask, `Granted keys:` for each grant, no key value in any log. Mock game: 20 checks (Keys test) |
| [Resizable windows and the Mod Manager (0.49.0)](#resizable-windows-and-the-mod-manager-0490) | In the game | Overlay | 2026-10-31 | 0.49.2, then 0.49.3, game 2.5 | **Pass** (dev PC) on 0.49.3, all six steps. On 0.49.2 step 1 failed: the grip would not resize (moves carried no held button); fixed in 0.49.3 (mock `drag` step: 4 checks). Mock game: 21 checks (scratchpad `mm/check.mjs`); unit test: `window.size` |
| [A respawn keeps the moved place (#27)](#a-respawn-keeps-the-moved-place-27) | In the game | World | 2026-10-31 | 0.49.3 + REDswap 1.0.1, World objects test 0.2.3, game 2.5 | **Pass** (dev PC): both swaps respawned the prop where Move had put it, turned the same way. Stand-in host: 7 checks (scratchpad `w27/check.mjs`) |
| [The inventory's preview on its own (#28)](#the-inventorys-preview-on-its-own-28) | In the game | H2b | 2026-10-31 | 0.49.3 + REDswap 1.0.1, World objects test 0.2.3, game 2.5, Equipment-EX off | **Pass** (dev PC): with the inventory open the preview showed V2 at once (`AttachmentSlots.Legs` among the slots refreshed); closed, V showed V2 too; V1 both ways. Stand-in bridge: 7 checks (scratchpad `w28/check.mjs`) |
| [A swap restores the game's own files (#29)](#a-swap-restores-the-games-own-files-29) | In the game | REDswap | 2026-10-31 | 0.49.3 + REDswap 1.0.1, then 0.49.5 + REDswap 1.0.3, World objects test 0.2.3, game 2.5 | **Pass** on REDswap 1.0.3 ([stress run](#29-restore-stress-run-redswap-103)). On 1.0.1 (dev PC): the game crashed 0.5 s after the restore swap, when the inventory preview loaded the jeans mesh again and got none (a null mesh in the appearance lookup). Cause open; see the section. Unit tests: the file table reader (8 checks) |
| [#29 diagnostics: the restore's crash](#29-diagnostics-the-restores-crash) | In the game | REDswap | 2026-10-31 | 0.49.4 + REDswap 1.0.2, World objects test 0.2.3, game 2.5 | Session 1 (probe on), 2026-10-31: **no crash**, but not the crash run's conditions: EDGEquest_Q2, deployed at 17:35, holds the jeans mesh's path, so the jeans loaded from its copy (a resource in 100 ms). Session 2 (no switches, EDGEquest_Q2 off: the crash run's conditions): **no crash**, and V showed the game's own trousers after the restore. The crash looks like a race (unverified) |
| [#29 restore: stress run (REDswap 1.0.3)](#29-restore-stress-run-redswap-103) | In the game | REDswap | 2026-10-31 | 0.49.5 + REDswap 1.0.3, World objects test 0.2.3, game 2.5 | **Pass** (dev PC): six restores, no crash, no fault; each `4 dropped, 1 loaded again`; V in the game's own trousers after each (checked in the inventory) |
| [Frames from another address (#31)](#frames-from-another-address-31) | In the game | Overlay | Passed | 0.50.1 + Frame test 0.1.0, game 2.5 | Passed on the dev PC on 2026-11-01, EDGEphone too; the host logged about 50 `input failed: No node found` (events dropped), fixed in 0.50.2. Mock game: 12 checks (scratchpad `w31/check.mjs`) |
| [A page that covers the whole game view (#32)](#a-page-that-covers-the-whole-game-view-32) | In the game | Overlay | Passed | 0.50.1 + Fill test 0.1.0, game 2.5 | Passed on the dev PC on 2026-11-01: 16:9 in the first run, 32:9 (windowed 2560 x 720 on a second monitor, a 3840 x 1080 page) in a retest. Mock game: 5 checks (scratchpad `w32/check.mjs`: 21:9, 32:9 and 16:9 screen events) |
| [Frame input and a view of another shape (0.50.2)](#frame-input-and-a-view-of-another-shape-0502) | In the game | Overlay | Passed | 0.50.2, game 2.5 | Passed on the dev PC on 2026-11-01 (steps 1 and 4; the shape steps passed on 0.50.1). Mock game: #31's 12 checks |
| [Solo mask and Ask answers (0.50.1)](#solo-mask-and-ask-answers-0501) | In the game | Overlay, REDagent | Passed | 0.50.1 + Layers test 0.2.0, REDagent 0.4.1, game 2.5 | Passed on the dev PC on 2026-11-01. Mock game: 10 checks for the in-page drag (scratchpad `mask/check.mjs`, 21:9) |
| [Keys and modifiers (#33, #34)](#keys-and-modifiers-33-34) | In the game | Overlay | Passed | 0.52.1 + Input test 0.1.0, EDGEbuilder 0.5.3, game 2.5 | Retest passed 2026-11-02 (0.52.1). 0.52.0: all but steps 3 (End came as Shift+End: no `"mods"` with none held; fixed in 0.52.1) and 8's Esc (EDGEbuilder 0.5.2 installed, which never asks). Mock game: 19 checks (scratchpad `keys/check.mjs`) |
| [A picture in a mod window (#37)](#a-picture-in-a-mod-window-37) | In the game | Overlay | Passed | 0.55.0 + Image mod 0.1.0, game 2.5 | Passed on the dev PC on 2026-11-02; both `ui.image:` lines in the Mod log. #37 closed. Mock game: 15 checks (scratchpad `img/check.mjs`), dev and packaged host |
| [Title-bar buttons and views (#38)](#title-bar-buttons-and-views-38) | In the game | Overlay | Passed 2026-11-05 | 0.58.0 + Views mod 0.1.0, game 2.5 | Every step as written (dev PC). Mock game: 19 checks (scratchpad `views/check.mjs`), dev and packaged host |
| [EDGEmat on REDnode's REDbridge (#40)](#edgemat-on-rednodes-redbridge-40) | In the game | MCP | Passed 2026-11-05 | 0.58.0 + EDGEmat's server from its main, REDagent, game 2.5 | One REDbridge, EDGEmat through the shared one (dev PC). The release keeps npm's 0.3.1, which ignores it, until EDGEmat publishes. Outside the game: 21 checks on the share, 12 end to end with a real REDbridge (scratchpad `w40/`) |
| [The game's MCP port (0.57.1)](#the-games-mcp-port-0571) | In the game | MCP | Passed 2026-11-05 | 0.58.0, game 2.5 | The host waited 70 s for a port held by `node.exe`, named it, took the port when freed; a sign-in then reached the game (dev PC). Outside the game: 9 checks (scratchpad `mcpport-check.cjs`) |
| [Quickhack functions (#42)](quickhacks.md#quickhack-functions-test) | In the game, with the Console | Quickhacks | Passed 2026-11-11 | 0.61.1 + Quickhack test 0.1.0, game 2.5 | **Pass** (laptop), every step but 11 (spread, not run: unverified). First run on 0.61.0 (laptop, 2026-11-11) failed at step 1: a define at the game's start timed out, and Overheat's hacks came back as ids the define could not read ([first run](quickhacks.md#first-run-0610)); fixed in 0.61.1. Built 2026-11-11. Before it: redscript-cli compiles `REDnodeQuickhacks.reds` with 0 errors, alone and beside Codeware 1.21.0's scripts (its 23 errors all in Codeware's own files); Mock game: 9 checks, on the dev host and the packaged one (scratchpad `qh/run.sh`: a stand-in TweakDB and script class; four hacks of two items defined under the package's own id, spread with no check, the text and hold, a human usable, a drone not, a throwing check unanswered, onLand's damage and effect, the release when the package restarts and the defines again after it, a second package and a second define of the same package refused) |
| [VATS spike](vats.md#spike-test) | In the game | Research | Round 1 and round 2 passed; round 3 waiting | VATS spike 0.7.0 on REDnode 0.62.4 or later, game 2.5 | First run, 2026-11-14 (dev PC, 0.2.0): Read slots refused, "no game function GetTargetSlotPosition" (a static of `AIActionHelper`, called as a global; the hit shape calls likewise, of `HitShapeUserDataBase`); 0.2.1 called them by class and moved the part labels without a moment of no pins, then read every slot at 0, 0, 0 (the script helper leaves its out parameter unwritten); 0.2.2 reads the slots natively from the hit representation slot component. Crosshair: the game names only the whole hit representation, so 0.2.3 finds the part with a ray against the shapes. **Passed 2026-11-14** on 0.2.3, every step as written but 13 (a smart pistol: where hits landed could not be told); results in [the first run](vats.md#spike-test-first-run). Round 2 (0.3.0: the game's outline on one component, V2; framing the enemy, V10; step 13 again): [its steps](vats.md#spike-test-round-2), run 2026-11-14: framing by the camera holds, turning V takes no pitch, VATS's slow motion holds over the scanner's 0.03, one part hit works ([results](vats.md#spike-test-round-2-results)), and the game outlines one mesh (the head) on its own, without the scanner. Round 3 (0.4.0 on REDnode 0.65.1, as 0.65.0 saw no DualSense: hold the right trigger while scanning to frame the enemy and outline the part under the crosshair; the plugin reads the controller): [its steps](vats.md#spike-test-round-3); a quick try on 0.65.1 worked, with the zoom slowed by the scanner and only the first enemy lit while the trigger stayed down, both changed in 0.4.1; 0.4.2 zooms by the camera's override on real time instead of leaving V out of the slow motion; mock game 79 checks. V13, the VATS tab in the scanner's panel ([its test](vats.md#v13-test)): the VATS repo's `Panel.reds` with app 0.5.0 feeding it, mock game 88 checks; first run 2026-11-14: the tab and its chances showed, headers and bodies crossed by the moved header; fixed (VATS third), retest waiting. V14 (dismember a part) and V15 (the floating label): [their test](vats.md#v14-and-v15-test), mock game 105 checks. V14 first run: each part comes off, but the enemy does not react (the direct request skips the hit); V14b gives V the game's CanForceDismbember stat so bullets dismember through the hit pipeline. Mock game from 0.3.0: 57 checks. Mock game: 40 checks (scratchpad `vats/check.mjs`; its stand-in now refuses the global names). Answers VATS's V1, V3, V4, V5 and V8 (exposure), and part 2's hit shape question |
| [The controller (0.65.1)](#the-controller-0651) | In the game, with a controller | Input | Passed 2026-11-15 | 0.65.2 with Controller test 0.1.0, game 2.5 | **Pass**, every step, with an Xbox pad on the laptop (XInput). A DualSense passed in use through the VATS spike on 2026-11-14 (the right trigger entered VATS many times), with no test of its own |
| [EDGEmat and EDGEhack from npm (0.65.2)](#edgemat-and-edgehack-from-npm-0652) | In the game, with REDagent | MCP | Passed 2026-11-15 | 0.65.3 (EDGEmat 0.3.2, EDGEhack 0.1.2 from npm), REDagent 0.4.4, game 2.5 | Packaged host outside the game: EDGEhack's 8 checks (scratchpad `h46/run-packaged.sh`) and EDGEmat's 4 (`em32/run.sh`), both on the shared REDbridge |
| [N2e: a hidden door across a load (#52)](world.md#n2e-test) | In the game | World | Passed 2026-12-14 (dev PC, all 5 steps) | REDnode 0.97.0, World nodes test 0.5.1, game 2.51 | Built 2026-12-13. [Results](world.md#n2e-test-results-2026-12-14-dev-pc-game-251): the door's entity came in 65 ms after its node; shown again, it was the working door |
| The release check: REDnode 0.97.0 on the official RED4ext 1.32.0 | In the game | Release | Passed 2026-12-14 (dev PC, all 4 steps) | REDnode 0.97.0, REDswap 1.1.2, RED4ext 1.32.0 (EDGEdeck, in place of the fork build), game 2.51 | The game starts and F10 works; RED4ext 1.32.0 loaded REDnode 0.97.0 and REDswap 1.1.2; an archive swap through REDswap (the Workspot spike's variants) in 122 ms with 0 faults; a spawned person played a written workspot |
| [Workspot spike: the T pose, the blend and a hold (#46c, #68)](world.md#workspot-spike-test) | In the game | World | Ran 2026-12-15 (dev PC, all 5 steps; the Looks by Claude's screenshots): an enter blend of 1.5 s hides the T pose, time dilation holds nothing, the freeze flag holds nothing | REDnode 0.98.1 (built for 0.97.0), Workspot spike 0.1.0, game 2.51 | Built 2026-12-14. Stand-in check: 22 (scratchpad `ws46/stand/check.mjs`) |
| [Archive swaps from a tool, with the MCP server off](#archive-swaps-from-a-tool-01010) | In the game | MCP | Passed 2026-12-21 (dev PC, all 5 steps: the Editor request window fit, the first swap 155 ms after the Allow, the second with no question, 149 ms) | REDnode 0.102.0 (built in 0.101.0), REDswap 1.1.3 | Built 2026-12-16. Check: scratchpad `edarch/check.cjs` (18: the real channel over HTTP with main.js's own sections) |
| [IK spike: a hand held on another body (grapples)](world.md#ik-spike-test) | In the game | World | Ran 2026-12-21 (dev PC): steps 1, 2, 4 and 5 passed; step 3, the spike's own grab points, does not work yet (a research item; [results](world.md#ik-spike-results-2026-12-21-dev-pc-rednode-01021-ik-spike-016)) | REDnode 0.102.1, IK spike 0.1.6 | Built 2026-12-18; the spike runs on REDnode 0.100.0 or later. Nothing checked outside the game yet beyond a syntax check |
| [Workspots: pause, a moment in a clip, blends (#46c, #68)](world.md#pause-and-seek-test) | In the game | World | Passed 2026-12-21 on 0.102.0 (7 of 7, [results](world.md#pause-and-seek-results-2026-12-21-dev-pc-rednode-01020)); failed 2026-12-18 on 0.101.1 (a crash at the first signal), fixed in 0.101.2 | REDnode 0.102.0 (built in 0.100.0), Workspot spike 0.2.0 | Built 2026-12-16. [First run](world.md#pause-and-seek-first-run-2026-12-18-dev-pc-rednode-01011-a-crash-fixed-in-01012): the native function table is an array in place on 2.51. `REDnode_workspot_tests` finds the code once in the 2.51 exe; stand-in check scratchpad `p68/check.mjs` (17) |
| [Input to the game, for tests run by an assistant (#57 step 3)](game-tests.md#step-3-test) | In the game | MCP | Passed (steps 1 to 7 on 2026-12-18, step 8 on 2026-12-21) | REDnode 0.101.1 (built in 0.99.0); step 8 on 0.102.0 | Built 2026-12-15. Claude drives over MCP; the player allows the session and opens F10 once |
| [A weather hold carried in a save](world.md#a-weather-hold-carried-in-a-save-test-0990) | In the game | World | Passed 2026-12-18 (dev PC, all 3 steps) | REDnode 0.101.1 (built in 0.99.0), game 2.51 | Built 2026-12-15, from RN45's finding. Given back 8 s after V arrived |
| [Assistants open and close the overlay, and the mode after a Test session answer (0.101.3)](mcp.md) | In the game | MCP | Passed 2026-12-21 (RN46's step 1, and EDGEweb's sessions of 2026-12-20: the overlay back after Allow, overlay_mode from test_call both ways) | REDnode 0.101.3 | Built 2026-12-20 at EDGEweb's ask (the owner's yes). Seen in RN46's sitting: step 1 (no second F10 after Allow) and Claude's own `overlay_mode` calls with pictures. Check: scratchpad `om/check.cjs` (32: the real MCP server, `setOverlayMode`, the Test session window with a timeout, the pause menu and a new game) |
| [The Test session window: your own length, and a window as tall as its text (0.101.4)](mcp.md) | In the game | MCP | Passed 2026-12-21 (RN46's step 1; the length field used by the owner for EDGEweb's session of 2026-12-20; the window's text fits) | REDnode 0.101.4 | Built 2026-12-20, asked for by the owner (EDGEweb said the session ended at its 60 minutes; the window's text ran off its bottom edge). Seen in the next sitting: the field holds the asked length, a changed length is the session's, and nothing is cut. Mock check: scratchpad `tl/run.sh` (54: the real MCP server, the window over DevTools, short and 300-character reasons, bad values, the fit refused for other windows, no place saved), with pictures `tl/short.png` and `tl/long.png` |
| [Click and type in players' windows: window_input and window_controls (0.101.5)](mcp.md) | In the game | MCP | Passed 2026-12-27 (dev PC, REDnode 0.105.1, RN53, all 4 steps: in a test session, typed Nomad into the UI kit's Call sign field and pressed Enter, its note showed; Ctrl+A and V replaced the text and read back as V; the session ended; and once more outside the session, asked first). Before: used in the game 2026-12-20 by EDGEweb (clicks by text, exact text and point, and waits, on EDGEdirector's window; a title-bar drag does not move a window, as designed) | REDnode 0.101.5 | Built 2026-12-20 for EDGEweb's wiki pictures, the owner's go. Two reviews before it shipped found escalation routes (the Console, debuggers, the Mod Manager's inspector, the Mod Editor's Debug and Delete, typed keys read back); it now works only in players' packages without admin, agent or key permissions. Mock checks: scratchpad `wi/e2e/run.sh` (81 on players' windows pass; its 14 launcher and Mod Manager checks now meet the whole-window refusal), the attack pass `wa/` |
| [Mod Editor 0.3.2: paths from the user folder on](../packs/mod-editor/changelog.md) | In the game | Mod Editor | Passed 2026-12-28 (dev PC, the owner: the status line reads `Documents\REDnode\Mods`, no user name) | REDnode 0.105.1, Mod Editor 0.3.2, game 2.51 | Built 2026-12-26 at the owner's word through EDGEweb, so the Windows user name stays out of the wiki's pictures |
| [A swap refreshes only what uses its files](world.md#a-swap-reset-what-v-wears-and-a-mods-items-vanished-rednode-01075-2027-01-01) | In the game | World | **Passed** 2027-01-01 (EDGEweb, 0.107.6: an unrelated swap left all 10 worn items alone; EDGEfab's swap refreshed its 6 only, the game's 4 left alone; no crash) | REDnode 0.107.6, game 2.51 | Found 2027-01-01 by EDGEweb on 0.107.4 (EDGEfab's items vanished after a workspot swap). The ring in first person is the game's rule for face-record items |
| [Immersive mode](overlay.md#immersive-mode-test) | In the game | Overlay | Partly run (2026-12-31, EDGEweb: steps 1 and 4 as expected, 5 in part; steps 2, 3 and the look of 6 are the owner's) | REDnode 0.107.4, Immersive test 0.1.0, game 2.51 | RN63. Built 2026-12-31 at the owner's yes to every recommendation. Checks: scratchpad `t107/run2.sh` (18, dev and packaged host), `REDnode_tests` |
| [The game's menu cursor](game-tests.md#the-games-menu-cursor-test) | In the game | `game_input` | **Passed** 2026-12-31: steps 1 to 4 on 0.107.1 and 6 on 0.107.2 by EDGEweb's runs (the pointer moved 0 px in 761 samples; the held point let go at the session's end), step 5 by the owner on 0.107.2 (on a perk screen: the cursor followed the mouse again, logged "the player moved the mouse: the held point is let go"). Failed on 0.107.0 (2026-12-30, EDGEweb's run: steps 2 and 4, the menus place the cursor from `GetMessagePos` on raw movement); mended in 0.107.1 (in the game since 2026-12-31 07:03, EDGEweb's deploy on the owner's yes), not run | REDnode 0.107.1, game 2.51 | RN59. Built 2026-12-30: a `point` step through the exe's own `GetCursorPos` import, the owner's pointer never moved. Checks: `REDnode_inject_tests`, scratchpad `t107/run.sh` (dev and packaged host) |
| [Mods' tools, frames and the TEST line](game-tests.md#mods-tools-frames-and-the-test-line-test) | In the game | Test sessions | **Passed** 2026-12-31: steps 1, 3, 5, 6, 7 on 0.107.0 (2026-12-30) and 4 on 0.107.2 by EDGEweb's runs; step 2 on 0.107.2 by EDGEweb with the owner's cursor held on the TEST line (the tooltip stayed up, whole and unchanged, about 40 s while the counts went 39 to 42) | REDnode 0.107.0, game 2.51 (EDGEphone for steps 5 to 7) | RN59. Built 2026-12-30: `test_call` runs mods' tools under the box "Tools and assistants call mods", `window_input` reaches iframes (MB9), the TEST line. Checks: scratchpad `t107/run.sh` (36, dev and packaged host), `t106/run.sh` |
| [Save Manager 0.1.3: the test session's guards](save-manager.md#save-manager-013-the-test-sessions-guards-check) | In the game | Save Manager | Passed (2026-12-30, EDGEweb's run, all 7 steps) | REDnode 0.106.3, Save Manager 0.1.3, game 2.51 | RN58. Steps 6 and 7 make and delete a save, by the owner's word each. Gates the release of REDnode 0.106.3, REDagent 0.4.8 and Save Manager 0.1.3 |
| [A test session's boxes: REDnode's own windows](game-tests.md#a-test-sessions-boxes-test) | In the game | Overlay | Passed (2026-12-29, EDGEweb's runs with the owner, REDnode 0.106.1 and 0.106.3) | REDnode 0.106.0, REDagent 0.4.8, game 2.51 | RN56 (11 steps, RN55's rest folded in). Deployed 2026-12-29 as 0.106.1. Built 2026-12-28 from EDGEweb's ask and the owner's six boxes. Check: scratchpad `t106/run.sh` (22) |
| [A test session that lets tools call mods](game-tests.md#a-test-session-that-lets-tools-call-mods-test) | In the game | Overlay | Passed (2026-12-29, EDGEweb's runs; its last steps in RN56) | REDnode 0.105.3, EDGEdirector in VS Code with its game app, game 2.51 | RN55. Built and deployed through EDGEdeck 2026-12-28 from EDGEweb's EDGEdirector sitting: the Test session window's switch, a 408 for no answer, a 15 minute request. Check: scratchpad `t1053/run.sh` (15) |
| [A package stopped mid-line (#79)](world.md#a-package-stopped-mid-line-79-rednode-01052) | In the game | World | Passed (2026-12-28, EDGEweb's run on 0.105.3) | REDnode 0.105.2, EDGEdirector's game app, game 2.51 | Built 2026-12-28 from EDGEdirector's #79 (a crash at a package's stop mid-line). The speaker kept 5.9 s until her line ended, no crash. Check: scratchpad `s79m/run.sh` (6) |
| [Drone navigation spike 0.2.0 and world lines](world.md#drone-navigation-spike-020-test) | In the game | World | Not run | REDnode 0.108.0, Drone navigation spike 0.2.0, game 2.51 | Built 2027-01-02 from the owner's notes on the first run: world.drawLines and world.drawBox (the grid's green box, the path line), a tougher drone, roaming high and low, attacking low in front of V, escaping up and away when hit, smooth banked flight, the drone's own AI switched off as a fourth way. Checks: `REDnode_pins_tests` (4 new), scratchpad `drone/check2.mjs` (15), `drone/lines-host.cjs` (10) |
| [Drone navigation spike: 3D voxels](world.md#drone-navigation-spike-test) | In the game | World | Partly run 2027-01-02 to step 3 ([results](world.md#drone-navigation-spike-first-run-2027-01-02-dev-pc-rednode-01077-spike-010)): the grid built in 9.9 s; a transform does not hold (off by 0.4 to 2.1 m); 2 to 3.5 moves a second; health not read; replaced by 0.2.0's test | REDnode 0.88.0 or later, Drone navigation spike 0.1.0, game 2.51 | Built 2027-01-02 at the owner's word: a voxel grid of free space from ray casts, A* paths, an enemy drone under a behaviour script (patrol, combat, evade), three ways to move it. Stand-in check: scratchpad `drone/check.mjs` (13) |
| [Effects on a person or at a place (#76), and a vehicle's template refused (#72)](world.md#effects-test) | In the game | World | Passed 2026-12-27 (dev PC, second run, all 6 steps; the first run's step 5 failed, fixed in 0.105.1) | REDnode 0.105.1, game 2.51 | Built 2026-12-24 in EDGEweb's nightly run, from EDGEhack's H7.1 spike. Check: scratchpad `fx76/check.mjs` (17) |
| [World pins in a package's solo mode (#75)](overlay.md#world-pins-in-a-packages-solo-mode-test) | In the game | Overlay | Passed 2026-12-23 (dev PC, all 7 steps) | REDnode 0.102.2, Layers test 0.3.0, game 2.51 | Built 2026-12-22, asked for on #75. Checks: scratchpad `pins75.cjs` (9), `host75.cjs` (17). [Results](overlay.md#world-pins-in-a-packages-solo-mode-results-2026-12-23-dev-pc-rednode-01022) |
| [A key a package hears while you play (#77)](overlay.md#a-key-a-package-hears-while-you-play-test) | In the game | Overlay | Passed 2026-12-27 (dev PC, all 8 steps) | REDnode 0.104.0, Hotkey test 0.1.0, game 2.51 | Built 2026-12-26, asked for on #77 (EDGEmobile, for EDGEphone's phone in V's hand). Checks: scratchpad `hk/run.sh` (28, dev and packaged host) |
| [Clicks on a surface (#78)](overlay.md#clicks-on-a-surface-test) | In the game | Overlay | Passed 2026-12-27 (dev PC, all 8 steps) | REDnode 0.104.0, Surface spike 0.2.0, game 2.51 | Built 2026-12-26, asked for on #78 (EDGEmobile, for EDGEphone's phone in V's hand). Checks: `REDnode_surface_tests`, `REDnode_tests` (the routing) |
| [Semi-native apps: spike S1, the game's cursor](semi-native.md#s1-test) | In the game | Overlay | Passed 2026-12-27 (dev PC, all 9 steps; drifts near the corners) | REDnode 0.105.0, Cursor spike 0.1.0, game 2.51 | Built 2026-12-27 at the owner's word. [Results](semi-native.md#s1-test-results-2026-12-27-dev-pc-rednode-01050). Checks: scripts with redscript-cli and scc.exe (scratchpad `s1/check-scripts.ps1`), mock check scratchpad `s1m/run.sh` (6) |
| [A package takes the mouse (#73)](overlay.md#a-package-takes-the-mouse-test) | In the game | Overlay | Passed 2026-12-21 (dev PC, all 5 steps) | REDnode 0.102.0, EDGEfab's Shadow Box, game 2.51 | Built 2026-12-21, asked for by the owner. Check: scratchpad `tm/check.cjs` (25). [Results](overlay.md#a-package-takes-the-mouse-results-2026-12-21-dev-pc-rednode-01020) |
| [Weather on game 2.51](world.md#weather-on-game-251-test) | In the game | World | Passed 2026-12-15 (dev PC, all 5 steps; a REDnode hold carried in the save was not given back at the load: follow-up in world.md) | REDnode 0.98.1, Director spike 0.6.1, game 2.51 | Built 2026-12-14: the weather node reader follows 2.51's register. Weather unit tests pass with a 2.51-shaped case; the reader's logic finds the setter and flag in both real exes (scratchpad `g251/wxread.py`) |
| [V held while acting (#70)](world.md#v-held-while-acting-test) | In the game | World | Passed 2026-12-15 (dev PC, all 9 steps) | REDnode 0.98.1 (built in 0.98.0), V acting test 0.2.0, game 2.51 | Built 2026-12-14: `restrictions`, `blockAim`, `stopWorkspot({ atEnd })`, `writeWorkspot({ freeze })`. Checks: scratchpad `r70/check.mjs` (17) and `r70/host-check.mjs` (12). Then the EDGEanim pack's C-R6 and X6 by REDcode |
| [N2d both places (#24)](world.md#n2d-both-places-rednode-0962-2026-12-13) | In the game | World | **Passed** 2026-12-13 (dev PC: V stayed standing and walked on loaded ground, 54 nodes at the far point, no frame-rate cost) | REDnode 0.96.2, World nodes test 0.5.0, game 2.51 | Built 2026-12-13 from a static reading of the streaming job; `REDnode_vtable_tests` finds the worker once in 2.51; mock game 7 |
| [N2d: the world around another point (#24)](world.md#n2d-test) | In the game | World | **Passed** 2026-12-13 on 0.96.1, all 6 steps (V put back each time, a load gives it back; failed first on 0.96.0). Limit: V's ground unloads meanwhile | REDnode 0.96.1, World nodes test 0.5.0, game 2.51 | Built 2026-12-13. Mock game: 5 (scratchpad `n2d/run.sh`) |
| [N2c: lists, lookups, speed, MCP tools (#24)](world.md#n2c-test) | In the game, with Claude | World | **Passed** 2026-12-13 (dev PC, all 7 steps). Follow-up passed the same day on 0.95.3: the first pick after a load 79 ms (was 2.4 s), `#q001_door_v_flat` found through the game's `ResolveNodeRef` | REDnode 0.95.0, World nodes test 0.4.0, game 2.51 | Built 2026-12-13. Stand-in check: 4 (scratchpad `n2c/check.mjs`); the MCP tools build with their ask flags |
| [N2b: scene removals (#51)](world.md#n2b-test) | In the game | World | **Passed** 2026-12-13 (dev PC, 0.94.1, two dumpsters; a piece of cardboard stayed, likely drawn twice) | REDnode 0.94.1, World nodes test 0.3.0, game 2.51 | Built 2026-12-13. Stand-in check: 16 (scratchpad `n2b/check.mjs`) |
| [N2a: entities and the type filter (#24)](world.md#n2a-test) | In the game | World | **Passed** 2026-12-13 (dev PC, game 2.51): steps 1 to 5 and 7 to 10 on 0.93.1, step 6 (a car, a person outlined and hidden) on 0.93.3 | REDnode 0.93.3, World nodes test 0.2.0, game 2.51 | Built 2026-12-13, with the registry's start on 2.51 (the sector destructor found in its vtable, hidden nodes hidden again each frame). Checks: `REDnode_vtable_tests` (2.51 +0xe68110, 2.5 +0xcbcf08), the package's calls with a stand-in (scratchpad `n2a/check.mjs`, 10), `"worldNodes"` in the mock game (`n2a/run.sh`, 2) |
| [world.speak (#69)](world.md#69-next-scenes-that-ship-with-their-mods-plan-2026-12-12) | In the game | Feature | **Passed** 2026-12-13 (dev PC, REDnode 0.93.0 with Speak spike 0.4.7: Angie said and mouthed the made line both times) | REDnode 0.93.0, Speak spike 0.4.7, game 2.51 | Built 2026-12-12. Offline check: 18 (scratchpad `speak-check/check.mjs`) |
| [scenes.play and the matched clip (#69)](world.md#69-next-scenes-that-ship-with-their-mods-plan-2026-12-12) | In the game | Feature | **Passed** 2026-12-12 (dev PC, through EDGEquest's test 13 phase, since our s69 phase took no fact in that save): each play answered at the scene's end, a missing person was refused; the try ids: a swapped voice file plays, a mid-game registration needs a restart; a clip on a man's head rig plays on Angie | REDnode 0.92.3, Speak spike 0.4.3, the scene spike's eighteenth build, game 2.51 | Built 2026-12-12. Stand-in check: 8 (scratchpad `scenes-check/check.mjs`) |
| [#69 round 3: a scene of our own](world.md#69-round-3-passed-2026-12-12-dev-pc-game-251) | In the game | Research | **Passed** 2026-12-12 (dev PC, game 2.51): REDnode's Angie, found by the scene's tag, says her line with voice, lips and subtitle; twelve runs before it crashed or showed an open jaw, which was REDcode's LS2 archive replacing the women's face graph | Speak spike 0.4.0 and the scene mod's twelfth build from `tools/spikes/s69-scene`, REDnode 0.92.2, game 2.51 | Built 2026-12-11: two scenes (Angie found by tag, Angie spawned by the scene) and a looping quest phase started by facts; read back through REDbridge |
| [#69 round 2: the lips](world.md#69-round-2-test) | In the game | Research | Run 2026-12-11 (dev PC, game 2.51): subtitles work through the UI blackboard; no lips from the voice tag (inconclusive), a workspot face event, or the face clip as a clip. Next: what lip sync map path a line outside a scene looks under | Speak spike 0.2.0 on REDnode 0.92.1, game 2.51 | Built 2026-12-11: four tries (voice tag, a workspot face event, the face clip as a clip, subtitles through the UI blackboard) |
| [A person speaks a line (#69)](#a-person-speaks-a-line-69) | In the game | Research | Run 2026-12-11 (dev PC, game 2.51): the voice plays, positioned, through a clip change and a walk, and stops; no lip sync, no subtitles, no start part way in | Speak spike 0.1.1 on REDnode 0.92.1, game 2.51 | Built 2026-12-08. Stand-in check: 18 (scratchpad `s69/stand/check.mjs`) |
| [G3 Archive swaps on game 2.51 (0.92.1)](#g3-archive-swaps-on-game-251-0921) | In the game | Game 2.51 | Passed 2026-12-11 (dev PC, all 6 steps) | 0.92.1, REDswap 1.1.0 | Built 2026-12-11 from a static reading of 2.51's archive loader (docs/world.md, "REDswap on 2.51") |
| [G2 REDnode on game 2.51 (0.92.0)](#g2-rednode-on-game-251-0920) | In the game | Game 2.51 | Passed 2026-12-11 (dev PC, all 10 steps) | 0.92.0 | Built 2026-12-11 against the RED4ext.SDK fork's `patch-2.51`. Native tests pass, with the bones and sound patterns checked on the 2.51 exe; every compiled-in address hash checked against 2.51's list |
| [Get REDagent in the Mod Manager (0.91.0)](#get-redagent-in-the-mod-manager-0910) | In the game | Overlay | Passed 2026-12-11 (dev PC, 0.92.0, all 9 steps) | 0.91.0, REDagent 0.4.6 from GitHub | Built 2026-12-11. Mock game: 20 checks on the dev and packaged host, with a real download from GitHub (scratchpad `ra/run.sh`) |
| [Drop where I click (0.90.0)](#drop-where-i-click-0900) | In the game | World | Passed 2026-12-11 (dev PC, 0.92.1, all 8 steps); Esc retest passed 2026-12-13 (0.93.0) | 0.90.0, game 2.51 | Built 2026-12-08. Unit test `pins_test` (the line through a screen point lands back on it); mock game: 19 checks on the dev and packaged host (scratchpad `pc/run.sh`) |
| [World pins WP3: the Pins window (#43)](#world-pins-wp3-the-pins-window-43) | In the game, with the Console | World | Passed | 0.64.0, game 2.5 | Mock game: 43 checks (`world.pinSet`, `world.goTo`, the window's drops, sets, Hide all, clicks on pins, the session's end; scratchpad `wp3/check.mjs`). First run 2026-11-14: [results](world.md#wp3-test-results) |
| [World pins WP2 (#43)](#world-pins-wp2-43) | In the game, with the Console | World | Passed 2026-11-10 | 0.60.0, game 2.5 | **Pass**, every step (dev PC): about 60 us a frame with 11 followed pins (entity lookups 2.4 us each, ray casts about 22 us each, under one a frame). Before it: Mock game: 19 checks (styles, refusals, an entity pin, package and pin styles, a spawn's label) and a picture of the labels page (scratchpad `pins/run.sh`); MCP tools: 8 checks (`pins/run-mcp.sh`); unit test `pins_test` (24 checks) |
| [World pins WP1 (#43)](#world-pins-wp1-43) | In the game, with the Console | World | Passed 2026-11-09 | 0.59.0, game 2.5 | **Pass**, every step (dev PC): the field of view is vertical, 100 pins cost 7 us a frame to place, a ray cast tells a wall from a clear view, the host ended at the quit. Before it: Mock game: 3 pins, distances, refusals, one pins.set per change (scratchpad `pins/run.sh`); unit test `pins_test` (14 checks) |
| [EDGEhack's tools for REDagent (H4.6)](#edgehacks-tools-for-redagent-h46) | In the game, with REDagent | MCP | Passed 2026-11-11 | 0.63.0 + REDagent 0.4.2 + EDGEhack 0.0.30's server, game 2.5 | **Pass**, every step (dev PC): REDagent made Agent Heat on the Desk and tried it live through REDnode's shared REDbridge and editor channel; its name showed as its text key until packed. Outside the game: 8 checks on the dev host and 8 on the packaged one |
| [The launcher's filter and name links (0.63.1)](#the-launchers-filter-and-name-links-0631) | In the game | Overlay | Passed | 0.64.0, game 2.5 | **Passed 2026-11-14** on 0.64.0 (dev PC, every step). First look on 0.63.1 (dev PC, 2026-11-12): `counter` showed only Hello mod (its description says counter; the Counter apps were not pinned), fixed in 0.63.2. Mock game: 21 checks (scratchpad `lc/check.mjs`) |
| [A game started from VS Code (0.59.1)](#a-game-started-from-vs-code-0591) | In the game | Overlay | Passed 2026-11-10 | 0.59.1, game 2.5 | **Pass** (laptop): started by EDGEdeck's Run game with `edgedeck.launch` `exe`, the plugin dropped `ELECTRON_RUN_AS_NODE`, the host connected and F10 showed the launcher; the plugin logged `Unloading` at the quit |
| [Vortex installs REDnode (0.62.4)](#vortex-installs-rednode-0624) | Vortex, then in the game | Packaging | Passed 2026-11-11 | 0.62.4 + REDswap 1.0.3, Vortex, game 2.5 | **Pass** (dev PC): the player zip installed and deployed in Vortex with no "Invalid package" error, the overlay showed in the game, and a purge took REDnode out again (the next start loaded neither plugin) |
| [Edit and Run (UT3a)](ink.md#ut3a-test) | In the game | UI Tools | Passed | 0.55.0 + UI Workbench 0.2.0, Codeware, game 2.5 | Passed on the dev PC on 2026-11-02, with #37's test. The player's notes (resize, a splitter) went into 0.55.1. Mock game: 21 checks (scratchpad `ut3/check.mjs`) and Inspect's 40 |
| [UT3a polish (0.55.1)](ink.md#ut3a-polish-rednode-0551-ui-workbench-021) | In the game | UI Tools, Overlay | Passed 2026-11-03 | 0.55.1 + UI Workbench 0.2.1, Codeware, game 2.5 | Every step as expected (dev PC). Mock game: 19 checks (scratchpad `wb/check.mjs`) and the keys check's 19 |
| [Mod Manager details and status tooltips (0.56.1)](ink.md#mod-manager-details-and-status-tooltips-rednode-0561-ui-workbench-041) | In the game | Overlay, UI Tools | Passed 2026-11-03 | 0.56.1 + UI Workbench 0.4.1 | Every step as expected (dev PC). Mock game: 14 checks (scratchpad `mm2/check.mjs`) |
| [UT3c Export (UI Workbench 0.4.0)](ink.md#ut3c-test) | In the game | UI Tools | Passed 2026-11-03 | 0.56.0 + UI Workbench 0.4.0, Codeware, game 2.5 | Every step as expected (dev PC): the copy named after the window's content, one start on Run, the export installed and running. Export: 10 checks (scratchpad `ut3c/export-check.mjs`); converter 18; mock game 12 (`ut3c/check.mjs`), with UT3b's 23 and UT3a's 21 |
| [UT3b To source and Try (0.56.0)](ink.md#ut3b-test) | In the game | UI Tools | Passed 2026-11-03 | 0.56.0 + UI Workbench 0.3.0, Codeware, game 2.5 | Every step as expected (dev PC), with the quest tracker in place of the health bar, which hides out of combat. Two findings for UT3c (a window as the copy's root, Run's needless save). Converter: 16 checks (scratchpad `ut3b/source-check.mjs`); mock game: 23 (`ut3b/check.mjs`), with UT2's 44 and UT3a's 21 |
| [Search, clear and a live template (0.55.2)](ink.md#search-clear-and-a-live-template-rednode-0552-ui-workbench-022) | In the game | Overlay, UI Tools | Passed 2026-11-03 | 0.55.2 + UI Workbench 0.2.2, Codeware, game 2.5 | Every step as expected (dev PC; some Workbench steps run out of order). Mock game: 20 checks (scratchpad `t0552/check.mjs`) and UT3a's 21 |
| [A spawn that times out (#35)](world.md#35-test) | In the game | World | Passed | 0.53.0 + World objects test 0.2.4, Codeware, game 2.5 | 2026-11-02: the timeout removed the far box (3129 ms), `wait: false` answered in 109 ms and listed it not in the world yet, and the switch-off removed 2 entities (the near box and the kept far one). #35 closed. Stand-in host: 14 checks (scratchpad `w35/check.mjs`) |
| [Objects far from V (#41)](world.md#41-test) | In the game | World | Passed | 0.58.0 + World objects test 0.2.5, Codeware, game 2.5 | 2026-11-04: boxes in at 300 m, 1 km and 4 km in 0.1 s; still in with V 5 km away; 200 at a steady 130 to 133 fps; removed cleanly. [Results](world.md#41-test-results) |
| [Read and pick (UT2)](ink.md#ut2-test) | In the game | UI Tools | Passed | 0.53.2 + UI Workbench 0.1.0 (draft UI Tools zip), Codeware, game 2.5 | 2026-11-02, third run: 13 layers, picks of 1,300 to 1,650 widgets in 6 to 12 ms. 0.53.0 and 0.53.1 found 0 layers (Codeware's wrappers, then freed wrappers). The player's notes went into 0.53.3 |
| [UT2 polish (0.53.3)](ink.md#ut2-polish-test-0533) | In the game | UI Tools | Passed | 0.53.3 + UI Workbench 0.1.1, Codeware, game 2.5 | Run on 2026-11-02 (0.53.3): folds, hover and tip passed; boxes in a HUD entry's own window sit some 15 page px off. 0.53.4's scale moved them far off; 0.53.5 reports the slot numbers and reveals a pick in the tree (passed; the slot numbers were logged too early, and the Ink markup panel could not be picked under unseen layouts). 0.53.6 skips what is not drawn, ranks the smallest box first, fixes CName names and adds the tree's filter (the panel still could not be picked: off-screen layers first, and layout-sized widgets had no box). 0.53.7 uses the desired size, skips off-screen layers, and adds Pick inside and right-click set aside: [retest](ink.md#ut2-polish-retest-0537), **passed 2026-11-02**. Mock game: 40 checks Mock game: 17 checks (scratchpad `ut2/check.mjs`) |
| [Ink markup (UT1)](ink.md#ut1-test) | In the game | UI Tools | Passed | 0.52.0 (built in 0.51.0) + Ink markup 0.1.0, Codeware, game 2.5 | 2026-11-02, dev PC: every step as expected. Without the game: 46 checks with a stand-in transport (scratchpad `ut1/check.mjs`), the docs preview, and the mock game (`ut1/mockcheck.mjs`) |
| [The world flag and game text (#25, #26)](#the-world-flag-and-game-text-25-26) | In the game, with Claude | EDGEmobile's requests | 2026-10-30 | 0.47.0, game 2.5 | **Pass** (laptop), with one finding: `world` was right at every step, but went off at a load only when the player went, since the `OnDetach` wrap never sent its event; the Console showed the long refusal as `Uncaught:` only. Both fixed in 0.47.1: its [retest](#world-flag-retest-on-0471) **passed** on 2026-10-30 (laptop): `world` went off at the start of each load and at the main menu, 0.3 s before the player went. 0.47.2 moves the event's work off the worker thread it arrives on; a short check rides with the next test |
| [Tools Manager starts EDGEmat's server (0.45.1)](mcp.md#edgemats-tools-test) | In the game | E1 | 2026-10-30 | 0.47.0 + Admin Tools 0.1.0, game 2.5 | **Pass** (laptop): the EDGEmat group showed its 10 tools in a fresh session, no assistant asked first |
| [Roles (#20)](services.md#roles-test) | In the game | Services | 2026-10-29 | 0.45.0 + Roles test 0.1.0, Counter service 0.3.0, game 2.5 | **Pass** (dev PC): all eight steps. Mock game: 15 checks |
| [H2b preview spike](world.md#h2b-preview-test) | In the game | H2 | 2026-10-27 | 0.37.0 + Refresh test 0.3.0, RED Hot Tools 1.3.0+edgemodders.1, game 2.31 | **Pass** (laptop): the preview reached through Codeware's menu layer, alive after the menu closes; Reset preview showed the swapped version, menu open or closed; Game event not run (`DelayEventNextFrame` overload); step 2 unanswered (Scan still running) ([results](world.md#h2b-preview-test-results-2026-10-27-passed)) |
| [H2b refresh after a swap](world.md#h2b-test) | In the game | H2 | 2026-10-22 | 0.26.20 | **Pass** (laptop): four swaps both ways shown on V with no button; nothing else changed; base items Equipment-EX hides were reset from the second swap on, with nothing showing |
| [UI builder list](#ui-builder-list) | In the game | `ui.list` | 2026-10-20 | 0.26.13 | **Pass** (laptop): the list scrolls, the window does not, follow and Clear work |
| [Cursor flicker](#cursor-flicker) | In the game | Laptop cursor | 2026-10-19 | 0.26.1 | **Fixed** by an NVIDIA driver update: the arrow blinked in the game with DLSS on (laptop) and not with DLSS off; drawn on every frame, no jumps. Not a REDnode bug |

## Before any in-game test

| Step | How |
|---|---|
| Build | `.\tools\build-native.ps1` if `native/` changed. `npm run overlay:package` if the host, the launcher, the UI kit or the apps changed: the deploy copies the packaged host and the apps |
| Deploy | Close the game first. `.\tools\deploy-native.ps1 -GameDir '<game folder>'` (the default is Steam's). It changes the game folder, so ask the player first. With a packaged host deployed, the game starts it; close any host started by hand |
| Memory | The game needs about 12 to 16 GB of RAM. On a 16 GB machine, close other apps |
| Tie steps to the log | Switch on the **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Each mark goes to the Mod log and `red4ext/logs/rednode-mods.log` as `[timer] Mark: step N done at mm:ss`. Give this instruction first, above the steps. The tests below leave it out of each step |
| Read the logs | After the game process has exited (the logs can be empty before): `red4ext/logs/rednode-*.log` (the plugin), `rednode-overlay.log` (the host), `rednode-mods.log` (packages), `red4ext-*.log`, and `r6/logs/redscript_rCURRENT.log` for script errors. The expected plugin lines are in the [plugin README](https://github.com/Edgemodders/REDnode/blob/main/native/README.md) |
| Record | Results go in the phase's page and in this page's table. When a test shows how a game type behaves, add a note in `gameapi/notes/` |

The tests ran on Cyberpunk 2077 2.31 (Steam), RED4ext 1.30.0, at 3840 x 2160 SDR, mostly with a modded profile (Cyber Engine Tweaks, ArchiveXL, Codeware, TweakXL and others) unless a test says otherwise.

## Automated

### Unit tests

```powershell
.\tools\build-native.ps1
```

Builds the plugin and runs four test programs without the game. The build stops if one fails. Each prints `ok` or `FAIL` per check and `PASSED: 0 failure(s)`.

| Program | Source | What it checks |
|---|---|---|
| `REDnode_tests` | `native/tests/windows_test.cpp` | The overlay window manager: hit testing, click-through, focus, z-order, dragging, anchors, HUD input and hiding, keyboard routing |
| `REDnode_json_tests` | `native/tests/json_test.cpp` | The JSON parser of the game API |
| `REDnode_capture_tests` | `native/tests/capture_test.cpp` | The game picture's conversion: scaling, channel order, HDR10 and scRGB to SDR, base64 |
| `REDnode_audio_tests` | `native/tests/audio_test.cpp` | The Sound API: the four sample files decode (WAV, OGG, MP3, FLAC) at their length and not silent; pan left, right and centre on the stereo mix; the stereo mix reaches only the front pair of a 7.1 device |

### Build and type check

```powershell
npm run build
npm run typecheck
npm run docs:game
```

Expected: no errors. The `rednode` package's build generates its game types from the newest `gameapi/<version>/rtti.json`, now 2.5 (16,140 classes, 1,554 enums, 822 global functions, about 9.5 MB). `docs:game` builds the game API reference into `docs/game` in about a minute. The site's workflow runs the same on every push.

### Mock game

A stand-in for the plugin's end of the overlay pipe: it starts the host, plays a script of game events and input, answers game calls with fixed values, and saves each window's picture. Every host change since O3 was checked against it before the game. It is kept outside the repo (a dev tool, not maintained as part of REDnode), so this entry records what it is used for:

| Use | How |
|---|---|
| Start-up, discovery, launcher, saved choices | The host's log and the `window.open` commands it sends |
| Input, drag, hover, tooltips | Mouse moves, clicks, typing and wheel sent as the plugin's input events; a picture of the window after |
| Game calls | Fixed answers for the calls a sample makes (vitals, settings, time, TweakDB) |
| GPU sharing | Counted, not drawn: pictures come only from the CPU path (`renderPath: "cpu"` in the test's settings) |

Use a throwaway data folder (`--data-dir=`) so the player's settings are not touched.

## P1

### P1 probe

[Source](p1-results.md#session-2-ordered-retest). Last run 2026-10-11 (session 2), REDnode 0.1.0, the P1 probe build. **Pass.** The probe build's log lines are its own: re-running needs that build (commit history), so this test is a record more than a repeatable check.

Wait for Steam's cloud save sync before starting, and pause about 30 seconds after each step.

1. Launch the game and wait at the main menu. Expected: `REDnode 0.1.0 loading (P1 probe)`, `RTTI ready: 12039 types, 716 global functions`, `Game thread pump started`, then `Event drained on frame N: PlayerPuppet.OnGameAttached REDnode_Ping(21) = 42` about 2 seconds later. redscript logs `Compilation complete`.
2. Open the load-save list and back out, twice. Expected: no event, only `Pump heartbeat` lines.
3. Load a save. Expected: one event.
4. Save the game. Expected: no event.
5. Load a different save from the pause menu. Expected: one event.
6. Quit to desktop. Expected: `Game thread pump stopped after N frames`; RED4ext logs `REDnode has been unloaded`.

Showed: `OnGameAttached` fires at the main menu and at every save load, never on save or on opening the load list. Pump rate about 265 fps at the menu, 110 in gameplay. Open: why the main menu attaches a `PlayerPuppet`, and how to tell a real session start from it.

## Overlay

### Overlay proof of concept

[Source](overlay.md#running-the-test). Last run 2026-10-11 (run 2), REDnode 0.3.0, with CET and 10 other RED4ext plugins. **Pass** in both runs. The proof-of-concept panel was replaced by O1's windows, so this is a record.

1. Start the host by hand: `npm run overlay`. Expected: `Waiting for the game`.
2. Launch the game. Expected: a panel in the middle at the main menu (a placeholder with a moving cyan line without the host).
3. With the host: the demo app shows, the terminal prints `Connected to the game`, the clock ticks.
4. **F10**: a yellow cursor. Click **Click me**, type in the text box. The camera does not move. **Esc** gives input back.
5. Load a save. Expected: `PlayerPuppet.OnGameAttached` in the events tile. **Read player position**, walk, read again: V's coordinates change.
6. **F10** twice to hide, once more to show. Quit.

Showed: REDnode and CET draw together (REDnode chains the `Present` hook). Run 1 fixed the lagging cursor (the plugin draws it) and the missing caret (`focusOnWebView()`).

### O1 Windows

[Source](overlay.md#o1-windows-test). Last run 2026-10-11, REDnode 0.4.0. **Pass.** The demo and Signal apps were used; since O3 the host starts with the game, so skip "start the host".

1. Start the game. Expected: the demo (1024 x 640) and **Signal** (a 320 x 320 ring with a transparent middle and a yellow tab).
2. **F10**. Drag the demo by its title bar and Signal by its tab: they follow without lag.
3. Overlap them and click one: it comes to the front, the other's title dims.
4. Click inside Signal's transparent middle over the demo: the click reaches the demo.
5. **Ping** on Signal: it shows the game frame.
6. Click empty screen: interactive mode ends.
7. Restart the game: the windows come back where you left them.

### O2 UI kit

[Source](overlay.md#o2-ui-kit-test). Last run 2026-10-11, REDnode 0.5.0. **Pass.** Uses the **Kit** and **Native** apps.

1. Open **Kit** (every widget) and **Native** (the red **Open stash** button, lower right).
2. **F10**. In Kit, try every tab: buttons, toggles, slider, type a call sign and Enter, list and menu items. Hover **Hover me**: a tooltip.
3. Flip **Game theme** in Kit's title bar: the window switches to the game look (the HUD red theme). Since O6b the launcher's theme buttons also set it for every window.
4. Keyboard: Tab between widgets, arrows in the list and menu, Enter to choose.
5. **Open stash**, pick an item: a game-style notification. Drag the button by its grip.
6. Kit's **Sound** tab: pick a name, **Play**. Note which names sound.

Showed: game UI sounds play through `AudioSystem.Play` with no entity. Open: gamepad navigation; which sound names work.

### O3 Apps

[Source](overlay.md#o3-apps-test). Last run 2026-10-11, REDnode 0.6.0. **Pass.** The player's path: no host started by hand.

1. Check the game folder: `red4ext/plugins/REDnode/host/` and `apps/`.
2. Launch the game. Expected: the windows left on and the **REDNODE** tab at the lower left appear on their own.
3. **F10**, click the tab: the launcher lists the apps with versions and descriptions.
4. Switch an app on: it opens. Switch one off: it closes.
5. Quit. Expected: `REDnode-overlay.exe` is gone from Task Manager (the host runs in a job object).
6. Launch again: the choices were kept.

### O4 HUD widgets

[Source](overlay.md#o4-hud-widgets-test). Last run 2026-10-11, REDnode 0.7.0. **Pass, one open item.** Uses **Coords HUD** and **Game state**.

1. Launch the game. Expected: Coords HUD hidden at the main menu; Game state shows *Main menu / loading: yes*.
2. Load a save: Coords HUD at the top, its numbers change as you walk.
3. **F10**, click on Coords HUD: the click goes through it.
4. Inventory, map, then the pause menu: Coords HUD hides; Game state shows *Menu open: yes*.
5. Photo mode: Coords HUD hides.
6. Talk to an NPC, and trigger a cutscene if you can: note the **scene tier** shown and whether Coords HUD hid.
7. **F10** to hidden: everything hides.

Showed: a conversation is scene tier 2, so the HUD stays up. Open: the `scene` threshold (`SceneTier >= 4`) is **unverified**: no cutscene could be triggered. Check it on a fresh playthrough.

### O5 Performance

[Source](overlay.md#o5-performance-test). Last run 2026-10-12, REDnode 0.8.0. **Pass.** Uses **Perf**, **Stress** and **Signal**.

1. Launch the game. Expected: **Perf** at the top right says *Render path: GPU sharing*; *GPU-shared frames* counts up.
2. Every window looks right: no garbage, flicker, tearing or stale frames. Switch **Signal** on: its ring animates smoothly.
3. In interactive mode, click through Signal's middle: still works.
4. Switch **Stress** on. Note the game's frame rate, the overlay's CPU and GPU times, the host's memory and CPU.
5. Switch **GPU sharing** off in the launcher: windows reopen on the CPU path. Note the same numbers.
6. GPU sharing back on, Stress off.

Showed (Stress on, GPU sharing against CPU): 29 to 31 fps both; overlay GPU under 0.1 ms; 0 against 55 MB/s uploaded; host about 910 against 1,080 MB; about 60 to 100 MB per open window. Overlay CPU was about 1 ms a frame, fixed in O6a (0.11 to 0.15 ms). Open: measure again in a lighter scene than 30 fps.

### O6a Runtime

[Source](overlay.md#o6a-runtime-test). Last run 2026-10-12, plugin 0.9.0. **Pass.** Uses **Hello mod**, **Ticker mod**, **Crash mod**, the **Mod log** and Coords HUD. Needs a second save, and a way to edit `apps/hello-mod/mod.mjs` in the game folder.

1. Load a save, stand still 60 seconds. Expected: Hello mod at the right and Coords at the top show the same X, Y, Z.
2. **F10**. Hello mod: **Play sound** plays; **Follow** off stops the position; drag it by its title.
3. Launcher: the mods show **RUNNING · own process** and their memory. Switch **Hot reload** on, change `first version` in Hello mod's `mod.mjs`, save: the window comes back with the new text within seconds.
4. Switch **Mod log** and **Crash mod** on. **Throw an error**: Crash mod shows **CRASHED**, the Mod log shows the error in red, Hello mod keeps updating. **Restart**.
5. Mod log: **Errors only**, **Copy**: the crash and its line in `mod.mjs`.
6. Crash mod: **Hang forever**. Expected: after about 10 seconds **NOT RESPONDING**; Hello mod keeps updating. **Restart**.
7. **Shared process** on for all three: the launcher shows **shared process (3 mods)**.
8. Crash mod: **Kill the process**: all three **CRASHED**, then running again about 2 seconds later.
9. **F10** to hidden, 30 seconds, back to passive.
10. Inventory for 30 seconds: Coords hides, Hello mod and the Mod log stay.
11. Load a save: Hello mod's **Saves loaded** goes up by one.
12. Quit. Read `rednode-overlay.log` (perf and `Mod processes:` lines) and `rednode-mods.log`.

Showed: an own process is about 100 MB; three mods in one shared process about 150 MB against 370. Open: a worst frame of 21 to 25 ms when a window opens or closes (freeing a texture waits for the GPU), for O7.

### O6b Game API

[Source](overlay.md#o6b-game-api-test). Last run 2026-10-12, plugin 0.10.0. **Pass.** Uses **Vitals**, the **Game API mod**, Hello mod and Crash mod. Needs two saves and a way to get hurt a little.

1. Load a save. Expected: **Vitals** under Coords shows **HP**, **LVL** and **€$**; the Game API mod shows the same.
2. Compare with the game's health bar, character screen and inventory: they match. Vitals hides in menus.
3. **F10**. **Give 100 eddies**: both money values go up by 100.
4. **Wrong argument type**: "Refused, as it should be:" and the reason; nothing happens in the game.
5. **Use the player from before**: "Still valid" and V's position.
6. Hello mod: **Play sound** plays.
7. Launcher themes: **EDGE** turns every title bar solid yellow, **HUD red** red. Coords, Vitals and Native stay red.
8. Open the Mod log, switch Crash mod on, and click inside its window as soon as it appears, between its buttons: interactive mode does not end.
9. Crash mod off. **F10** to hidden, 30 seconds, back to passive.
10. Get hurt: HP drops in Vitals and the mod.
11. Load a different save, **Use the player from before**: "that game object no longer exists"; the values update.
12. Quit. The plugin log has no crash inside a game call; the overlay log has no "Released ... shared frame(s)" while hidden.

Open: `game.player.setHealth`, out parameters and `rtti.get` were not tried in this test (out parameters were later used in the Sound spike).

### O8 Mod Manager

[Source](overlay.md#o8-mod-manager-test). Last run 2026-10-13, plugin 0.14.0. **Pass.** Step 7 needs REDagent with the player's API key.

1. Deploy, load a save. Expected: every package still in the launcher; Hello mod shows in gameplay.
2. **F10**, launcher: **Mod Manager** first. Switch it on.
3. Sort by a column, search "hello", try the filters, page with **Next**.
4. Select Hello mod, **Pin to HUD** off. F10 to passive: its window goes. F10 to interactive: it is back. Pin it again.
5. Unpin something from the launcher (**L**): the launcher says "1 more in the Mod Manager". Pin it back.
6. Tick two or three rows, bulk **Off** then **On**.
7. Ask REDagent for a small new app: the launcher says "1 new"; the **New** filter finds it.
8. Close the Mod Manager with its close button: the launcher shows it off.

Showed: the cursor flickered with frequent Alt+Tab; plugin 0.14.1 ignores input while the game is not in front and logs "Overlay: the game left the front", confirmed in REDagent's C5 test.

### O9 Debugger

[Source](overlay.md#o9-debugger-test). Last run 2026-10-13, REDnode 0.16.0. **Pass.** Uses World test, Coords and Hello mod.

1. Deploy, load a save, switch **World test** on: its window shows at once (up to 64 windows).
2. **F10**. Mod Manager, Coords, **Window debugger: In the game**: a debugger with Elements. **Console**, `document.title`, Enter. Close it.
3. Same with **On the desktop**: DevTools opens on the desktop without taking focus. Alt+Tab to it and back.
4. Launcher: **Developer mode** on: a bug button by every close button. Click one: its debugger opens.
5. Hello mod, **Debug (Node inspector)** on: the mod restarts with an address. **Node debugger: In the game**. **Play sound** in Hello mod: "Sound button pressed 1 time(s)" in the Console.
6. **Sources**, Ctrl+P, `mod.mjs`, breakpoint on `presses += 1;` (line 28). **Play sound**: it stops there, no sound. Resume (F8): the sound plays. Remove the breakpoint.
7. **Restart** Hello mod: the Node debugger reopens. Debug off: it closes, the mod keeps working.
8. Developer mode off. Quit.

Showed: about 34 game calls a second cost 0.5 to 0.9 ms a frame. Open: what caused W1's drop to 30 fps.

### O10 Layers

[Source](overlay.md#o10-layers-test). Last run 2026-10-14, REDnode 0.18.0. **Pass.** Uses Layers test, Test timer, Hello mod, Coords and Vitals.

1. Deploy, load a save.
2. **F10**. Mod Manager: give **Test timer** "staying above other packages' windows". Give **Layers test** solo mode and switch it on: a faint tint covers the screen; the timer can still be clicked.
3. Click the tint, then the launcher tab, the Mod Manager and the timer: each takes the click. Open Hello mod: the tint stays above it, the tools stay on top.
4. Layers test: **Solo on**. Hello mod and HUD widgets go; the launcher tab shows "SOLO Layers test".
5. **End** by the launcher tab: everything comes back. **Solo on** again, then switch Layers test off: everything comes back.
6. World test **Spawn box**: since 0.18.1 a textured cardboard box.

### O11 Spaces

[Source](overlay.md#o11-spaces-test). Last run 2026-10-14, REDnode 0.21.0. **Pass.**

1. Deploy, load a save.
2. **F10**. Launcher, **Space**: **New**, `Combat`, Enter. The tab shows **▾ Combat**; package windows and HUD widgets go; launcher, Mod Manager and Test timer stay.
3. Ctrl+1: Main is back. Ctrl+2: Combat. Ctrl+1.
4. Hello mod's title bar, space icon: **Combat**. It goes; Ctrl+2 shows it. Ctrl+1.
5. Mod Manager's **Space** column shows each package's space. Coords: **All**: it shows in both spaces.
6. On a title bar: roll up, Pin to HUD; drag, then **Reset position**. Developer mode on: ⋯ on the far left holds the actions past three.
7. **Rename** Combat to `Driving`, then **Delete**: its windows come back to Main.

### Pointer lock

[Source](overlay.md#pointer-lock-test). Last run 2026-10-15, REDnode 0.22.0. **Pass.** Uses **Pointer lock test**.

1. Deploy, load a save.
2. **F10**, switch on **Pointer lock test**. Hold the right button on its pad and move: the cursor stays hidden where you pressed; Yaw and Pitch change smoothly. Let go: the cursor is back.
3. Hold the right button and press **Esc**: the lock ends; the overlay stays interactive.
4. Hold the right button and press **F10**: the lock ends with interactive mode.

Showed: Chromium drops `movementX` from injected moves, so the host sends raw movement and the page dispatches it.

### Polish 0.24.2

[Source](overlay.md#polish-0242-test). First run 2026-10-17, REDnode 0.24.4, without the timer. **Partly passed:** steps 2, 4 and 5 passed. Step 1 failed: no tooltips at all, in the game only (the mock game and an offscreen repro drew the title-bar ones). Step 3: Vitals and Coords showed on the boot loading screen, since the game makes a player there.

1. Load a save, **F10**. Hover a title-bar icon (roll up on the Mod Manager or the Test timer): a tooltip after half a second. Hover the launcher's **Open at start**: a tooltip explains it.
2. Make a second space if needed. Mod Manager, **Test timer**: the Space column says **All**, the space buttons are greyed, a note says it is a tool window.
3. Launcher: **Open at start** off. Restart the game: only HUD widgets at the main menu and after loading a save.
4. **F10**: the launcher and windows show. Start the timer again and Mark. Open at start back on if you like.
5. Since 0.24.4 (#13), with EDGEdeck installed and its **Get REDbridge** pressed before the game: **Packaging test** on, its REDbridge permission allowed. The Mod Manager says REDbridge was found in **EDGEdeck (Code)**; the window lists the archives.
6. Quit. The overlay log has `Open at start is off`, `Open at start: the overlay was opened`, and `Sound: the game's volumes are ... (a save loaded)` after each load.

### Polish 0.24.5

[Source](overlay.md#polish-0245-test). First run 2026-10-17 with 0.24.5: **the game crashed** at the title screen, from a weak handle taken as a strong one in the IsPreGame check. Fixed in 0.24.6. With 0.24.6: no crash; the main menu stayed on through the boot-time player and went off with the save (log); the **Open at start** tooltip showed; the title-bar icons still had none, because Chromium sent `pointerover` for the title bar but not for the icons inside it. 0.24.7 also checks `pointermove`: **passed** in game the same day, all steps. Retests 0.24.2's failed parts: tooltips through shadow roots checked in an offscreen repro only; the main menu by `IsPreGame()` unverified.

1. Start the game. Boot loading screen and main menu: no Vitals, no Coords. Load a save: both show.
2. **F10**, Test timer on, **Start**, **Mark**.
3. Hover **Open at start** and keep still: a tooltip.
4. Hover a title-bar icon (Roll up on the Mod Manager) and keep still: a tooltip. If not, leave the game running for an MCP `window_console` read of the `[rn-tip]` trace.
5. Quit. The plugin log has `Overlay: main menu on`, then `main menu off (player yes, IsPreGame false)` in the save, and no `could not read IsPreGame`.

### W3 REDbridge for players

[Source](world.md#w3-test). First run 2026-10-17: steps 1 and 2 passed; step 3 did not start REDbridge (the sample needs its **Archives** button) and step 4's "on" was never logged. Retest the same day with Packaging test 0.2.1: **passed**. REDbridge started from REDnode's copy on the per-user .NET and listed 57 archives; Tooltips on was logged and saved. **Update REDbridge** is unverified. Checked before the game: the install end to end into an empty `LOCALAPPDATA`, and the Mod Manager's button in the mock game. Needs `"bridgeTest": "clean"` in the host's settings, and really installs REDbridge and, if missing for this user, .NET 10.

**Update REDbridge** failed in game on 2026-11-16 (REDnode 0.66.10, found by the owner while testing EDGEmat's Wardrobe Designer): with REDcode's 0.13.0 running, the download of 0.14.0 completed, but the Mod Manager still offered the update and a second press did nothing. The status compared GitHub's release with the running copy, not the newest on disk, and the running copy was never stopped. Fixed after 0.66.10 (`useNewest` in redbridge.js: the running copy stops once no call waits, the next call starts the newest; the Mod Manager says which copy takes over). Checked with a stand-in REDbridge (scratchpad `bupd/check.cjs`, 14 checks). Retest: with an older REDbridge running, press **Update REDbridge**; expected: the button goes, the line names the new version (after "takes over" if a call was under way), and the host log has "takes over from" and "stopping it so the newer copy starts".

**The retest passed in game on 2026-11-18** (dev PC, REDnode 0.67.3, with REDbridge 0.14.0 running for Director spike): 0.15.0 downloaded and matched GitHub's SHA-256, the host logged "REDbridge 0.15.0 from REDnode takes over from 0.14.0 once no call waits (0 now)" and "stopping it so the newer copy starts with the next call", and the next Write and swap started 0.15.0 and packed with it. The same session checked `world.jumpWorkspot` answering false before Play ("A, B not in the workspot: press Play first"), then "all in 120 ms" after it.

1. Load a save, **F10**, timer. Mod Manager, **Packaging test**: ✕ `redbridge >=0.10`, the text naming 0.10.0 (58 MB), **Get REDbridge**.
2. **Get REDbridge**: steps and a bar, then ✓ `0.10.0 installed`, "REDbridge 0.10.0 from REDnode".
3. Packaging test off and on: its window lists the archives.
4. Launcher **Tooltips** off: no tooltip on a title-bar icon; on: tooltip again.
5. Quit. The host log has the newest release, the SHA-256 match, .NET, `ready, 0.10.0 from REDnode`, and the Tooltips lines.

### H0 and Welcome

[Source](world.md#h0-and-welcome-test). Last run 2026-10-18, REDnode 0.25.1, on the user's laptop. **Pass**, with a retest of step 3: the first archive picked, a scene mod missing its other parts and swapped at the main menu, crashed the game while RED Hot Tools loaded it (its log stops at "Loading updated archives..."); a plain archive in a loaded save passed. Load a save before the swap. [Results](world.md#h0-and-welcome-results). On a PC without EDGEmat's probe, copy any plain `.archive` from `archive/pc/mod` (no `.xl`, no required mods).

1. Start: the Welcome window at the main menu, Showing lit. F10: Using lit. **Got it** closes it. Load a save, start the timer.
2. Launcher: switch **Welcome** on, it opens; close it with ✕.
3. In the game, `EDGEmat_M0_probe.archive` copied into `archive/pc/hot`: RED Hot Tools swaps it; play on half a minute.
4. Quit. RED Hot Tools loaded, `Archives reload completed`, `Welcome: closed`, no crash.

### H1 archives.reload

[Source](world.md#h1-test). Last run 2026-10-19, REDnode 0.26.0, on the user's laptop. **Pass**: a swap took about 70 ms on the game thread, `Nope.archive` was refused, the permission check refused a swap before **Allowed** was on, and the game quit cleanly. A path pasted in double quotes was refused; fixed after the test. Retest 2026-10-19, REDnode 0.26.1, on the laptop: **pass**, a path from **Copy as path** swapped with its quotes, and with spaces around them (70 and 75 ms). [Results](world.md#h1-test-results), [retest](world.md#h1-quoted-path-retest). To check quotes again: paste a path from **Copy as path** in step 2. Needs RED Hot Tools, and **Hot swap test** switched on in the launcher with **Allowed** on beside its "Asks for swapping archives..." line (the permission, not a swap). `Plain.archive` is any small archive in `archive/pc/mod` known to work, with no `.xl` and no required mods.

1. Load a save, start the timer.
2. Hot swap test: `Plain.archive`, **Swap**: "1 swapped in N ms"; note any stutter.
3. `Nope.archive`, **Swap**: not found.
4. Play on half a minute.
5. Quit. Host log: `Archives: hot-test swaps Plain.archive` and `1 reloaded`; RED Hot Tools' log: `Archives reload completed.`; `archive/pc/hot` empty; no crash.

### H1b sound pak check

[Source](world.md#h1b-test). First run 2026-10-19, REDnode 0.26.2, on the laptop: run A passed (refused, no crash; a plain swap watched with no faults); run B crashed with nothing in the fault log; run C, paused, did not crash, but the sound stayed the base game's ([results](world.md#h1b-test-results)). Found first on 2026-10-19: swapping an archive with the game's sound paks crashes the game on any route ([limit](world.md#h1-limit-sound-paks-crash-a-swap)). Needs RED Hot Tools, Hot swap test with **Allowed** on, a sound archive from EDGEwave (not installed) and a plain archive known to swap. Runs B and C use the spike settings `"soundPakSwap": "try"` and `"swapPause": "pause"` in the host's `settings.json`, removed afterwards.

1. Run A: load a save, timer; swap the sound archive: refused, no crash.
2. Swap the plain archive: "1 swapped"; the plugin log has the fault watch start and end, 0 faults.
3. Run B, `"soundPakSwap": "try"`: swap the sound archive; expected to crash. Send `rednode-faults.log`, the host log, the plugin log and RED Hot Tools' log.
4. Run C, with `"swapPause": "pause"` too: the same, with the game paused around the swap.

### H1c-1 sound state

[Source](world.md#h1c-1-test). First run 2026-10-19, REDnode 0.26.3, on the laptop: **pass**. The patterns found the tables, every read worked, and the swap left the index unchanged; the swapped sound then played silent, which the readings explain ([results](world.md#h1c-1-test-results)). A read-only look at the game's sound pak index and open paks (`opus.state`, `archives.soundState`), around drawing the katana and a paused sound swap. Needs RED Hot Tools, Hot swap test 0.2.0 with **Allowed** on, `EDGEwaveTest.archive` (not installed), and the spike settings `"soundPakSwap": "try"` and `"swapPause": "pause"`, removed afterwards.

1. Load a save with the katana not drawn; timer.
2. Sound state with the overridden sound's id (EDGEwave's hash): index, open paks, where the sound is.
3. Draw the katana, put it away; Sound state.
4. Swap the sound archive: three state lines (before, after, after the unpause); no crash.
5. Draw the katana; note what played; Sound state.
6. Quit. Plugin log: `Opus: found the sound pak tables`; send the mods, plugin, host and fault logs.

### H1c-2 sound index reload

[Source](world.md#h1c-2-test). Built 2026-10-19 in REDnode 0.26.4: with `"soundPakSwap": "reload"`, a sound archive is swapped with the game paused and the plugin loads the game's sound index again on the audio thread; 0.26.5 also holds the audio thread for the whole swap. Needs RED Hot Tools, Hot swap test with **Allowed** on, `EDGEwaveTest.archive` (not installed) and its sound id (746693166), the setting removed afterwards; swap in gameplay with F10. First run 2026-10-19 on 0.26.4: a crash at step 4 with the setting still "try" ([first run](world.md#h1c-2-test-first-run-0264)). The same build has the Welcome window's F9 note: switch Welcome on in the Mod Manager to see it.

1. Load a save with the katana not drawn; timer.
2. Sound state with the sound id.
3. Draw the katana: the base sound.
4. Swap the sound archive: "the audio thread waits for the swap" in the host log and "sound index reloaded ..." in the Mod log; no crash.
5. Draw the katana: EDGEwave's sound is the goal; note what played.
6. Sound state.
7. Play a minute; note missing or wrong sounds.
8. Swap again, draw the katana.
9. Quit. Plugin log: `Opus: REDnode's callback runs at the end of each audio frame`, `Opus: reloaded the sound index`, and at exit `Opus: REDnode's audio callback unregistered`; send the mods, plugin, host and fault logs.

### H1c-3 held sounds

[Source](world.md#h1c-3-test). Built 2026-10-19 in REDnode 0.26.6: `archives.soundState()` says which sounds the game holds loaded, and a reload lists the held sounds that keep their old data. Same setup as H1c-2; remove `EDGEwaveTest.archive` from `archive\pc\mod` before each game start. First run 2026-10-19 on 0.26.6 and 0.26.7: pass ([results](world.md#h1c-3-test-results)).

1. Load a save with the katana not equipped; timer.
2. Sound state: "not held".
3. Swap: reloaded; the held sounds with old data listed.
4. Equip and draw the katana: EDGEwave's sound expected.
5. New session (archive removed): draw the katana, Sound state: held?
6. Swap: is the katana listed? Draw: which sound?
7. Unequip, wait, Sound state, equip, draw: which sound?
8. If still the base sound: load the save, draw.
9. Quit; send both sessions' logs.

### H1d sound swaps

[Source](world.md#h1d-test). Built 2026-10-19 in REDnode 0.26.8: sound archives swap with the hold and the reload by default, and the old index is freed. No sound settings; `EDGEwaveTest.archive` not installed; swap in gameplay. First run 2026-10-19 on the laptop: **pass** ([results](world.md#h1d-test-results)).

1. Load a save with the katana not equipped; timer.
2. Swap: "sound index reloaded ... the old index freed", and the note.
3. Equip and draw the katana: EDGEwave's sound.
4. Swap again; draw: which sound?
5. Two minutes of play; note missing or wrong sounds, stutter.
6. Welcome window: the F9 note.
7. Quit; send the logs.

### SP1 sound spike

[Source](sound.md#sp1-test). Built 2026-10-19 in REDnode 0.26.9: the Sound Tracer's hooks (Wwise's PostEvent and the sound lookup), an event played by name, a game sound played by id. The Sound spike app, switched on, with the bridge permission.

| Run | Build | Result |
|---|---|---|
| 2026-10-20, laptop | 0.26.9 | **Passed** ([results](sound.md#sp1-test-results)): the hooks attached at runtime in under 1 ms, no cost seen, 407 posts and 314 loads in 117 s with none dropped; an event and a raw sound played. No names, since the app loaded them before the bridge permission was allowed |

1. Load a save; switch on Sound spike; timer.
2. Trace about 30 s: still, walk, katana, inventory. Note any stutter.
3. Trace about 30 s: shooting or driving.
4. Play `ui_menu_onpress`, then an event from the "most posted" line.
5. Play sound 746693166.
6. Quit; send the logs.

### SP2 Sound Tracer

[Source](sound.md#sp2-retest-rednode-02612-or-02613). Built 2026-10-20 in REDnode 0.26.10: the Sound Tracer app, event names from the host, the trace log, `ui.copy`. REDbridge installed for names. 0.26.11 adds events played on V, Stop and Stop all, and a layout that cannot overflow sideways; 0.26.12 a close button, and a package's events stopped when it stops.

| Run | Build | Result |
|---|---|---|
| 2026-10-20, laptop | 0.26.10 | First look, no logs ([what was seen](sound.md#sp2-first-run-what-the-user-saw-02610)): a sideways scroll bar; Played rows silent (posted with no entity); no way to stop a long sound. Names work (seen in the spike) |
| | 0.26.13 | **Pass** except Play on Played rows: still silent ([results](sound.md#sp2-retest-results-02613)) |
| 2026-10-20, laptop | 0.26.14 | **Pass**: SP2b, an event's recordings through REDnode's engine ([steps](sound.md#sp2b-test-rednode-02614), [results](sound.md#sp2b-test-results)) |

1. Load a save; switch on Sound Tracer (no permission asked); timer.
2. Trace about 30 s: walk, katana, inventory. The window stays put, the columns scroll, events get names.
3. Scroll Played up (it stays), back down (it follows); filter `katana`, then clear it.
4. Pause 5 s, Resume: the waiting rows come in.
5. Play three named Played rows (foley, katana, ambience) and Stop any that keeps playing; Play a long Loaded row and Stop it; Stop all.
6. Copy a Loaded row, paste it in the bottom box, Enter: the same sound plays.
7. Play an ambience row, then close the Tracer with its ✕: the trace and the ambience stop.
8. Quit; send `rednode-sound-trace.log` and the usual logs.

### SP3 Sound Search

[Source](sound.md#sp3-test-rednode-02615). Built 2026-10-20 in REDnode 0.26.15: Sound Search in the Sound Tools pack (`packs/sound-tools/apps/sound-search`), `audio.searchSounds`, and the Tracer and Hot swap test moved into the pack.

| Run | Build | Result |
|---|---|---|
| 2026-10-20, laptop | 0.26.15 | **Pass**: every step ([results](sound.md#sp3-test-results)) |

1. Load a save; switch on Sound Search; timer.
2. `katana`: names load, then the katana events; open `w_melee_katana_equip`, play its recordings.
3. `fs concrete walk`: ▶ a few times, a different step each press.
4. `746693166`: `w_melee_katana_equip` opens with it marked.
5. ☆ an event and a recording; the Scratch tab has both, and plays them.
6. Restart the game: Scratch still has both; ✕ one.
7. Quit; send the logs.

### SP4 The pack

[Source](sound.md#sp4-test-the-pack-as-a-player-installs-it). Built 2026-10-20: Hot swap for players, the pack's zip (`npm run release:pack`), `requires: rednode`, the Sound Tools docs page. Run with the released REDnode 0.26.15 and the pack's test zip, put in as a player would, plus the Test timer's own zip (it is not in the release zip). First run 2026-10-20 on the laptop: **pass**, every step.

1. Fresh `red4ext/plugins/REDnode` from the 0.26.15 release, then the pack zip. The three apps listed, off, nothing missing; the Hot swap test gone.
2. Hot swap: allow it, swap a plain archive and a sound archive.
3. ↻ on a recent swap.
4. A short trace and a search, each playing something.
5. Restart: Recent kept.
6. Quit; send the logs.

### UI builder list

Built 2026-10-20 in REDnode 0.26.13: `ui.list` in the UI builder, sample **Live log mod** (`apps/list-mod`, closed at start). Checked in the docs simulation and the real host with the mock game (the list overflows and scrolls, the window keeps its size, it follows the newest line, it stays when scrolled up, Clear empties it). **Passed** in the game on 2026-10-20 (laptop, 0.26.13).

1. In the Mod Manager switch on **Live log mod**. A line arrives every two seconds.
2. Press **Add a line** until the list is full: the list scrolls, the window does not.
3. Scroll the list up: it stays put while lines arrive. Scroll to the bottom: it follows again.
4. Press **Clear**.

### Cursor flicker

[Source](overlay.md#cursor-flicker-test). First run 2026-10-19, REDnode 0.26.1, on the laptop: flicker in the game and not in the pause menu, though the arrow was drawn on every frame without jumps; it came only with DLSS on. **Fixed** the same day by updating the NVIDIA driver; not a REDnode bug ([results](overlay.md#cursor-flicker-first-run)). For the laptop where the overlay's arrow flickered in the game. Notes typed in the Test timer go out with the next **Mark**.

1. Load a save, F10, start the timer; touchpad still 10 s.
2. Move slowly 10 s.
3. Pause menu open, F10; still and moving 10 s.
4. Pause menu closed, F10; fast circles 10 s.
5. Quit. Plugin log: `Overlay: cursor` lines for each step.

### O12 Console

[Source](overlay.md#o12-console-test). Built 2026-10-27 in REDnode 0.42.0: the built-in **Console** (`packages/overlay/console`) and `game.player.addItem`/`removeItem`. Checked in the mock game, in development and with the packaged host (scratchpad `console/check.mjs`, 21 checks). **Passed** in the game on 2026-10-27 with 0.42.1, after 0.42.0 lost the history at Stop ([results](overlay.md#o12-console-test)).

0. Test timer: Start, Mark after each step.
1. Load a save, F10, switch on **Console** in the launcher: it opens at the top with a welcome line.
2. `addItem("Items.Pants_01_basic_01")`: added; the trousers are in the inventory.
3. `addItem("Items.Pants_01_basic_09")`: a red error, no such record.
4. `addItem("Items.money", 1000)`: eddies up by 1,000.
5. `pos()`, fold it open; `await api.GetPlayer(game.instance)` shows `PlayerPuppet #...`; `await $_.GetDisplayName()` answers.
6. Up twice brings entries back; `help()` lists the shortcuts; `game.pl` + Tab gives `game.player`.
7. `while (true) {}` shows RUNNING; **Stop** brings the Console back; `1 + 1` answers 2.
8. Close with ✕, switch on again: history is still there.
9. Quit.

## MCP server

### C1 Kernel MCP server

[Source](mcp.md#c1-test). Last run 2026-10-12, host 0.4.0. **Pass.** Needs Claude Code on the same PC. Uses Crash mod, Hello mod, Coords and Vitals.

1. Load a save. **F10**, launcher: **MCP server** on, **Copy setup**.
2. Alt+Tab to a terminal, run the copied command, then `claude mcp list`: `rednode` connected.
3. In a **new** Claude Code session, ask in turn:
   1. "Using the rednode tools, what are V's health, level and money?" (allow each `api_call`)
   2. "Show me the errors in the REDnode mod log." (first switch Crash mod on and press **Throw an error**)
   3. "Capture the Hello mod window and tell me what it shows."
   4. "What does the game show right now, and what does the overlay cost?" (once in gameplay, once with the inventory open)
   5. "Close the Coords HUD, then open it again."
   6. "Give V 50 eddies." (Claude Code asks first; check Vitals)
4. Quit. `claude mcp list`: `rednode` fails to connect, as expected with the game closed.

### MCP asks before changes

[Source](mcp.md#how-api_read-tells-a-read). Built 2026-10-21, REDnode 0.26.16, asked for by EDGEchat. Checked with an MCP client against a stand-in for the game: only `api_call` and `archives_reload` carry the ask flag, `api_read` runs `GetPlayer`, refuses `GiveItem`, and runs a record's `DisplayName` once `tweakdb` returned the record. Not run in the game yet. Needs Claude Code with REDnode's server (EDGEchat's `edge` plugin, or added by hand), in **auto mode**, so any question asked comes from the flag. Uses an archive you can swap, such as one of the H2a trouser versions, and Vitals.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load a save. **F10**, launcher: **MCP server** on. Start a **new** Claude Code session in auto mode. **Mark**.
2. Ask "Using the rednode tools, what are V's health, level and money, and what is in V's leg slots?" It should use `api_read` and **not** ask you. **Mark**.
3. Ask "Use api_read to give V 50 eddies." `api_read` should refuse it, and Claude Code should move to `api_call`, which **asks you**. Allow it; check Vitals. **Mark**.
4. Ask it to give 50 more. It asks **again** (no "don't ask again"). Deny it this time. **Mark**.
5. Ask it to swap an archive into the game with `archives_reload`. It asks you; allow it. **Mark**.
6. Quit the game.

#### MCP asks before changes: results

2026-10-23, laptop, REDnode 0.32.0, Claude Code in auto mode with EDGEchat's `edge` plugin. Steps 3, 4 and 5 passed: `api_call` asked each time with no "don't ask again", a denied call did not run, and `archives_reload` asked. Step 2 asked as well: to read V's leg slot Claude Code called `GetItemInEquipSlot` through `api_call`. `api_read` refuses a name with a change word after its start, and "Equip" in "EquipSlot" is a noun; of 2.31's 9,504 names that start like reads, that rule refused 543, most of them reads. So the ask flag worked; the read rule did not. REDnode 0.32.1 refuses only a change word joined with `Or`, `And` or `Then` (7 names, all `GetOrCreate…` or `GetOrAdd…`). Retest: steps 0 to 2 only.

Retest, 2026-10-23, laptop, REDnode 0.32.1: **pass**. The same question (V's health, level, money and leg slots) was answered with no question asked.

### Launcher settings drawer

Asked for by the player on 2026-10-23, REDnode 0.32.2: the launcher's title is **REDNODE** (it was cut off), and its six settings moved to a **Settings** drawer on the right, opened with a gear at the right of the Theme row. The UI kit's `rn-window` gained `drawer` for it. Checked before the build in a picture of the real page with a stand-in for the host: all six settings fit beside the panel, bottoms in line.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. **F10**, open the launcher. The title reads **REDNODE** in full. If you had moved the launcher, it starts at its default place once (its page is wider). **Mark**.
2. Press the gear at the right of the Theme row. The **Settings** drawer opens on the right of the panel with GPU sharing, Hot reload, MCP server (with Copy setup), Developer mode, Open at start and Tooltips, each with a line on what it does, and the gear lights up. **Mark**.
3. Switch **Tooltips** off and on again: it works as before. Click on the game to the right of the panel while the drawer is closed: the click reaches the game. **Mark**.
4. Close the drawer with its ✕, open it again with the gear, then close it with the gear. Close the launcher with the REDNODE tab while the drawer is open: both go. **Mark**.
5. Drag the launcher by its grip, then use **Reset position** on its title bar: it goes back. **Mark**.
6. Switch the theme to **HUD red** and **EDGE** with the drawer open: the drawer follows. **Mark**.

### Development folders

[Source](overlay-apps.md#development-folders). EDGEchat's request #16, built on 2026-10-23 in REDnode 0.33.0: folders in the modder's own projects that REDnode also watches, with hot reload, set in the launcher's Settings drawer under Developer mode. Checked in the mock game with two folders set before the start: a copy of the Hello mod in a project folder ran instead of the installed one (logged as skipped), a folder that is itself a package started with `pkg.dir` its own folder, `pkg.appsDirs` held both folders and the apps folder, an edit to the copy's `mod.mjs` hot-reloaded it, and when the copy changed its `id` the installed Hello mod started again. Adding and removing a folder from the launcher was not run there.

Before: make a folder outside the game, for example `E:\Modding\DevTest`, and copy `red4ext\plugins\REDnode\apps\hello-mod` into it as `E:\Modding\DevTest\hello-mod`. In the copy's `rednode-app.json`, change `"name"` to `"Hello mod (dev)"`.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load a save. **F10**, the launcher, the gear: switch **Developer mode** on. **Development folders** shows under it. **Mark**.
2. Paste `E:\Modding\DevTest` into the field and press **Enter**. It is listed with **Remove**, and the launcher or Mod Manager shows **Hello mod (dev)**. **Mark**.
3. Open the **Mod Manager**: Hello mod (dev) has a **DEV** tag, and its details say "Development copy, from E:\Modding\DevTest\hello-mod" and name the installed copy it hides. **Mark**.
4. Switch Hello mod (dev) on if it is off. With **Hot reload** on, change a line in `E:\Modding\DevTest\hello-mod\mod.mjs` and save: the mod restarts with the change. **Mark**.
5. Press **Remove** beside the folder: the installed Hello mod comes back. **Mark**.
6. Paste a path that does not exist, then the game's own apps folder: each is refused with a message. **Mark**.
7. Quit the game. Send `rednode-overlay.log` and `rednode-mods.log`.

#### Development folders: results

2026-10-23, REDnode 0.33.0, the game run from the 2.31 backup folder: **pass**, all steps. The host log shows each step: at step 2 "Development folder added: E:\Modding\DevTest", the installed Hello mod skipped ("already loaded from E:\Modding\DevTest\hello-mod") and "New package: hello-mod (development copy, …)"; at step 4 two saves of `mod.mjs`, each "Changed: hello-mod (mod.mjs). Reloading."; at step 5 "Development folder removed" and the installed Hello mod back as "New package: hello-mod". The refusals of step 6 show only in the launcher, as designed, and the player saw both. #16 closed.

## Mod services

### SV1 Mod services and the Task Manager

[Source](services.md#sv1-test). Built 2026-10-24 in REDnode 0.34.0: calls between packages (Counter service and Counter panel) and the built-in Task Manager with End task. Checked in the mock game (17 service cases, a call across a hot reload, End task on a stuck mod in the shared process). The steps are on the source page.

### SV2 Service descriptions

[Source](services.md#sv2-test). Built 2026-10-24 in REDnode 0.35.0: services described by their JSDoc, calls checked before they reach the provider, `service.describe`, `rednode describe` for bundled packages, the Mod Manager's Service section. Checked in plain Node (29 reader cases) and the mock game (26 cases). The steps are on the source page.

### SV3 Mods' tools and the Tools Manager

[Source](services.md#sv3-test). Built 2026-10-24 in REDnode 0.36.0 with REDagent 0.3.1: `@tool` functions as MCP tools, `mod_services`, `mod_read`, `mod_call`, the Tools Manager's switches. Checked in the mock game as an MCP client (23 cases). The steps are on the source page.

## World API

### H2c-a World objects test

[Source](world.md#h2c-a-test). Built 2026-10-23: the spike of H2c, the **World objects test** app over REDnode 0.33.0. Needs Codeware, RED Hot Tools and two versions of an archive that replaces a prop mesh. The steps are on the source page.

First run 2026-10-25 on game 2.5 (REDnode 0.38.1, app 0.1.0), without RED Hot Tools (no 2.5 build), so without the swap steps: **pass** for spawn by record and by template, hold and friendly, the entity list, a prop, and Keep in saves. Targeting found nothing, and its empty list left Resources nothing to read (app 0.1.1 keeps the last list); a retest with Entity list then Resources passed: 12 entities, 217 files, about 1 s an NPC through `api`. Results: [H2c-a test: first run, game 2.5](world.md#h2c-a-test-first-run-game-25).

### Builder window scroll (0.38.2)

Built 2026-10-26 after the H2c-a swap run, where the World objects test's log (a `ui.list` with no height) was squeezed to nothing under its controls and could not be seen. REDnode 0.38.2 keeps such a list at least 160 px tall and lets the window scroll to reach it (`packages/overlay/builder/index.html`). Checked outside the game on a copy of that window: at 560 px tall the old CSS left the log 8 px, the new one 168 px with the window scrolling. Runs on game 2.5 (no RED Hot Tools needed).

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load a save. F10, Mod Manager: switch on **World objects test**. Its log shows at the bottom of its window, with "World objects test ready". **Mark**.
2. Press **Entity list** a few times. New lines show in the log and it follows the newest. **Mark**.
3. Scroll the window (wheel over the buttons) and the log (wheel over the log). Both move. **Mark**.
4. Open the Live log mod sample, if installed: its log fills its window as before, with no window scrollbar. **Mark**.

Run 2026-10-26 (game 2.5, REDnode 0.40.1), folded into the H2c-b test's step 1 with World objects test 0.2.0 and 0.2.1: **passed**. The window scrolls down to the log and the log shows its lines (the player's word; no timer mark). Step 4 was not run: the Live log mod is not installed.

### H2c-a World objects test: the 2.31 swap run

Swap run 2026-10-26 in the 2.31 backup (REDnode 0.37.0, RED Hot Tools 1.3.0, app 0.1.1, a box archive and a barrel at the box's path): **not run**. Every Swap was refused because the steps never said to allow the app to swap archives; they do now. The rest passed again (prop, respawn, entity list, Resources after Targeting). Rerun the same night with the permission: both swaps went through (77 and 71 ms) and **Respawn spawned** showed the new mesh both ways (box to barrel, barrel to box, about 200 ms); the existing prop did not change by itself; the appearance-again buttons did not run (they needed Entity list first; app 0.1.2 lists by itself). With 0.1.2: Who uses it found the spawned box by its mesh hash; look again, through missing and All near left it a box; respawn made it a barrel. Open: an appearance change on an entity whose `.app` names the swapped mesh. Vending machine runs (app 0.1.3, its cage swapped): look again with the same name did nothing; through another and through missing showed the swapped file both ways (cage to none, none back to cage); walking out of sight and back showed it too; the replacement drew nothing because it lacked the component's mesh appearance `device`. Results: [H2c-a: a game entity](world.md#h2c-a-a-game-entity-the-vending-machine). **H2c-a is done.** Results: [H2c-a swap run on 2.31: not run](world.md#h2c-a-swap-run-on-231-not-run).

### W1 World API

[Source](world.md#w1-test). Last run 2026-10-13, REDnode 0.15.0. **Pass.** Needs Codeware 1.14 or later. Uses **World test** (base-game assets only since 0.17.1).

1. Deploy, load a save. `r6/logs/redscript_rCURRENT.log` has no compile errors.
2. **F10**, Mod Manager: **World test** on. It says "World API ready (Codeware found)".
3. Face an open spot, **Spawn box**: a box about 3 m ahead; the time it took; `Entity/Initialize` and `Entity/AfterAttach` for it.
4. **Spin 10 s**: 5 seconds one move at a time, 5 seconds ten at a time, with moves per second for each.
5. **Remove**: the box goes; `Entity/Detach`.
6. **Next mesh**, **Spawn box**: the marker mesh. Remove it.
7. Quit. Compare moves per second with the frame rate in the perf lines.

Showed: spawn 254 to 257 ms. Awaited moves run one a frame; ten sent together run in the next frame (302 a second), so batching needs no special call. Open: whether the moves caused the drop to 30 fps.

### W2 Packaging

[Source](world.md#w2-test). Last run 2026-10-14, REDnode 0.17.0. **Pass.** Needs Codeware and ArchiveXL, a REDbridge (found in EDGEdeck's or REDcode's storage, or `REDBRIDGE_EXE`) and .NET 10. Uses **Packaging test**.

1. Deploy, load a save.
2. **F10**. Mod Manager, **Packaging test** (New filter): **NEEDS**. Under **Requires**: Codeware and ArchiveXL ticked with versions, `not-a-real-mod` crossed out. The **Errors** filter lists it.
3. Switch it on: its window lists the same three lines.
4. **Permissions**: where REDbridge was found. **Allowed** on.
5. **Archives**: 57 archives, about 584,000 files after a few seconds. **Search**: files named `player_ma_tpp`.
6. Launcher: **EDGE**, open a window debugger: its title bar is yellow. Switch back.

Showed: a RED4ext plugin counts as installed only with a DLL in its folder (0.17.1, #9).

### H2a Refresh test

[Source](world.md#h2a-test). Built 2026-10-21: the spike of `world.refresh`, the **Refresh test** app over the released REDnode 0.26.15. Needs RED Hot Tools, Codeware, and two versions (A and B) of a clothing archive with the same name. First run 2026-10-21: the game closed at step 2, swapped with the inventory open; later sessions showed swaps working and re-equipping showing the new version. Refresh test 0.2.0's Scan found no item in Legs. V wears them in Equipment-EX's Legs Middle. 0.2.2: **Off and on** works from A to B, not back. Next: Refresh test 0.2.3 ([steps](world.md#refresh-test-023-test)): take the trousers off before the swap.

1. Load a save wearing the item (A); Refresh test on and allowed; timer.
2. Swap B: no change by itself expected.
3. Take the item off and on in the inventory: B?
4. Swap A, **Re-attach**.
5. Swap B, **Reset look**.
6. Swap A, **Same look**.
7. Swap B, **Off and on**; still equipped?
8. An NPC: **Same appearance**, **Through a missing one**.
9. Spawn the item's mesh, swap, **Mesh off and on**.
10. Swap back, **Respawn**, **Remove**.
11. Quit; send the logs; put A back in `archive\pc\mod`.

## TweakDB API

### T1 TweakDB read

[Source](tweakdb.md#t1-test). Last run 2026-10-14, REDnode 0.19.0. **Pass.** Uses **TweakDB test**.

1. Deploy, load a save.
2. **F10**, Mod Manager: **TweakDB test** on, **Read**: `gamedataWeaponItem_Record`, the Lexington's quality, item type, display name, friendly name, tags and `FriendlyName()`.
3. Type `Vehicle.v_sport2_quadra_type66_player`, Enter: `gamedataVehicle_Record`. Then `Items.not_a_thing`: "No record".
4. **Vehicles**: the count and the time.

Showed: 7 values in 226 ms; 1,377 vehicle records in 26 ms. Open: names for hashed ids (REDbridge #3).

### T2 TweakDB write

[Source](tweakdb.md#t2-test). Last run 2026-10-14, REDnode 0.20.0. **Pass.** Needs TweakXL (1.11.4 in the run).

1. The TweakDB test shows no **NEEDS**. Load a save.
2. **Read**, then **Change**: the friendly name and `FriendlyName()` read "REDnode was here".
3. Switch the TweakDB test off and on, **Read**: `w_handgun_militech_lexington` again. The log: `Undid 1 TweakDB change(s) of tweakdb-test (the mod stopped)`.
4. **Clone**: `Items.REDnode_Test_Clone`, a `gamedataWeaponItem_Record`, friendly name "REDnode clone".
5. Quit. TweakXL's log has nothing from REDnode's calls.

Open: which objects already in the game see a change.

## Sound API

### S1 research spike

[Source](sound.md#s1-spike-results). Last run 2026-10-16, REDnode 0.23.1. **Partial**: a research test. Uses **Sound test** 0.1 (its spike buttons were replaced in 0.2.0, so this is a record).

1. Load a save. **Read settings**: the audio settings with their numbers.
2. Change master and effects volume in Settings, **Read settings**: the two values changed.
3. **Play test tone** and **Low** with game sound on: clean beeps, the game's sound keeps playing.
4. Pause menu, then the map: the "time" line.
5. Slow time (Sandevistan or scanner): the dilation number.
6. Walk, then only turn: the camera line changes, then stays.
7. Alt+Tab and back, **Play test tone**: still plays.
8. Switch Windows' output, **Play test tone**: which output plays it.

Showed: the volumes are under `/audio/volume` (Ints 0 to 100); `IsPausedState` is always false, the global dilation reads 0 in menus; the camera transform works with `api.$out`; miniaudio plays beside Wwise on an 8-channel device. Open: step 8 (following a change of output device) was skipped.

### S1 Play

[Source](sound.md#s1-play-results). Last run 2026-10-16, REDnode 0.24.0. **Pass but pan**, fixed in 0.24.1. Needs a Sandevistan for step 11. Uses **Sound test** 0.2.0.

1. Load a save. **Music (OGG)**: fades in over 1.5 s, loops every 8 s without a gap or click; the list shows it.
2. With music on: **Beep (WAV)**, **Chime (FLAC)**, **Voice (MP3)**: each plays once over the music.
3. **Voice +12 semitones** (an octave up, twice as fast), **Chime left**, **Chime right** (left ear, then right), **Beep in 2 s**.
4. **Music quieter**, then **Music louder**: fades down over a second and back.
5. Pause menu, then the map: the music stops and goes on from where it was.
6. Settings: **Music volume** to 30: the music is quieter. **Sound effects volume** down, **Chime (FLAC)**: quieter. Put both back.
7. **Master volume** to 30, **Beep (WAV)**: ours and the game's sound drop by about the same. Put it back.
8. **Mute in background** on, Alt+Tab with music on: silent in the background, plays again on return.
9. **Stop all**: fades out over half a second; "Nothing playing".
10. **Music (OGG)**, then switch Sound test off: the music stops.
11. A Sandevistan: note "global dilation" and "V's dilation".

Showed: pan did nothing on the 8-channel HDMI device (miniaudio pans only a stereo mix); a sound started in a menu waits for it to close; the Sandevistan sets the global dilation to 0.3 for 2 to 3 s while V's stays 1. Open: the scanner's slow motion (not the global dilation; the player suspects one of their mods); following a change of output device.

### S1 check, 0.24.1

[Source](sound.md#s1-check-rednode-0241). Last run 2026-10-16, REDnode 0.24.1. **Pass**, with step 2 passed in a retest the same day.

1. Load a save, Sound test on. **Chime left**, **Chime right**, **Chime (FLAC)**: left only, right only, both. The plugin log: `mixed in stereo to the front pair`.
2. Press **Beep (WAV)** first (0.24.1 reads the volumes only after a sound has played; 0.24.2 also at each save load). Settings: **Music volume** to 30, close the menus, wait 5 s: the overlay log reads `music 30` with the others at 100. Put it back: `music 100`.
3. Hold the scanner: note "V's dilation".

Showed: the volume reads follow each slider. Step 3: the scanner did not slow time in that run.

### The launcher's filter and name links (0.63.1)

Asked for by the owner on 2026-11-12. The launcher's "44 more in the Mod Manager" line is gone; in its place a filter box finds packages by name, every installed one while it holds text, pinned to the launcher or not (names starting with it first, then a word of the name starting with it, then names holding it; 0.63.2), and **Open** beside it says in its tooltip how many more packages and how many new ones the Mod Manager has. A package's name is a link: off, a click switches it on (which also opens the windows the player had closed); on, it shows its closed windows as the Mod Manager's **Show** does, or brings it from another space into this one. Its tooltip says which. In the game the cursor stays REDnode's arrow over a name (the plugin draws one cursor shape); the name lights and underlines.

| Step | Do | Expect |
|---|---|---|
| 1 | Load a save. F10, open the launcher | A filter box and **Open** at the top, no "more in the Mod Manager" line. Hover **Open**: "Open the Mod Manager", with how many more are there |
| 2 | Type `counter` in the filter, then `ink` | `counter`: Counter panel and Counter service, pinned or not, and not Hello mod (whose description says counter). `ink`: the Ink packages. Type `zzz`: "No package's name matches". Press the box's ✕: the launcher's own rows are back |
| 3 | Hover a package's name that is off (Test timer, for one) | It lights and underlines; its tooltip says **Switch on and show**. Click it: it switches on and its window shows |
| 4 | Close the Hello mod's window with ✕ (switch it on first by its name) | Its name's tooltip says **Show its closed window**. Click the name: the window is back, as with **Show** |
| 5 | Make a second space and move a package there from the Mod Manager's Space column, then switch back to **Main** | That package's name says **Bring it here from the ... space**. Click it: its window shows in Main, and a note says it was moved |
| 6 | Click the name of a package that is showing | A note: **Already showing** |

| Run | Result |
|---|---|
| First look, 2026-11-12, by the owner, dev PC, REDnode 0.63.1 | `counter` showed only Hello mod: the filter covered only the pinned rows and matched descriptions too. 0.63.2 matches names only, across every installed package |
| Retest, 2026-11-14, by the owner, dev PC, REDnode 0.64.0 | **Pass**, every step |
| Mock game, 2026-11-12, by Claude (scratchpad `lc/check.mjs`), on 0.63.2 | **Pass**, 21 checks: `counter` lists the two unpinned Counter packages and not Hello mod, and the line gone and Open's tooltip, the pointer cursor in the page, the filter's ranking (`vita` leaves Vitals then Ink vitals; `ink` the Ink packages first), no match, the filter kept across the 2-second refresh, clearing it, a click on an off package's name switching it on and its tooltip and switch following, and a shown one's note. Not checked there: closed windows and spaces (steps 4 and 5) |

### EDGEhack's tools for REDagent (H4.6)

REDnode 0.63.0 (with EDGEhack's server, from EDGEhack 0.0.30), REDagent 0.4.2, game 2.5, on the dev PC. REDagent makes a quickhack in the game and tries it live. Source: [docs/mcp.md, "EDGEhack's tools (H4.6)"](mcp.md#edgehacks-tools-h46). Ask REDagent in your own words; the words below are examples.

| Step | Do | Expect |
|---|---|---|
| 1 | Load a save. In the launcher, switch on **REDagent** and its **Allowed** switch for REDnode's tools (`mcp`) | REDagent's window opens |
| 2 | "Which EDGEhack tools do you have?" | It lists the `edgehack__hack_*` tools |
| 3 | "Find Overheat and tell me its Rare tier's RAM and upload." | It answers without asking you (the first call takes about 15 s: the game's TweakDB loads) |
| 4 | "Make a new quickhack from Overheat called Agent Heat, with 2 more RAM on every tier and Contagion's poison added." | It asks before each change, and says Agent Heat is on EDGEhack's Desk |
| 5 | "Try Agent Heat live and give me its Rare tier." | It asks first. The game shows the **Editor request** window for EDGEhack: **Allow**. Agent Heat (Rare) is in V's backpack. Put it in the cyberdeck and upload it on an enemy: it burns and poisons |
| 6 | "Stop trying it." | It asks first; Agent Heat stops working (the game is put back) |
| 7 | Quit the game. In VS Code, EDGEhack's Desk view | It lists Agent Heat. Claude reads the host log: `EDGEhack tools: edgehack 0.0.30 started`, each call, `Shared REDbridge: first call from EDGEhack` |

If the Admin Tools pack is installed, the Tools Manager also shows the group **EDGEhack** with its 8 tools.

| Run | Result |
|---|---|
| Outside the game, 2026-11-11, by Claude (scratchpad `h46/run.sh` and `h46/run-packaged.sh`) | **Pass**, 8 checks on the dev host and 8 on the packaged one (docs/mcp.md, "EDGEhack's tools (H4.6)") |
| In the game, 2026-11-11, by the owner, dev PC, REDnode 0.63.0, REDagent 0.4.2 | **Pass, every step.** The host log: EDGEhack's server started in 83 ms with 8 tools, on REDnode's REDbridge (`Shared REDbridge: first call from EDGEhack`), the catalog in 11.0 s; REDagent called `hack_find`, `hack_describe`, `hack_effects`, `hack_new`, `hack_edit` (four calls in one turn, each asking) and `hack_try`; the Editor request allowed, 303 TweakDB ops applied and `Items.EDGEhack_agent_heat_OverheatLvl2Program` given; Stop undid 196 changes (the rest are records made, which TweakDB keeps). The Desk's Agent Heat has RAM +2 on every tier and Contagion's poison. Seen: the live item's name was its text key (`LocKey#...`), not Agent Heat: a new quickhack's name is an entry of its own, which the game reads only at its start (EDGEhack's live names spike), so it shows after Pack and Play and a restart |

### Archive swaps from a tool (0.101.0)

The editor channel's `archives.reload`, asked for by the owner on 2026-12-16: a modder who never uses an assistant can leave the MCP server off and still swap a packed mod from REDcode. Claude sends the calls over HTTP as the tool "REDnode test", so it runs in the same sitting as RN46's other parts, after the Pause and seek round (whose archive it swaps again).

| # | Do | Should see |
|---|---|---|
| 1 | In the launcher's Settings, switch **MCP server** off, and tell Claude | Claude's own game tools stop working; the channel still answers |
| 2 | Claude asks for a swap. Press **F10** for the mouse | The **Editor request** window: "A tool asks to swap archives", with REDnode test's name and the archive's. The whole text fits |
| 3 | Press **Allow** | The swap goes through (Claude reads the answer), and the game runs on |
| 4 | Claude swaps again | No question this time |
| 5 | Switch **MCP server** on again | Claude's game tools work again |

### Try Live on the editor channel (#44)

REDnode 0.62.0, on the dev PC with the game running, Claude sending the calls from its session with a small script (`ed/try.mjs` in its scratchpad) while the owner plays. Overheat (Rare) in V's cyberdeck; **Quickhack test** off.

| Step | Claude sends | The owner sees |
|---|---|---|
| 1 | `tweakdb.apply` from "EDGEhack": two more Tier 4 RAM increases on Overheat (Rare) | The **Editor request** window: "EDGEhack on this PC asks to change the game while you play", "For: Try Live test". Press F10, then **Allow** |
| 2 | (the call goes on once allowed) | Scan an enemy: Overheat (Rare) costs more RAM |
| 3 | `tweakdb.apply`: Contagion's poison added to Overheat (Rare), then `quickhacks.refresh` | Upload Overheat on an enemy: burning and poisoned. No second Allow |
| 4 | `tweakdb.apply`: a new quickhack (a clone of Overheat (Rare) with no tier RAM increase, named Short Circuit), then `player.give` | "Short Circuit" (Rare) in the backpack: put it in the cyberdeck, scan: lower RAM, and it burns |
| 5 | `tweakdb.reset` | Take Overheat (Rare) out of the cyberdeck and put it back, scan: its RAM is back, and it no longer poisons |
| 6 | `tweakdb.apply` from "Other tool" | The Editor request window again, for Other tool: press **Deny**. The script reports 403 |

Then quit without saving (the given item's record is gone at the next start). I read the host log for the Editor lines.

| Run | Result |
|---|---|
| 2026-11-11, by the owner with Claude, dev PC, REDnode 0.62.0 | **Pass**, all 6 steps. 1: the Editor request window named EDGEhack and "For: Try Live test"; the call waited for Allow (5.4 s) and applied 3 ops; Overheat (Rare)'s RAM cost went up on the next scan. 3: no second Allow; the poison applied (85 ms) and the refresh (54 ms); burning and poisoned. 4: 5 ops (227 ms) and the give (102 ms): the new quickhack was in the backpack, cost less RAM on the wheel and burned. 5: reset put back 5 flats (160 ms); after taking Overheat (Rare) out and back, its RAM was the game's and it burned only. 6: Other tool's call waited for the window and got 403 after the Deny (18.3 s) |

### Editor channel (#17)

Built 2026-10-27 in REDnode 0.43.0 (`packages/overlay/editor.js`; docs: overlay-apps.md, "Editor tools"). Checked in the mock game (scratchpad `editor/check.mjs`, 15 checks: editor.json written, token, Origin and Host refused, info, play, play with no entity, stop one and all, errors). Can run in the same session as H3b.

0. Test timer: Start, Mark after each step.
1. Load a save and stand still. Tell Claude. Claude reads `%LOCALAPPDATA%\REDnode\editor.json` and calls `GET /editor/info`: `connected: true`. Mark.
2. Claude plays `ui_jingle_quest_new` (the new-quest jingle): heard once. Mark.
3. Claude plays `q114_sc_03c_laptop_alarm_loop` on V: a laptop alarm beeps over and over. About 10 s later Claude stops it with `sound.stop`: it stops. Mark.
4. Press Esc (pause menu) and Esc again, back into the game; Claude plays `ui_jingle_quest_new` again: heard. Mark.
5. Quit the game. `editor.json` stays (the game ends the host at once); a call to its port is refused.

Claude sends each sound about 15 s after the player's message, so the player can switch back into the game first: the game mutes when it is not in front, unless its background mute is off. The menu click (`ui_menu_onpress`) and the advert music (`amb_bl_g_adverts_music`) of the first steps were too quiet to tell from the game's own ambient sound.

**First run, 2026-10-29: passed** (dev PC, game 2.5, REDnode 0.45.0). Step 1: `connected: true`. Step 2: the menu click was sent twice (once with the game in the background, which mutes it) and not told apart from the ambient sound; the new-quest jingle was heard. Step 3: the advert music was not clearly heard and was stopped by `sound.stop`; the laptop alarm loop was heard and stopped. Step 4: the jingle heard after the pause menu. Step 5: after the quit, `editor.json` stayed and a call to its port was refused. The host log has one `Editor: played the sound event ...` line per call. #17 closed.

### Roles (#20)

Built 2026-10-28 in REDnode 0.44.0. Its steps are on the Mod services page: [Roles test](services.md#roles-test). Can run in the same session as the editor channel and H3b.

**First run, 2026-10-29: passed** with REDnode 0.45.0 (all eight steps).

### EDGEmat's tools (E1)

Built 2026-10-29 in REDnode 0.45.0, with REDagent 0.3.3. Checked outside the game (scratchpad `e1/check.cjs`, 21 checks). Its steps are on the MCP page: [EDGEmat's tools: test](mcp.md#edgemats-tools-test).

**First run, 2026-10-29: passed** (step 6 after asking REDagent first: the Tools Manager showed EDGEmat only once its server had started; 0.45.1 starts it from the Tools Manager). Host log: `EDGEmat tools: edgemat 0.3.1 started in 133 ms, 10 tools`, the Tools Manager's off and on switches, no `server ended` before the quit.

### Shared keys: the store (K1)

Built 2026-10-29 (`tools/keys/keys.mjs`, [Shared keys](keys.md)). No in-game test: no REDnode part uses it until K2. `node tools/keys/check.mjs` runs 30 checks against a scratch folder with made-up keys: a key written and read back, files made by PowerShell's own `ConvertFrom-SecureString` read and ours decrypted by PowerShell, the cache and a replaced key, the environment variable winning, an undecryptable file counting as unset, the "used by" record holding names only, bad ids and keys refused, and the non-blocking forms.

**First run, 2026-10-29: all 30 passed** on the dev PC (a PowerShell start about 1 s; cached reads under 1 ms). The real store in `%APPDATA%\Edgemodders\keys` was not touched.

### Shared keys: the Keys view (K2)

Built 2026-10-29 in REDnode 0.46.0: a **Keys** line in the launcher's Settings drawer opens the Keys view in its place (`rednode:host:keys` in main.js, launcher and Mod Manager only; the library in the host's `resources/keys`). Checked in the mock game (scratchpad `k2/check.mjs`, 23 checks against a scratch key folder with made-up keys: Set, the prefix refusal, an other service by id, Unreadable here, Used by, Remove pressed twice, the key never in the page, the list answer or the host log, other pages refused). Your keys go into the real store, `%APPDATA%\Edgemodders\keys`. No permission switch is involved: the launcher is REDnode's own.

0. Test timer: Start, Mark after each step.
1. Load a save. Press F10, open the gear (Settings), and press **Open** on the **Keys** line. The drawer's title is **Keys**, with four lines: Anthropic, Google Gemini, OpenAI, ElevenLabs. Note what each shows (Not set, or dots and 4 characters for a key already saved). Mark.
2. On a service you have a key for (Google Gemini if you have one): **Set**, paste the key with Ctrl+V, press Enter. The box closes, the line shows dots and the key's last 4 characters, and a note says every EDGE tool now uses it. Mark.
3. On Anthropic: **Set** (or **Replace**), type `hello`, press Enter: refused with "Anthropic keys start with sk-ant-", and nothing is saved. Press **Cancel**. Mark.
4. In **Other service id**, type `test-key` and press Enter: a `test-key` line, Not set. **Set** it to `abc123456789`: it shows `•••• 6789`. Mark.
5. On `test-key`, press **Remove**: it asks "Remove for all tools?". Press it again: Not set. Mark.
6. Press **‹ Settings**: the settings are back. Open **Keys** again, then close the drawer with ✕ and open the gear: it opens on Settings. Mark.
7. Tell Claude. Claude reads the store outside the game with a plain Node process (`keyInfo`: the last 4 characters only, never the key) and checks it matches step 2, that `test-key` is gone, and that the host log has `Keys: ... set` lines with no key in them. Mark.

#### Results, 2026-10-30 (laptop, 0.47.0): passed

Every step passed, with the ElevenLabs key in step 2, in one session with the world flag test. The host log has `Keys: elevenlabs set`, `test-key set`, `test-key removed`, and no key. Run on the laptop, so step 7's reading of the store was done by the player.

| Finding | Changed in 0.47.1 |
|---|---|
| After Enter, about a second passes (the encryption through PowerShell) with the box still there and editable, before the line shows the key (the player's note) | The box goes and the line says "Encrypting the key…" until it is saved; "Removing the key…" for Remove |
| The host log also has `Keys: abc123456789 set` and `removed`: the test key's value typed under **Other service id** became a service, so its file name and the log line carried it. A real key pasted there would be saved under its own text | Other service id refuses what looks like a key (over 24 characters, `sk-`, `sk_` or `AIza` in front, six digits in a row, or mixed case with digits) and clears the box; the host refuses saving under one too |

#### Keys retest on 0.47.1

0. Test timer: Start, Mark after each step.
1. Keys: **Set** a key on any line, paste it, press Enter. The box goes at once and the line says "Encrypting the key…", then shows the dots. Mark.
2. In **Other service id**, type `sk-test-1234567890` and press Enter: refused with "That looks like a key, not a service id", and the box is empty. Then `my-tool`: a `my-tool` line, Not set. Mark.
3. **Remove** the key from step 1 (twice): "Removing the key…", then Not set. If it was a real key you want to keep, Set it again. Mark.

Result, 2026-10-30 (laptop, 0.47.1): **passed**, every step.

### Shared keys for packages (K3)

Built 2026-10-30 in REDnode 0.48.0, with REDagent 0.4.0. REDnode 0.48.1 (asked for by the user the same day) opens Keys as its own drawer beside Settings rather than in its place, 340 pixels wide and as tall as Settings, with the launcher's window 1040 pixels wide (checked in the mock game: scratchpad `kd/shot.mjs`, 8 checks). A package lists `"keys:<service>"` in its `permissions`; `secrets.shared` reads the key once the player allowed it, and `secrets.askShared` opens REDnode's own **Key request** window (`packages/overlay/keyask`), where the player allows the package and pastes a missing key or moves the key the package offers. Checked in the mock game against a scratch key folder with made-up keys (scratchpad `k3/check.mjs`, 20 checks: null before allowed, the window's text, an empty Allow refused, Encrypting, the key to the mod and the store, the window closed, no window once allowed, the offer moved and the own copy deleted, Deny, an unlisted key refused, another page refused, no key in the host log; `k3/redagent-check.mjs`, 8 checks of REDagent's **Set up the key**). The **Keys test** sample uses a made-up service, `rednode-test`, so your real keys are not touched until step 8.

0. Test timer: Start, Mark after each step.
1. Load a save. In the Mod Manager, switch on **Keys test**. Leave its permission (**your rednode-test key**) off: the Key request window grants it. In its window press **secrets.shared**: the log says `shared: null`. Mark.
2. Press **secrets.askShared**. REDnode's **Key request** window opens over the game: "Keys test asks to use your rednode-test key", "For the Keys test", and a box. Press F10, then **Allow** with the box empty: "Paste your rednode-test key first". Type `rnt-typed-key-ab12` and press **Allow**: "Encrypting the key…", then the window closes and the Keys test logs `askShared: a key ending in ab12`. Mark.
3. Press **secrets.shared**: `a key ending in ab12`. In the Mod Manager, the Keys test's permission is now on. Mark.
4. In Settings, **Open** on the Keys line: Keys slides out on the right of Settings, which stays, both the same height. A `rednode-test` line shows `•••• ab12` and "Used by Keys test". **Remove** it (press twice). Then its ✕ closes only Keys; open it again, and the gear closes both. Mark.
5. In the Keys test, press **Keep an own key**, then **Ask, offering it**: the window says "Keys test kept its own rednode-test key (•••• 7k3q)" with **Move and allow**. Press it: the log says `a key ending in 7k3q; own copy deleted`, and Keys shows `rednode-test` with `•••• 7k3q`. Mark.
6. In Keys, remove `rednode-test` again. Press **secrets.askShared**, then **Deny**: `askShared: null`, and nothing is saved. Mark.
7. Press **secrets.shared("openai")**: refused with `does not ask for "keys:openai"`. Mark.
8. REDagent 0.4.0 (its permission **REDnode's tools** already on). If REDagent kept a key from 0.3, ask it a question: the Key request window offers to move it (its last 4) with **Move and allow**; press it, and REDagent answers. If it had none: press **Set up the key**, paste your Anthropic key, **Allow**. Keys then shows Anthropic set, "Used by REDagent". Mark.
9. Tell Claude. Claude reads the host log: one `asks for` and one answer line per ask, `Granted keys:...` lines, and no key in it. Mark.

**First run, 0.49.5 (2026-10-31 19:01, dev PC): passed**, all steps. The host log: `Keys test asks for the rednode-test key (not set)`, then `rednode-test set`, `Granted keys:rednode-test for keys-test`, `... allowed`; Remove logged `rednode-test removed`; the offered own key: `set (moved from Keys test)`, `allowed, its key moved`; Deny: `denied`, nothing set; REDagent offered its 0.3 key: `anthropic set (moved from REDagent)`, `Granted keys:anthropic for redagent`, and it answered. None of `rnt-typed-key-ab12`, `rnt-own-key-7k3q`, `sk-ant-` or `sk-proj-` is in the host, mods or plugin log.

### Resizable windows and the Mod Manager (0.49.0)

Asked for by the user on 2026-10-30. A package's manifest can say `"resizable": true` (with `minWidth` and `minHeight`): the UI kit's `rn-window` then shows a grip in its bottom-right corner, the host resizes the page (`windowAction('size')`), and the plugin's new `window.size` command resizes the window in the game, keeping its top-left corner and answering `moved`, so the size is saved with the position. The Mod Manager is the first: resizable down to 720 by 400, rows a page follow its height, columns resize by their header edges (the column on the right, or Name, gives the room; Name keeps 120 px and the table scrolls sideways), and the details slide shut to the right with the tab beside them. Widths and the shut details are kept in the page's storage. The Mod log gets a close button. Checked in the mock game (scratchpad `mm/check.mjs`, 21 checks, driving the grip and the column edges with DevTools mouse events) and in `windows_test.cpp`. Unverified: how the grip feels in the game, where the plugin sends moves to the page a button was pressed in, also outside its edges.

**First run, 0.49.2 (2026-10-31, dev PC): step 1 failed.** The grip would not resize. Cause: the host sent mouse moves to pages with no button state (`sendInputEvent` without `leftButtonDown`), so Chromium never started the grip's pointer capture, and moves reached the grip only while the cursor stayed on its 18 px square. The mock check had missed it because DevTools' mouse events carried the button. Found with an offscreen Electron repro (scratchpad `grip/main.cjs`: no capture without the modifier, capture to the release with it). Fixed in 0.49.3: the host keeps the held buttons per window and sends them with every move (`heldButtons` in main.js; cleared on a leave, which the plugin sends only with no button held). The mock game now has a `drag` step that sends what the plugin sends (scratchpad `grip/check.mjs`, 4 checks: on 0.49.2 the window grew 12 by 9 px and stopped, the same as in the game; on 0.49.3 it follows the drag to 1100 by 690). The Mod Manager also measured its rows inside its ResizeObserver, which logged a "ResizeObserver loop" page error at each resize; it measures on the next frame now. Steps 1 and 2 are to run again on 0.49.3.

**Second run, 0.49.3 (2026-10-31, dev PC): passed**, all six steps: the grip follows the drag, the size and place stay across a close, the column edges, the shut details, Reset position and size, and the Mod log's ✕.

0. Test timer: Start, Mark after each step.
1. In the launcher, open the **Mod Manager**. Its bottom-right corner shows a grip of three short lines. Drag it right and down: the window grows with the cursor, and the table shows more rows a page. Drag it as small as it goes: it stops at 720 by 400, Name stays readable and the table scrolls sideways. Mark.
2. Drag the window by its title to another spot, then resize it again: its top-left corner stays put. Close it (✕) and open it again from the launcher: the same place and size. Mark.
3. In the table's header, drag the line at the right edge of **Kind** to the right: Kind widens and Status narrows by the same, and the sort does not change. Drag the right edge of **Name** to the left: Name narrows and Kind widens. Mark.
4. Press the **›** tab between the table and the details: the details slide shut to the right and the table takes the room; the tab shows **‹**. Close and open the Mod Manager: the details are still shut and the columns as you left them. Press **‹**: the details slide back. Mark.
5. In the title bar, **Reset position and size** (an icon, or under ⋯): the window goes back to the middle of the screen at its first size. Mark.
6. In the launcher, open the **Mod log**: its title bar has ✕. Press it: the Mod log closes and its switch in the launcher goes off. Mark.

### A respawn keeps the moved place (#27)

Built 2026-10-30 in REDnode 0.49.0 for EDGEbuilder's [#27](https://github.com/Edgemodders/REDnode/issues/27). After an archive swap, a package's spawns that use a swapped file are spawned again; until 0.49.0 they came back where they were first spawned. Now `world.move` keeps the new place in the spawn's options, and the respawn reads the entity's place in the game first (`GetWorldPosition`, `GetWorldOrientation`), so an entity moved by physics or a script comes back where it is too; the kept options are the fallback. The host's respawn of assistants' (MCP) spawns does the same. Checked with a stand-in host (scratchpad `w27/check.mjs`, 7 checks). The World objects test 0.2.3 adds **Move** (the newest spawn, 2 m east, turned a quarter).

Files: `E:\Modding\Cyberpunk 2077\Projects\H2c_swap\v1\zzz_rednode_box.archive` (the box) and `...\v2\zzz_rednode_box.archive` (the box's mesh holding a barrel). H3b's run left v2 in `archive\pc\mod`, so the prop may start as a barrel.

0. Test timer: Start, Mark after each step.
1. Load a save in a quiet open spot outdoors. In the launcher, switch on **World objects test** and its **Allowed** switch for swapping archives, and open the **Mod log**. Mark.
2. Press **Spawn a prop**: a cardboard box (or a barrel) appears 2 m ahead, to V's right. Mark.
3. Press **Move**: it jumps 2 m east and turns a quarter. Mark.
4. In **4. Swap**, paste v1's full path and press **Swap**. Expected: the Mod log says one world entity refreshed (spawned again), and the box stands **where Move put it, turned the same way**, not at its first spot. Mark.
5. Press **Move** again, then swap v2's full path: a barrel, at the new place and heading. Mark.
6. Switch **World objects test** off (its spawns go), then quit the game. Remove `zzz_rednode_box.archive` from `archive\pc\mod`.


**First run, 0.49.3 (2026-10-31, dev PC): passed.** The cardboard box spawned, Move put it 2 m east at 162 degrees, and the swap of v1 respawned it there (`11095411 is now 11095414`); Move again (252 degrees) and v2 respawned it at the new place. Each swap: one world entity refreshed, spawned again.

### The inventory's preview on its own (#28)

Built 2026-10-30 in REDnode 0.49.1 for EDGEmat's [#28](https://github.com/Edgemodders/REDnode/issues/28). After a swap, the inventory's preview of V is refreshed from its own clothing, whatever V's showed; before, with the inventory open and V's clothes in the base slots, nothing was refreshed (docs/world.md, "H2b preview: on its own"). Checked against a stand-in bridge (scratchpad `w28/check.mjs`, 7 checks).

Files: `E:\Gallery\Files\EDGEmat A\EDGEmatA.archive` (V1) and `E:\Gallery\Files\EDGEmat B\EDGEmatA.archive` (V2), the trousers `Items.Pants_01_basic_01`. V must wear them in the base Legs slot: with Equipment-EX installed, its outfit slots must be empty (or Equipment-EX off in EDGEdeck for this run). The Mod log names the slot, so the run shows which was used.

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, open the **Console** and type `addItem("Items.Pants_01_basic_01")`; equip them. Switch on **World objects test** and its **Allowed** switch for swapping archives, and open the **Mod log**. Mark.
2. Open the inventory, so the preview of V shows the trousers. Keep it open. In the World objects test's **4. Swap**, paste V2's full path and press **Swap** (the overlay stays over the inventory). Expected: the preview shows V2's look **at once**, and the Mod log says `refreshed the inventory's preview of V (AttachmentSlots.Legs)`. Mark.
3. Close the inventory. Say whether V shows V2's look, or the old one until the trousers are taken off and put on (open question). Mark.
4. With the inventory closed, swap V1's full path: V shows V1's look. Open the inventory: the preview shows V1 too. Mark.
5. Switch **World objects test** off, then quit the game. Remove `EDGEmatA.archive` from `archive\pc\mod` if it was not installed before.


**First run, 0.49.3 (2026-10-31, dev PC, Equipment-EX off): passed.** With the inventory open, the swap of V2 showed on the preview at once; the Mod log listed the slots refreshed (`AttachmentSlots.Head, Chest, Torso, Legs, Feet`). Step 3, the open question: with the inventory closed, V showed V2 (the player's note). V1 swapped back both ways. "Refreshed 0 worn items" at every swap: V's own base-slot clothes read as hidden in this save, and in first person V's clothes were invisible with Equipment-EX off (visible with it on): the save's outfit state from Equipment-EX or Instant Wardrobe, not a swap (unverified).

### A swap restores the game's own files (#29)

Built 2026-10-31 in REDswap 1.0.1 (REDnode 0.49.2) for EDGEmat's [#29](https://github.com/Edgemodders/REDnode/issues/29). Replacing an archive with one that holds fewer files left the files it no longer held cached with the old archive's version, so a mod could not bring the game's own look back by swapping its file out. REDswap now reads the old archive's file table (`native/redswap/archive_table.hpp`) after closing the game's handle and before the copy, and drops the paths the new archive does not hold from the resource loader too. Unit tests: `native/tests/redswap_table_test.cpp` (8 checks; with `REDSWAP_TEST_ARCHIVE` set, both EDGEmat A archives read the same 9 hashes as `packages/overlay/archive-index.js`).

Files: V1 is `E:\Gallery\Files\EDGEmat A\EDGEmatA.archive` (it replaces both jeans meshes of `Items.Pants_01_basic_01`, `l1_012_pwa_pants__jeans_tight.mesh` and `l1_012_pma_...`). The restore archive is `E:\Modding\Cyberpunk 2077\Projects\R29_restore\restore\EDGEmatA.archive`: the same name, packed 2026-10-31 with REDbridge, holding one unrelated file (a copy of `main_colors.inkstyle` under `base\edgemodders\rednode\restore_test\`) and neither mesh. V wears the trousers in the base Legs slot (Equipment-EX's outfit slots empty).

0. Test timer: Start, Mark after each step.
1. Load a save, V wearing `Items.Pants_01_basic_01` (Console: `addItem("Items.Pants_01_basic_01")`). Switch on **World objects test** and its **Allowed** switch for swapping archives, and open the **Mod log**. Mark.
2. Swap V1's full path: V shows V1's look. Mark.
3. Swap the restore archive's full path. Expected: V shows the game's own jeans **at once**, and the Mod log says `9 left by the old archive` (with how many dropped). Open the inventory: the preview shows the game's jeans too. Mark.
4. Swap V1 again: V1's look comes back. Mark.
5. Switch **World objects test** off, then quit the game. Remove `EDGEmatA.archive` from `archive\pc\mod`.


**First run, 0.49.3 + REDswap 1.0.1 (2026-10-31, dev PC): failed, the game crashed.** Steps 1 and 2 ran as the #28 test's last swaps. The restore swap went through (`1 resources (0 dropped), 9 left by the old archive (4 dropped)`, 63 ms), the host refreshed the inventory preview's 5 items, and 0.5 s later the game crashed on a loader thread (`redDispatcher12`): access violation reading `0x1e0` at `Cyberpunk2077.exe+0x4b2267`, under ArchiveXL's hook (`ArchiveXL.dll+0xe303e`). Static reading of the 2.5 exe: `+0x4b2258` looks up an appearance by name in a mesh's appearance list (array at `+0x1e0`, count at `+0x1ec`, the name at entry `+0x30`), and its caller `+0x4b2228` retries with a default name; the mesh it was given was null. So the jeans mesh, dropped from the loader as a path the restore archive no longer held, came back as nothing when the preview asked for it again, instead of the game's own copy. The dump (registers read with a small minidump reader, scratchpad `c49/md.mjs`): the appearance asked for was `default` (the retry), and the path hash beside it on the stack is `344579107807977719`, the game's own `base\characters\garment\player_equipment\legs\l1_012_pants__jeans_tight\l1_012_pwa_pants__jeans_tight.mesh`, which 2.5 holds in `basegame_4_appearance.archive`. A stale depot index is ruled out: the depot keeps none (2.5's depot vtable at `0x1430b7930`; `RequestResource`, slot 2 at `+0x269fbc`, and `ResourceExists`, slot 3 at `+0x9ca000`, both walk the groups at `+0x10` and ask each archive's reader, `+0x26a19c`; the first group with a match wins, so a path the restore archive lacks falls through to the base archives). The depot object is 0xC8 bytes in 2.5, more than the SDK's 0x58. Why the game's own mesh came back null is open; the asymmetry with the passing swaps is that their dropped mesh was in the new archive, while here it had to come from a base archive. Crash report: `%LOCALAPPDATA%\REDEngine\ReportQueue\Cyberpunk2077-20261031-165443-33212-66044`; fault log in `rednode-faults.log`.

### #29 diagnostics: the restore's crash

Built 2026-10-31 in REDswap 1.0.2 (REDnode 0.49.4) after the restore swap crashed in its first run. Each swap that drops paths a replaced archive left now logs, before the drop, each left path's token in the resource loader (finished or loading, a resource or none, its holders), the mod archive that holds it (none for the jeans) and whether the depot finds it; then a thread of REDswap's own watches the game's next load of each dropped path at 0.1, 0.25, 0.4, 0.7, 1 and 2 s, and the loader's failed list. Research switches in the host's settings (`%APPDATA%\@rednode\overlay\settings.json`, read at start), passed to REDswap as a first entry `?left=keep&probe=on&axl=off`: `"swapProbe": "on"` makes REDswap ask the loader for each dropped left path itself, right after the drop, and log how that load ends; `"swapLeftPaths": "keep"` keeps the left paths (1.0.0's way, the control); `"swapArchiveXL": "off"` skips ArchiveXL's reload.

What each outcome means:

| The probe's load of the jeans mesh | The game | Then |
|---|---|---|
| Finishes with a resource | Crashes anyway | The base load works: the crash comes from dropping a mesh the puppets still hold, or from loading too late for ArchiveXL's garment code |
| Finishes with an error, or no resource | Crashes | The game's own file does not load after the swap: look at how it is read |
| Finishes with a resource | No crash | Loading early hides it: a load of each left path before the refresh may be the fix |

Files: V1 is `E:\Gallery\Files\EDGEmat A\EDGEmatA.archive`, the restore archive `E:\Modding\Cyberpunk 2077\Projects\R29_restore\restore\EDGEmatA.archive`, the trousers `Items.Pants_01_basic_01`. Equipment-EX off, as in the first run.

Session 1, with `"swapProbe": "on"` in the settings:

0. Test timer: Start, Mark after each step.
1. Load a save. In the Console, `addItem("Items.Pants_01_basic_01")`; equip them. Switch on **World objects test** and its **Allowed** switch for swapping archives, and open the **Mod log**. Mark.
2. Swap V1's full path: V and the inventory's preview show V1. Close the inventory. Mark.
3. Swap the restore archive's full path, with the inventory closed. The game may crash about half a second later. If it does not, open the inventory and say what V's trousers look like. Mark.
4. If it did not crash: wait 5 s, switch **World objects test** off, and quit. Either way, remove `EDGEmatA.archive` from `archive\pc\mod`.

Session 2, with `"swapLeftPaths": "keep"` in place of `"swapProbe"`: the same four steps. Expected: no crash, and V keeps V1's look after the restore (the #29 bug, as in 1.0.0).

**Session 1, probe on (2026-10-31 17:55, dev PC, Equipment-EX off): no crash**, V's trousers looked right in the inventory; V's clothes stayed invisible in first person (the save's outfit state with Equipment-EX off, as in the first run). REDswap's log, before the drop: of the 9 left paths, the jeans mesh (`344579107807977719`) had a token marked finished with an error yet holding a resource, with 0 holders; three others (V1's own files, held by no other archive) had live tokens, 1 holder each; five were not loaded. **A mod archive held the jeans: `EDGEquest_Q2.archive`**, deployed through EDGEdeck at 17:35, after the crash run (16:41 to 16:54), so in the crash run the jeans came from the base game and here from EDGEquest's copy. The probe's loads: the jeans finished with a resource within 100 ms; V1's three own files finished with an error and no resource, in the loader's failed list (expected: no archive holds them any more). So this run does not separate "the probe's early load prevents the crash" from "EDGEquest's copy loads differently".

**Session 2, no switches (2026-10-31 18:28, dev PC, Equipment-EX and EDGEquest_Q2 off, the crash run's conditions): no crash.** The restore worked: V showed the game's own trousers (the player's note). REDswap's log: the same 9 left paths, 4 dropped (the jeans and V1's three own files). The game's next load of the jeans came between 0.4 and 0.7 s after the swap (no token at 0.1 s, finished with a resource at 0.7 s), when the host's preview refresh asks for it (about 370 ms after a swap); V1's three own files were not asked for again. The crash run crashed 0.46 s after its swap, inside that window, on a null mesh. Reading (unverified): a race, where ArchiveXL's garment code reaches the preview's trousers before the game's own jeans have loaded; most swaps load in time. The probe, which asks for each dropped left path at once, had the jeans loaded within 0.1 s, before the refresh.

### #29 restore: stress run (REDswap 1.0.3)

Built 2026-10-31 in REDswap 1.0.3 (REDnode 0.49.5) from the diagnostics: when a swap drops a left path the game had loaded, REDswap asks for it again at once from wherever the game finds it now (the depot's `ResourceExists` first; a path no archive holds is not asked for), and holds those loads until the next swap, so the game's own copy is loaded before the host refreshes what V wears (about 0.4 s after a swap, when the one crash came). The answer gains `leftReloaded`; the log line ends `(N dropped, N loaded again)`. The diagnostics stay behind `"swapWatch": "on"`; `"swapLeftPaths": "keep"` and `"swapArchiveXL": "off"` as before; `"swapProbe"` is gone. Since the crash was one in three runs, this test repeats the restore.

Files: V1 is `E:\Gallery\Files\EDGEmat A\EDGEmatA.archive`, the restore archive `E:\Modding\Cyberpunk 2077\Projects\R29_restore\restore\EDGEmatA.archive`, the trousers `Items.Pants_01_basic_01`. Equipment-EX and EDGEquest_Q2 off, no swap switches in the settings.

0. Test timer: Start, Mark after each step.
1. Load a save. In the Console, `addItem("Items.Pants_01_basic_01")`; equip them. Switch on **World objects test** and its **Allowed** switch for swapping archives, and open the **Mod log**. Mark.
2. Inventory closed: swap V1, then the restore archive. After the restore, V shows the game's own trousers. Mark.
3. The same again, inventory closed. Mark.
4. Inventory open: swap V1 (the preview shows V1), then the restore archive (the preview shows the game's trousers). Close the inventory. Mark.
5. The same again, inventory open. Mark.
6. Take the trousers off and put them back on, then at once swap V1 and the restore archive. Mark.
7. Inventory closed: swap V1, then the restore archive, one last time. Mark.
8. Switch **World objects test** off and quit. Remove `EDGEmatA.archive` from `archive\pc\mod`.

Expected: no crash in six restores, and V in the game's own trousers after each. In the host log (`rednode-overlay.log`, read by Claude after the run) each restore says `9 left by the old archive, 4 dropped, 1 loaded again` (the jeans; V1's own files are not asked for).

**First run, 0.49.5 + REDswap 1.0.3 (2026-10-31 18:41, dev PC, Equipment-EX and EDGEquest_Q2 off): passed.** All seven steps: six restores (two inventory closed, two open, one right after taking the trousers off and on, one more closed) and their V1 swaps, 63 to 69 ms each, no crash and no fault in `rednode-faults.log`. Every restore: `9 left by the old archive (4 dropped, 1 loaded again)`; every V1 swap: `1 left by the old archive (0 dropped, 0 loaded again)` (the restore archive's own file). V's clothes stayed invisible in first person (Equipment-EX off), so the player checked each restore in the inventory: the game's own trousers each time.

### Frames from another address (#31)

Built 2026-10-31 in REDnode 0.50.0 for EDGEmobile's [#31](https://github.com/Edgemodders/REDnode/issues/31). A frame from another address, or a sandboxed one, runs in a process of its own, and `sendInputEvent` reaches only the window's main frame. The host's new `packages/overlay/frames.js` does nothing for a window without such a frame (`webFrameMain.processId` differs from the page's). For a window with one, it attaches the window's DevTools debugger, auto-attaches every frame target (`Target.setAutoAttach`, flatten), and runs that window's input through one queue, merging moves. A press finds the frame under the point (`DOM.getNodeForLocation`, `describeNode`, the frame's content box from `getBoxModel` and its viewport from `Page.getLayoutMetrics`), nested up to 4 levels, and gets `Input.dispatchMouseEvent` on that frame's session. Moves while a button is held name that button, or Chromium starts no drag. Keys and chars go to the frame clicked last (`Input.dispatchKeyEvent`). Checked in the mock game: 11 checks, the input sent through the mock's new control file.

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, open **Frame test**. Mark.
2. In **Frame A**, press **Click me**: it counts 1, and the window's log says `Frame A: click 1 (trusted)`. Move the cursor onto the grey **hover** box and off it: it turns red and back, and the log says `hover in`, `hover out`. Mark.
3. Click Frame A's field, type `hi` and press Enter: the log says `text: hi` and `Enter in the field`. Mark.
4. Drag Frame A's slider to the right end, letting go past the frame's edge: the log says `slider dragged to 100`. Turn the wheel over the **wheel** box: `wheel up` or `wheel down`. Mark.
5. In **Frame B** (drawn at 0.8), press **Click me**, then **Inner click** in the frame inside it: the log says `Frame B (scaled 0.8): click 1 (trusted)` and `Inner: click 1 (trusted)`. Mark.
6. If EDGEmobile's **EDGEphone** is installed: open it and tap a few things on its screen: they answer. Mark.
7. Close the Frame test and quit. Claude reads the host log: one `Frames: this window has a frame in another process` line per window with such a frame, and no `Frames: input failed`.

**First run, 0.50.1 (2026-11-01 16:56, dev PC, 4K, with the solo mask and Ask tests): passed on screen, one fault in the log.** Steps 1 to 7 all as described, and EDGEmobile's EDGEphone answered taps (step 6). The host log had the `Frames: this window has a frame in another process` lines (three windows), but also about 50 `Frames: input failed: No node found at given location` in the four seconds after the Frame test opened and one during step 2: when `DOM.getNodeForLocation` finds no node under the point (most likely the page still loading), the whole event was dropped, the page's own share included. Reproduced in the mock game with moves off the page (3 failures). **REDnode 0.50.2** gives such an event to whoever holds the point so far (the page at the top level) and logs nothing; the mock check, with that step added, passes all 12.

### A page that covers the whole game view (#32)

Built 2026-10-31 in REDnode 0.50.0 for EDGEbuilder's [#32](https://github.com/Edgemodders/REDnode/issues/32). The plugin sends `{"event":"screen"}` with the game view in reference pixels (always 1080 high) and the back buffer's size when the host connects and whenever the size changes, and logs `Overlay: the game view is W x H`. A manifest with `"fill": "screen"` gets a page of that size at the top-left: not draggable, not resizable, no saved place, resized when the event changes (`fillSize`, `onScreen` in main.js). Pages stay at most 4096 wide, enough for 32:9. Checked in the mock game: 5 checks (21:9, 32:9, then 16:9).

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, open **Fill test**: four accent lines on the screen's edges, the page's size in the middle (`1920 x 1080` at 16:9), and a panel at the right edge. Mark.
2. In the game's settings (Video), switch to **Windowed** with a resolution of another shape, such as 1280 x 1024 (5:4) or 1680 x 1050 (16:10), and apply. Open the overlay (F10): the lines still touch the edges, the size reads `1350 x 1080` for 5:4 or `1728 x 1080` for 16:10, and the panel keeps to the right edge. Mark.
3. Switch back to your usual mode and resolution: the size returns to `1920 x 1080`. Mark.
4. Close the Fill test and quit. Claude reads the logs: `The game view is ...` lines in the plugin's and the host's log, one per change.

**First run, 0.50.1 (2026-11-01 16:59, dev PC): partly run.** The lines touched the edges, the size and the panel showed, and the page followed each change: the plugin logged the view at 3840 x 2160, then 1920 x 1080 (windowed), then 3840 x 2160 again. Both sizes are 16:9, so the reference size stayed `1920 x 1080` and the page never changed shape: step 2's other shape (5:4 or 16:10) is still to run in the game. The mock game covers 21:9 and 32:9.

**Retest, 0.50.1 (2026-11-01 17:36, dev PC): passed.** The 4K monitor offered only 16:9 sizes, so the player moved the game to a second monitor of another shape and switched to windowed there. The plugin logged 3840 x 2160, 1280 x 720 and 1920 x 1080 (all 1920 x 1080 reference pixels), then **2560 x 720 (3840 x 1080 reference pixels)**, 32:9, the widest shape REDnode allows, then 3840 x 2160 again; the host logged only the two changes of reference size, as it should, and the page covered the view at each. Issue #32 closed.

### Solo mask and Ask answers (0.50.1)

Built 2026-11-01 in REDnode 0.50.1 and REDagent 0.4.1, for two bugs the user and EDGEweb found. **The mask:** in solo mode, dragging the Layers test's window by its title bar dragged the full-screen tint with it, since the tint and the window were one 1920 x 1080 page that the drag moved whole. The UI kit now moves a draggable `rn-window` inside a page that fills the screen (`"fill": "screen"`), its place kept in the page's localStorage (`rn-place:*`) with **Reset position** in the title bar; Layers test 0.2.0 fills the screen. **The answers:** REDagent streamed and returned the text of every turn, so the note the model wrote before a tool call ran into the answer ("Need player ref.V has **539,168 eddies**"), and its briefing allowed Markdown, which the Ask mod shows raw. It now holds a turn's text until it is 160 characters long or the turn ends without a tool call, drops a held note at its tool call, returns only the last turn's text, and asks for plain text. Checked in the mock game for the drag (10 checks); the answers only in the game.

0. Test timer: Start, Mark after each step.
1. In the Mod Manager, select **Layers test** and switch on its **solo mode** permission. Then switch the Layers test on: a faint tint covers the whole screen. Mark.
2. Press **Solo on**. Drag the Layers test's window by its title bar to another place: the window moves, the tint stays over the whole screen. Mark.
3. Press **Solo off**, close the Layers test, and open it again: the window opens where you left it. Its title bar's **Reset position** puts it back at the top middle. Mark.
4. Close the Layers test. In the Mod Manager, select **Ask mod**, switch on its **questions to the AI assistant** permission, and switch the Ask mod on. Ask: `How many eddies do I have?` The answer is one clean sentence with no note before it and no `**` marks. Mark.
5. Ask something that needs no lookup, such as `What is REDnode?`: the answer streams in as before. Mark.
6. Quit. Claude reads the logs.

**First run, 0.50.1 + REDagent 0.4.1 (2026-11-01 17:01, dev PC): passed.** Solo mode on and off (host log `Solo mode: layers-test`, then `ended by the package`), the window moved without its tint, opened again where it was left, and **Reset position** put it back (`Reset the position of layers-test`). Ask mod: `How many eddies do I have?` came back as one clean sentence ($0.079) and `What is REDnode?` streamed in ($0.009). One ask before it, at 17:04:07, was refused with "No assistant is running": REDagent was not on yet; the next ask started it.

### Frame input and a view of another shape (0.50.2)

Built 2026-11-01 in REDnode 0.50.2, after the first runs above: a frame window's events with no node under them now reach the page instead of being dropped. Steps 2 and 3 (#32's other shape) passed in the Fill test's retest on 0.50.1 above, so only steps 1 and 4 are left.

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, open **Frame test** at once, moving the cursor over it while it loads. Press Frame A's **Click me**: it counts 1. Mark.
2. Close the Frame test. Open **Fill test**. In the game's settings (Video), switch to **Windowed** at **1680 x 1050** (or 1280 x 1024) and apply. Press F10: the lines touch all four edges, the size reads `1728 x 1080` (or `1350 x 1080`), and the panel keeps to the right edge. Mark.
3. Switch back to your usual mode and resolution: `1920 x 1080` again. Mark.
4. Close the Fill test and quit. Claude reads the logs: no `Frames: input failed`, and a `The game view is ...` line with the other shape.

**First run, 0.50.2 (2026-11-01 17:43, dev PC): passed.** Steps 1 and 4: the host started as `0.50.2 (packaged)`, the Frame test opened with the cursor moving over it and counted the click, the host logged `Frames: this window has a frame in another process` and no `Frames: input failed`.

### Keys and modifiers (#33, #34)

Built 2026-11-01 in REDnode 0.52.0 for EDGEbuilder's [#33](https://github.com/Edgemodders/REDnode/issues/33) and [#34](https://github.com/Edgemodders/REDnode/issues/34). **Modifiers:** the plugin reads Ctrl, Shift and Alt from Windows (`GetAsyncKeyState`) at each mouse and key event and sends them as `"mods"`; the host adds them to `sendInputEvent`'s modifiers, and to DevTools' for frames in another process. Kept from key events alone (the request's shape), a key let go while the game is not in front (Alt+Tab) would stay held; an older plugin's keys still stand in, Alt now among them. **Edit keys:** Ctrl+Z, Y, A, C, V and X go to the page as keys, and Chromium runs the editing command unless the page takes the key. The host ran them itself since 0.5.0 (October 12) and sent nothing to the page; the mock game showed that Chromium runs them once the keys carry their modifiers, so running both copied and pasted twice. For a frame in another process the host still runs them. **Esc:** the page's `navigator.keyboard.lock(["Escape"])` (the web's Keyboard Lock API, put in by `preload.js`) sends `keys.lock` to the plugin; while the focused window has it, Esc goes to the page instead of leaving interactive mode. A pointer lock still ends first; F10 always leaves; a page load gives it back. Checked in the mock game: 18 checks with the new **Input test** sample (modifiers on clicks and the wheel, an older plugin's keys, a field's edit keys running once, a board taking its own, the lock's commands and the page load), and #31's 12 checks (the Frame test 0.1.1 now reports the inner frame's place after its load: the race showed with this build's preload).

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, switch on **Input test** (no permission switch). Click the left box once each with **Ctrl**, **Shift** and **Alt** held, and once with nothing: its log says `click: mods ctrl`, `click: mods shift`, `click: mods alt`, `click: mods none`. Mark.
2. Click the **Board**, then press Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, Ctrl+C and Ctrl+A: one `board: its own ...` line each, and no `copy event` line. Mark.
3. Click the text field, type `hello`, then Ctrl+A, Ctrl+C, End, Ctrl+V: the field reads `hellohello` (pasted once). Ctrl+Z: `hello` again. Copy a word from any Windows app before the test to paste it here too, if you like. Mark.
4. Alt+Tab to the desktop and back to the game, open the overlay (F10) if it closed, and click the left box with nothing held: `click: mods none` (Alt is not stuck). Mark.
5. Press Esc: the overlay leaves interactive mode, as before. Press F10 to come back. Press **Take Esc**, then Esc: the overlay stays, and the log says `Escape: keydown`. Press F10: interactive mode ends, as always. Mark.
6. Press F10 until the overlay is interactive again, click the Input test's title bar, press **Give Esc back**, then Esc: the overlay leaves interactive mode. Mark.
7. F10 back. Press **Take Esc**, then click the launcher tab, so the Input test no longer has focus, and press Esc: the overlay leaves interactive mode (only the focused page gets Esc). Mark.
8. If EDGEbuilder 0.5.3 or later is installed (0.5.1 for the modifiers; Esc needs 0.5.3, the first to ask for it): in its editor, Ctrl+click adds to the selection, Shift+drag box-selects, Alt+click picks one object out of a group, and Esc during a duplicate's move cancels it. Otherwise just Mark. Mark.
9. Switch the Input test off and quit. Claude reads the logs: the plugin's `Overlay: window N takes Esc` and `gives back Esc`, the host's `input-test: takes Esc (Keyboard Lock)`, and `edgebuilder: takes Esc` for step 8.

**First run, 0.52.0 (2026-11-02 04:38, dev PC): passed except two steps.** Steps 1, 2 and 4 to 7 as expected; the plugin and the host logged each take and give back of Esc (window 12). Step 3: End left the whole field selected. Cause: with nothing held, the plugin's `Mods()` sent no `"mods"` field at all, which the host takes for an older plugin, so it used the keys it had heard, where a Shift let go while no window had focus stayed held: End came as Shift+End. The mock check missed it because it always sent `"mods":[]`; with 0.52.0's shape it reproduces (the field stays selected `[0,5]` and the paste replaces it). REDnode 0.52.1 always sends `"mods"`, empty too; a new mock case (a lost Shift keyUp, then End with `"mods":[]`) passes, 19 checks in all. Step 8: Ctrl+click, Shift+drag and Alt+click passed; Esc during a duplicate's move left interactive mode, since the game had EDGEbuilder 0.5.2 (deployed by EDGEdeck), which never asks for Esc (no `edgebuilder: takes Esc` in the host log); 0.5.3 does. Retest: steps 3 and 8 with 0.52.1 and EDGEbuilder 0.5.3.

**Retest, 0.52.1 with EDGEbuilder 0.5.3 (2026-11-02 05:09, dev PC): passed.** (1) Ctrl+A, Ctrl+C, End: the caret at the end, nothing selected; the paste and Ctrl+Z as expected. (2) Shift held over a click on the game outside every window, then let go, then Ctrl+A and End in the field: nothing stayed selected. The click on empty screen gave input back to the game, as it always has (`OnMouseButton` in windows.cpp), so the player pressed F10 to go on: that click is what lost Shift's keyUp in 0.52.0. (3) EDGEbuilder: Esc during a duplicate's move took the copies back and the overlay stayed; Esc with nothing in progress left interactive mode. The host logged `edgebuilder: takes Esc (Keyboard Lock)` and `gives Esc back` three times, the plugin `window 4 takes Esc` and `gives back Esc`. #33 and #34 closed.

### A picture in a mod window (#37)

Built 2026-11-03 in REDnode 0.55.0 for EDGEmat's [#37](https://github.com/Edgemodders/REDnode/issues/37) (Wardrobe Designer's Reshape shows a garment's pictures before and after an image service changes them). `ui.image(src, { width, alt, onClick })` in the `rednode` package sends bytes as a `data:` URL. The host checks a file as `audio.play` does (a relative path in the package's folder, a full path in the package's folder or `pkg.dataDir`; `.png`, `.jpg`, `.webp`, `.gif`), and gives it an address `rednode://image/<token>?v=<time>-<size>-<version>`: the token stands for that one file, so the page reaches no other, and the address changes when the file does, so a picture written over the same path shows. The builder page draws it at its width, scaled down to fit, and shows why one cannot be shown; the Mod log says it too. Checked in the mock game: 15 checks with the new **Image mod** sample (both pictures load, width 200 side by side, Draw into the data folder and again over the same file with a new address, a missing file and one outside in the window and the Mod log, Back, an unknown address refused, the larger window on click).

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, switch on **Image mod** (no permission switch). Its window shows two hats side by side, each 200 px wide: the left one from the package, the right one from bytes. Mark.
2. Press **Draw**: the right picture changes to a new colour, with white marks above the hat, and the line under the pictures names the file in the data folder. Press **Draw** three more times: each time a new colour and a wider row of marks, from the same file. Mark.
3. Click the right picture: a **Larger** window opens with the same picture, 560 px wide. Close it. Mark.
4. Press **From bytes**: the right picture changes again. Mark.
5. Press **Missing file**: the left picture gives way to `Missing: not-here.png was not found in the package's folder`. Press **Outside**: `Outside: C:\Windows\win.ini is outside the package's folder and its data folder (pkg.dataDir)`. Press **Back**: the hat again. Open the **Mod log**: two `ui.image:` lines. Mark.
6. Switch the Image mod off and quit. Claude reads the logs.

**Passed in game on 2026-11-02** (REDnode 0.55.0, dev PC, one session with UT3a's test). Every step as expected; the Mod log has `ui.image: not-here.png was not found in the package's folder` and `ui.image: C:\Windows\win.ini is outside the package's folder and its data folder (pkg.dataDir)`. #37 closed.

### The world flag and game text (#25, #26)

Built 2026-10-30 in REDnode 0.47.0 for EDGEmobile's requests. **#25:** `game.state().world`, true only while V is in the world. The plugin turns it on with a player past the main menu after `PlayerPuppet.OnGameAttached`, and off at the main player's `OnDetach` (a new wrap in `REDnode.reds`), so a load from the pause menu turns it off at its start. While it is off, `rtti.call` refuses global and static functions that take a `GameInstance`, except `GetPlayer` and `GetSettingsSystem`. **#26:** `script_ref` arguments in `api`, and `loc.text` (the bridge's `loc.text`, through the game's `GetLocalizedText`). The scripts compiled with redscript-cli against 2.5's `final.redscripts`, with and without Codeware 1.21.0 (0 errors in REDnode's files). Checked in the mock game (scratchpad `w25`): before the plugin's first `ui-state` a mod sees `mainMenu: true, world: false`, `onState` gets each change of `world`, and `loc.text` answers one key and an array. The guard and `script_ref` are in the plugin, so only this test checks them. Everything is typed in the **Console** (launcher, **Console**), which has the whole `rednode` package; no permission switch is involved: the Console is REDnode's own.

0. Test timer: Start, Mark after each step.
1. Start the game and wait for the main menu. F10, open the **Console**, type `(await game.state()).world` and press Enter: `false`. Mark.
2. Type `await api.GameInstance.GetWeatherSystem(game.instance)`: refused with "V is not in the world yet: GetWeatherSystem reaches the game's world, ...", and the game goes on. Mark.
3. Type `await loc.text(["LocKey#10947", 10963, "LocKey#1"])`: `["Watson", "Little China", null]` (the last could be another text if the game knows key 1). Then `await api.GetLocalizedText("LocKey#10963")`: `"Little China"`. Mark.
4. Load a save. Type `(await game.state()).world`: `true`. Then `await (await api.GameInstance.GetWeatherSystem(game.instance)).GetRainIntensityType()`: a name such as `"NoRain"`. Mark.
5. Type `await loc.text(await (await tweakdb.record("Districts.Watson", "District")).LocalizedName())`: `"Watson"`. Mark.
6. Open the inventory, look at V's preview, close it. Type `(await game.state()).world`: still `true`. Mark.
7. Open the pause menu and load another save (or the same one). After it loads, `(await game.state()).world` is `true` again. Mark.
8. Exit to the main menu. `(await game.state()).world` is `false`. Mark.
9. Tell Claude. Claude reads the plugin log: in order, `world off` while the game started, `world on` after the first load, `V left the world (OnDetach)` at the start of step 7's load, `world on` after it, `V left the world` or `world off` at step 8, no "stayed in the world for 10 s" line, and no `crashed inside the game`. Mark.

#### Results, 2026-10-30 (laptop, 0.47.0): passed, with findings

Run on the laptop's game 2.5 (2560 x 1440, about 37 fps), REDnode 0.41.0 with the 0.47.0 update zip over it, Admin Tools 0.1.0, in one session with the K2 test and the 0.45.1 check; the Test timer's 15 marks match the session's steps.

| Step | Result |
|---|---|
| 1 to 3 | **Pass.** `world` false at the main menu; GetWeatherSystem refused and the game went on; `loc.text` and `api.GetLocalizedText` gave the district names. The Console showed the refusal as `Uncaught:` with no message (the player's note: "truncated") |
| 4 to 7 | **Pass.** `world` true in the save; the rain read; Watson from its record; still true after the inventory |
| 14, 15 | **Pass.** True after a load from the pause menu, false at the main menu |
| Log | `world off` from the first poll (09:55:53, no player, IsPreGame true) until the first load; `world on` within 0.2 s of each `OnGameAttached`; no "stayed 10 s" line; no `crashed inside the game` |

Findings:

| Finding | Cause | Fixed in |
|---|---|---|
| No `V left the world (OnDetach)` line at any load or at the main menu: at the pause menu's load `world` went off only with the player (`main menu on (player no, IsPreGame false)`, 10:06:40). So between the start of a load and the player going, `world` was still true | The wrap sent its event only when `GetPlayer` still gave the puppet; the likeliest reading is that the game lets go of its player first (unverified) | 0.47.1: it also sends it when the game has no player (value 2), and REDnode's own scriptable system sends `REDnode.SessionEnd` from its `OnDetach`; either turns `world` off and is logged with its reason |
| The Console showed `Uncaught:` for the refusal | Node's evaluator writes `Uncaught:` on a line of its own when the error's line is longer than 80 characters; the Console kept only that line | 0.47.1 (the Console's `cleanError`); reproduced and checked in the mock game |

#### World flag retest on 0.47.1

0. Test timer: Start, Mark after each step.
1. At the main menu, in the Console: `await api.GameInstance.GetWeatherSystem(game.instance)`. The whole message shows in red: "Error: V is not in the world yet: GetWeatherSystem reaches the game's world, ...". Mark.
2. Load a save. Open the pause menu and load a save again. Mark.
3. Exit to the main menu. Mark.
4. Tell Claude. Claude reads the plugin log: `V left the world (...)` at the start of step 2's load and at step 3, each before `world off` or with "world was already off", then `world on` after the load. Mark.

Result, 2026-10-30 (laptop, 0.47.1, run with the Keys retest): **passed.** The Console showed the whole message. In the plugin log:

| Moment | What came |
|---|---|
| Load from the main menu (11:02:59) | `OnDetach` (value 2, no player left) and `the session ended`, world already off; `world on` 0.6 s after `OnGameAttached` |
| Load from the pause menu (11:04:04.880) | `V left the world (OnDetach, no player left)` turned world off; `main menu on (player no)` came 0.3 s later (11:04:05.180), when the game thread ran again; `the session ended` 29 ms after OnDetach; `world on` with the next `OnGameAttached` |
| Exit to the main menu (11:05:06.008) | The same: OnDetach first, the poll 0.28 s later |
| Quit (11:05:27) | Both, world already off |

So the game lets go of its player before `PlayerPuppet.OnDetach` runs (value 2 every time, never 1), and it runs on one of the game's worker threads, not the game thread. While the load holds the game thread, no call runs; but a call queued then would have run in the first frame after it, before the poll saw no player: 0.47.0 would have let it reach the game, 0.47.1 refused it. 0.47.2 keeps the event's side to atomics (the plugin read the player on that worker thread in 0.47.1) and lets the poll, on the game thread, do the rest; a short check of it (a load from the pause menu, the same log lines) rides with the next in-game test. **Passed on 2026-10-31 (0.49.5, dev PC):** a load from the pause menu logged `V left the world (OnDetach, no player left)` on a worker thread, `PlayerPuppet.OnDetach = 2`, `REDnode.SessionEnd`, world off, then `OnGameAttached` and world on 3 s later; no crash.

### Title-bar buttons and views (#38)

Built 2026-11-03 in REDnode 0.57.0 for EDGEmat's [#38](https://github.com/Edgemodders/REDnode/issues/38) (Wardrobe Designer's keys view). `ui.window({ titleButtons })` puts the mod's own buttons in the title bar, drawn by the UI kit's `rn-window` `titleButtons` property, the first next to close; `win.set({ title, titleButtons, children })` changes the open window in place through the host's update for the window node. Checked in the mock game with the new **Views mod** sample: 19 checks (scratchpad `views/check.mjs`; the three buttons in order with icons and a text one, the window's own actions in ⋯, a press reaching the mod, the title, buttons and content swapped with no reload of the page and the same overlay window, nodes keeping their state across views, a lit switch, a reloaded page showing the current view), dev and packaged host.

0. Test timer: **Start**, and **Mark** after each step.
1. Load a save. In the launcher, switch on **Views mod** (no permission switch). Its window's title bar, right to left: close, a gear, a pin, **HELP** as text, then ⋯. Hover each: tooltips **Settings**, **Pin**, **Help**. Mark.
2. Press **Press** twice: "2 presses.". Press the gear: the title becomes **Views: settings**, a back arrow takes the gear's place, and the window stays where it was, same size, with no flicker. Mark.
3. Type a greeting in the field, click outside it, press **Done**: the title shows **Views: <your greeting>** and the main view still says "2 presses.". Mark.
4. Press the pin: it lights, and its tooltip says **Unpin**. Press it again: it goes out. Press **HELP**, open the **Mod log**: a `Help:` line from views-mod. Open ⋯: Roll up and the window's other actions are there. Mark.
5. Drag the window somewhere else and press the gear: the settings view opens where you left it. Close the window with ✕, then press **Show** for it in the launcher: it comes back in the settings view. Mark.
6. Switch the Views mod off. Mark.

**Passed on 2026-11-05** (dev PC, REDnode 0.58.0): every step as written, and the Mod log has the mod's `Settings view`, `Main view`, `Pinned`, `Unpinned` and `Help:` lines in order.

### EDGEmat on REDnode's REDbridge (#40)

Built 2026-11-03 in REDnode 0.57.0 for EDGEmat's [#40](https://github.com/Edgemodders/REDnode/issues/40): the host shares its REDbridge with EDGEmat's in-game server over `POST http://127.0.0.1:<port>/bridge` with a token per start (`packages/overlay/bridge-share.js`; docs/mcp.md, "EDGEmat's tools on REDnode's REDbridge (#40)"). This test build carries EDGEmat's server from its main branch (`EDGEMAT_MCP_DIR`), since 0.3.1 on npm ignores the shared REDbridge. Checked outside the game: 21 checks on `bridge-share.js` alone and 12 end to end with a real REDbridge (scratchpad `w40/share-check.cjs`, `w40/e2e-check.cjs`): `mat_find` answered in 4.4 s through the shared REDbridge, with one new REDbridge.exe, not two.

REDagent needs its Anthropic key, as before.

0. Test timer: **Start**, and **Mark** after each step.
1. Load a save. In the launcher, switch on **REDagent** and its **Allowed** switch for REDnode's tools (`mcp`). Mark.
2. Ask REDagent: "Find the materials of Items.Pants_01_basic_01." It runs `mat_find` without asking you and names the trousers' meshes and materials. Mark.
3. Ask: "Describe the layers of its first material setup." It runs `mat_describe` without asking. Mark.
4. Quit the game. Claude reads the host log: `Shared REDbridge on http://127.0.0.1:<port>/bridge`, `Shared REDbridge: first call from EDGEmat (...)`, EDGEmat's `using REDnode's REDbridge`, one `REDbridge ... starting` line (the host's), and none of EDGEmat's own `starting ... REDbridge.exe` lines.

**Passed on 2026-11-05** (dev PC, REDnode 0.58.0, EDGEmat's server from its main, which still calls itself 0.3.1): every step as written. The host log has `Shared REDbridge on http://127.0.0.1:52188/bridge`, EDGEmat's `using REDnode's REDbridge`, `Shared REDbridge: first call from EDGEmat (archive.archives)`, and one REDbridge start, the host's. Both `mat_find` and `mat_describe` ran without asking.

The 0.58.0 release ships EDGEmat 0.3.1 from npm, which ignores the shared REDbridge and starts its own. That combination was checked outside the game on 2026-11-05 with REDnode's variables set (scratchpad `e1/check-pin.cjs`, E1's 21 checks: tools listed, reads answered, ask flags). Raise the pin in `packages/overlay/package.json` once EDGEmat publishes a newer version.

## Tooltips on ui controls (#55, 0.70.0)

`tip` on the ui builder's controls, shown on a disabled button too. Steps and what each should show: [docs/overlay.md, "Tooltips on ui controls: test"](overlay.md#tooltips-on-ui-controls-test-0700).

| Run | Result |
|---|---|
| Dev host, stand-in plugin, 2026-11-22, 0.70.0, by Claude | **Pass**: 16 checks (scratchpad `tip/run.sh`, DevTools reading the page back): see docs/overlay.md. The first run found a tooltip kept on screen after the cursor moved onto a part of the window with no title, fixed in the kit. The dropdown's 30 checks (`sel/run.sh`) pass again with the change; the 16 pass on the packaged host too (`MOCK_HOST_EXE`, `MOCK_HOST_DIR=--mcp=off`) |
| Game 2.5, dev PC, 2026-11-23, REDnode 0.70.0 | **Pass**, all six steps with Hello mod 0.2.0: each tip after half a second, the disabled button's new tip shown with no move, the tip changed in place when the button came back, gone over empty space |

## The dropdown (0.68.0)

`rn-select` in the UI kit and `ui.select` in Node mods' windows. Steps and what each should show: [docs/overlay.md, "Dropdown: test"](overlay.md#dropdown-test).

| Run | Result |
|---|---|
| Dev host, stand-in plugin, 2026-11-18, 0.68.0, by Claude | **Pass**: 30 checks (scratchpad `sel/run.sh`, DevTools reading the pages back): open and pick by mouse, a disabled option, a click elsewhere, keys (Down, End, Up, Enter), letters, Esc closing only the list with the Keyboard Lock asked and given back, a list above the box near the bottom, options set from code, and `ui.select` in a builder window with `onChange` in the mod and `set({ options, value })`. The first run found two bugs, fixed: rows were 38 px, not the 30 px the list's height assumed (a 3-option list scrolled and a click on its last row closed it), and Chromium's move with the mouse at rest made the row under it active while moving with the keys |
| Game 2.5, dev PC, 2026-11-18, 0.68.0 | **Pass**: all nine steps |

## Mod log: resizable (0.68.1)

The Mod log window resizes by its grip, kept across starts. Steps: [docs/overlay.md, "Mod log: resizable (0.68.1)"](overlay.md#mod-log-resizable-0681).

| Run | Result |
|---|---|
| Dev host, stand-in plugin, 2026-11-18, 0.68.1, by Claude | **Pass**: 9 checks (scratchpad `mlog/run.sh`): opens at 640 x 380 with the grip, a drag with the button held makes it 900 x 560 and asks the plugin for that size, the line list grows and the buttons stay at the bottom, a too-small request stops at 480 x 280 with the buttons still in the window. The first run found the mod chips wrapping into enough rows to push the buttons out of a small window: the chip row now holds at most two rows and scrolls, and the minimum went from 420 x 240 to 480 x 280 |
| Game 2.5, dev PC, 2026-11-18, 0.68.1 | **Partly run**: steps 1, 2 and 4 passed; step 3 (kept across a restart) waits for the next start |
| Game 2.5, laptop, 2026-11-19, 0.68.2 (update zip over 0.67.3) | **Pass**: step 3, the size kept across a restart |

## Versions in title bars (0.68.2)

Each app's version, dimmed beside its title, and the launcher's switch. Steps: [docs/overlay.md, "Versions in title bars (0.68.2)"](overlay.md#versions-in-title-bars-0682).

| Run | Result |
|---|---|
| Dev host, stand-in plugin, 2026-11-18, 0.68.2, by Claude | **Pass**: 12 checks (scratchpad `tver/run.sh`): `v0.68.2` right after the Mod log's and the launcher's titles, the switch on by default and shown on in the launcher, off hides them at once and is kept in settings.json, on brings them back, a drawer shows none. The dropdown's and the Mod log's checks pass again on this build |
| Game 2.5, laptop, 2026-11-19, 0.68.2 (update zip over 0.67.3) | **Pass**: all five steps (REDnode's windows `v0.68.2`, UI kit `v0.1.1`, VATS spike `v0.7.1`, the switch off and kept off across a restart, on again) |

## V as an actor (#47)

The V actor spike (`apps/actor-spike` 0.2.0) and `game.player.body()`, for EDGEdir's #47 and REDcode's Animation Tools: the real V in a workspot through a device at V's feet, third person, a dressed photo mode copy of V as the fallback, and written workspots (on V's skeleton and on the NPC rig) played and jumped on V and on the copy. Steps: [docs/world.md, "#47 test"](world.md#47-test).

| Run | Result |
|---|---|
| Stand-in `rednode`, 2026-11-22, 0.70.0, by Claude | **Pass**: 26 checks (scratchpad `v47/stand/check.mjs`): every button against a stand-in that answers as the game would, `PlayInDeviceSimple`'s arguments, the device facing V's way and the copy facing V, the dropdown and switches changing the next call, the hidden item left off the copy, the written workspots on the right rig for a `wa` V, jumps by entry id on V and by name on the copy, Give V back |
| Game 2.5, dev PC, 2026-11-23, REDnode 0.70.0, spike 0.2.1 | **Partly run.** 0.2.0's device template is not in 2.5 (fixed in 0.2.1, copied into the game during the run). The real V played the game's player workspots in first person (the dance, over 10 s) and took jumps between entries; NPC clips put V in a T pose in third person and broke the first person camera; Third person on flips the camera with or without a workspot. **Spawn the copy crashed the game** (the photo mode puppet spawned as a plain entity; no REDnode frame on the stack), so the copy's steps were not run. Results: [docs/world.md, "#47 test: results"](world.md#47-test-results) |

## The scene spike (SC1)

The Scene spike (`apps/scene-spike` 0.1.0, on REDnode 0.73.1), for EDGEdir's #50 part 2, #48 part 2 and the copy of V left open by #47:
- a spawned person walked to a target with the game's `AIMoveToCommand`;
- the gaps between a workspot, a walk and a workspot;
- `world.move` on a person playing a written workspot;
- a workspot played on someone who does not carry it, through a device at their feet;
- the game's cutscene copy of V (`Character.TPP_Player_Cutscene_*`), dressed, directed and walked.

Steps: [docs/world.md, "SC1 test"](world.md#sc1-test).

| Run | Result |
|---|---|
| Stand-in `rednode`, 2026-11-25, 0.73.1, by Claude | **Pass**: 41 checks (scratchpad `sc1/stand/check.mjs`): every button against a stand-in that walks people toward the move command's target, the command's fields in fixed point, the hold cancelled before a walk and given back after, the marker target, the gap's order, the moves and the drag, the device at the person's feet, the game's nearest person, the cutscene copy for V's body, a man V refusing a woman nearby |
| Game 2.5, dev PC, 2026-11-27, REDnode 0.76.1 to 0.76.2, Scene spike 0.1.0 to 0.1.2, by the owner | **Partly run**: steps 1 to 6 and 9. The walk works once 0.76.2 sets the target through the game's own setters; `world.move` moves nothing during a workspot. Results: docs/world.md, "First run", "Second run", "Third run" |
| Game 2.5, dev PC, 2026-11-30, REDnode 0.80.0, Scene spike 0.1.2, by the owner | **Partly run**: steps 7, 8, 10 to 14 and 16 ran. The cutscene copy of V spawns with no crash, looks like V and wears V's clothes, and plays clips through a device; a plain person is directed too, with a brief T pose at each clip change; the game's crowd people stop but do not visibly play; `No_Impostor` is a headless, armless body. 9b and 15 did not run (a refused press, and the walker's button pressed for the copy's). Results: docs/world.md, "Fourth run" |
| Game 2.5, dev PC, 2026-11-30 (reported to Claude on 2026-12-01), the same build | 9b ran again: the move did not hold. 15 ran again: the copy reaches the pin but slides (its root runs the paperdoll graph, with no locomotion). 17 **passes**. Every step has a result |
| The owner's call, 2026-12-01 | **Done**: a spike whose every question has an answer, with EDGEdir agreeing. Its "no" answers are findings, carried as new items: a move that holds on a spawned person (EDGEdir's first need), the blend and brief T pose at a workspot's start and clip change (#46c), a copy of V that walks (only if the copy is chosen over the real V), and whether the game's crowd people can be directed |

## A window on a surface (#67, R67-1)

The Surface spike (0.1.0, REDnode 0.87.0): one of its windows drawn by the overlay as a picture on a rectangle that follows the item in V's hand, a suitcase or V (`world.surface`). Steps: [docs/overlay.md, "R67-1: test"](overlay.md#r67-1-test).

| Run | Result |
|---|---|
| Unit test, shader and mock game, 2026-12-05, REDnode 0.87.0, by Claude | **Pass**: `REDnode_surface_tests` 19; the overlay's shader compiled with `fxc` for both stages; the mock game (scratchpad `r67/run.sh`) 9: `surface.set` reaches the plugin with the package's own window, the entity as text, offset, turn, size, field of view and flat; a window the package does not have and a missing entity refused; the clear sends an empty list |
| 2026-12-05, REDnode 0.87.0, by the owner, dev PC | **Partly run, two faults.** The page follows the pistol and a holster loses it (steps 3, 4, 6), at about 15 us a frame; but it showed only with F10 open (the plugin dropped non-HUD windows in passive mode), and no suitcase showed (the spike spawned a placeholder with no mesh). Steps 7 to 9 passed. Fixed in REDnode 0.87.1 and Surface spike 0.1.1; retest steps in [overlay.md](overlay.md#r67-1-retest-0871), "R67-1: retest (0.87.1)" |
| 2026-12-05, REDnode 0.87.1, Surface spike 0.1.1, by the owner, dev PC | **Pass for REDnode, the spike's suitcase failed** (retest steps 1 to 4): the page holds its place and stays on the pistol with F10 closed; the loot container spawned but again showed no mesh (Surface spike 0.1.2 spawns the suitcase's mesh instead, and it showed with the page on its front the same day: **Pass**). Step 4 (reported 2026-12-06): a field of view of the spike's own brought the page onto the hands at the edges; the best value not recorded yet. Following V showed the page mirrored: the spike's preset turned it away from V, fixed in Surface spike 0.1.2. Details: [overlay.md](overlay.md#r67-1-retest-results-2026-12-05-dev-pc-rednode-0871), "R67-1 retest: results" |
| Native tests and mock game, by script, night of 2026-12-05, main 0fc2ca2 (REDnode 0.87.1), EDGEweb's session | **As expected**: `REDnode_surface_tests` 19 passed; `REDnode_tests` 76 with 0 failures, including "a window on a surface (#67) stays in the world during gameplay, not flat"; every other `REDnode_*_tests` and `REDswap_table_tests` exit 0; the mock game (scratchpad `r67/run.sh`) 9 PASS, 0 FAIL. A regression run, not a hand test |
| Mock game, by script, night of 2026-12-06, main 2669d7a (REDnode 0.88.0), EDGEweb's session | **As expected**: r67/run.sh 9 PASS |
| Native tests and mock game, by script, night of 2026-12-07, main 0d6c4bd (REDnode 0.88.0), EDGEweb's session | **As expected**: `tools\build-native.ps1` exit 0 (REDnode_tests 0 failures, REDnode_surface_tests 19); r67/run.sh 9 PASS |

## A move that holds (#50)

Section 6 of the Scene spike (0.2.0), for EDGEdirector's Adjust: four ways to move a spawned person a step aside with a quarter turn so the move holds (the AI's own `AITeleportCommand`, the game's teleport after the stop, `world.move` after a longer wait, a respawn). Steps: [docs/world.md, "A move that holds: test"](world.md#a-move-that-holds-test).

| Run | Result |
|---|---|
| Stand-in `rednode`, 2026-12-04, Scene spike 0.2.0, by Claude | **Pass**: 8 checks (scratchpad `hold/check.mjs`): each route runs with no failure line, stops the workspot, cancels and gives back the hold, and is judged HELD from the stand-in's place and facing |
| Stand-in `rednode`, by script, night of 2026-12-05, main 0fc2ca2, EDGEweb's session | **As expected**: 8 PASS, 0 FAIL (`node --import ./hooks.mjs check.mjs <REDnode>/packages/overlay/apps/scene-spike/mod.mjs` in scratchpad `hold`) |
| Stand-in `rednode`, by script, night of 2026-12-06, main 2669d7a (Scene spike 0.2.1), EDGEweb's session | **As expected**: 8 PASS, 0 FAIL |
| Stand-in `rednode`, by script, night of 2026-12-07, main 0d6c4bd, EDGEweb's session | **As expected**: 8 PASS |
| 2026-12-06, REDnode 0.87.1, Scene spike 0.2.0, by the owner, dev PC | **Pass** (all 8 steps): the AI's teleport (`AITeleportCommand`) HELD with a 1 s wait, with none, and with the hold kept (under 200 ms, 0.00 m and 0° off); the respawn HELD (about 0.7 s out of the world); the game's teleport and `world.move` did not (`world.move` turned him for a moment, then the game put him back). A brief T pose each time the workspot started again (#46c). Details: [world.md](world.md#a-move-that-holds-results-2026-12-06-dev-pc-rednode-0871-scene-spike-020), "A move that holds: results" |

## world.move on a person (#50, 0.88.0)

`world.move` on a person a package spawned sends the AI's own teleport and plays a running workspot again at the new place, on the last jumped entry (the route the "A move that holds" test found). Scene spike 0.2.1's **world.move as it is (0.88.0)**. Steps: [docs/world.md, "world.move on a person: test"](world.md#worldmove-on-a-person-test).

| Run | Result |
|---|---|
| Stand-in `rednode` transport, 2026-12-06, by Claude | **Pass**: 24 checks (scratchpad `mv50/check.mjs`, `node check.mjs <REDnode>/packages/rednode/dist`) |
| Stand-in `rednode` transport, by script, night of 2026-12-06, main 2669d7a (REDnode 0.88.0), EDGEweb's session | **As expected**: 24 PASS, 0 FAIL (person 8, workspot 7, drag 6, refused, prop, gone), after `npm run build` in packages/rednode |
| Stand-in `rednode` transport, by script, night of 2026-12-07, main 0d6c4bd, EDGEweb's session | **As expected**: 24 passed, 0 failed |
| Game, 2026-12-07, dev PC, REDnode 0.88.0 and Scene spike 0.2.1, by the owner (run twice) | **Pass**: every move held at the aim, turned as aimed, the workspot played again on the last entry. Step 4's "stand" was a hello wave: `AnimProbeD.archive` (the owner's REDcode animation probe, 2026-12-02) replaces the game's male standing set, so its stand clip waves; not REDnode. docs/world.md, "world.move on a person: results" |

## Bones (#62, 0.76.0, 0.76.1)

`world.bones` and MCP `world_bones` read the live pose of an entity's animated components: the body's rig and the deformation helpers, local and model space, from a static reading of 2.5's exe. Steps: [docs/world.md, "Bones test"](world.md#bones-test).

| Run | Result |
|---|---|
| Unit test, 2026-11-26, 0.76.0, by Claude | **Pass**: `REDnode_bones_tests` reads the layout from made-up code (and refuses a changed buffer read and a local read outside the code), finds bones in made-up pose parts from either buffer and the identity for a bone no part holds, and checks the QsTransform product; with `REDNODE_GAME_EXE` the model read's pattern matches once in 2.5's exe and every offset of the static reading comes out |
| Game 2.5, dev PC, 2026-11-26, REDnode 0.76.0, Bones test 0.1.0, by the owner | **Fail**: steps 1 to 5 ran (step 6 not: this session's tool list predated the deploy). The read works and is fast to find (512 bones in one animated object shared by `face_rig`, `root` and `deformations`; rigs of 71, 344 and 181; the level of detail follows the distance), but it read the rigs' bind pose: the same in every read. 300 to 360 ms a read. Results: docs/world.md, "Bones test: first run (0.76.0)" |
| Unit test, 2026-11-26, 0.76.1, by Claude | **Pass**: the live read's pattern found once in 2.5's exe (`+0x32b1e8`, pose at +0x18) and its meta rig place matching the model read's; `Local` undoes `Mul` |
| Game 2.5, dev PC, 2026-11-26, REDnode 0.76.1, Bones test 0.2.0, by the owner | **Pass**, all six steps; step 5 from a new Claude Code session (`world_bones` on a street person: 512 bones, `sameAs` for root and deformations, 186,608 characters, 69.8 ms). Steps 1 to 4 pass (the live pose: arms crossed, bones moving between reads, 68 to 71 ms a read after the first; `root` and `deformations` say `sameAs` the `face_rig` read; rigs `man_base.rig` 71, face 344, `man_base_deformations.rig` 181; at 20 m the helpers keep their bind pose). REDcode's comparison of reads 1 to 4: 116 helpers at a median 1.6 mm. Results: docs/world.md, "Bones test: retest (0.76.1)" |

## Scene format 3 read (#51 step 1, 0.74.0)

`world.load` and MCP `world_load` take EDGEbuilder's scene format 3: its objects load as format 2's, and its `worldEdits` are not applied but counted in `notes`. Steps: [docs/world.md, "Scene format 3: test"](world.md#scene-format-3-test).

| Run | Result |
|---|---|
| Plain Node, 2026-11-25, 0.74.0, by Claude | **Pass**: 9 checks (scratchpad `w51/check.mjs`): a format 3 scene's objects read as format 2's, removals counted (one and two), mixed actions with an unknown one named, no note without edits, `kinds` and `skip` on format 3, a stray list in format 2 noted, format 4 refused, format 1 unchanged |
| Game 2.5, dev PC, 2026-11-26, REDnode 0.75.0, Claude driving MCP with the owner in game | **Pass**, all three steps. Step 1: `world_load` of `w51.scene.json` (written 2 m in front of V) spawned the box (id 11119618) and answered `notes: ["2 world edits not applied (removals of the game's own objects)"]`, `skipped: []`. Step 2: the same scene as format 4 refused with `scene format 4 is newer than REDnode reads (1 to 3)`. Step 3: the scene unloaded, `removed: 1`, `world_spawned` empty. Claude Code's connection to the game's MCP server came back after the owner's /mcp reconnect |

## Saves spike (#57 step 1, 0.74.0)

The Saves spike (`apps/saves-spike` 0.1.0, on REDnode 0.74.0 with its `REDnodeSavesListener` script), for REDcode's tests run by an assistant: the game's system requests handler from the main menu and in game, the game's own list of saves without its load menu, `LoadSavedGame(index)` and `LoadLastCheckpoint`. Steps: [docs/game-tests.md, "Saves spike: test"](game-tests.md#saves-spike-test).

| Run | Result |
|---|---|
| Stand-in `rednode`, 2026-11-25, 0.74.0, by Claude | **Pass**: 11 checks (scratchpad `s57/check.mjs`): the handler's three reads, a load before a list refused, the listener made once and registered for both callbacks (again after unregistering), the list and the details shown and the select filled, the picked index loaded, the state's changes timed, Continue with and without a checkpoint, an empty list. The script: 0 errors with redscript-cli alone and beside Codeware, and with the game's scc.exe |
| Game 2.5, dev PC, 2026-11-26, REDnode 0.74.0, Saves spike 0.1.0 then 0.1.1, by the owner | **Pass**, all six steps. 940 saves listed 11 ms after the call at the main menu, every name matching a folder; details for only the newest. Step 3: `LoadSavedGame(3)` loaded ManualSave-1587 from the main menu, V in the world at 3.7 s. Step 4 first failed on 0.1.0 (`List saves failed: ... that game object no longer exists`: the listener made at the main menu was dropped by the load); 0.1.1 makes a fresh listener each time, and `LoadSavedGame(1)` then loaded AutoSave-17 from a game (main menu at 1.4 s, world at 5.0 s). Step 5: `LoadLastCheckpoint(false)` at the main menu did nothing, since every save is modded and the game's Continue uses `LoadModdedSave(0)` for those. Step 6: `LoadLastCheckpoint(true)` in a game loaded the last save in 3.6 s. Results: docs/game-tests.md, "Saves spike: results" |

## The cursor in a windowed game (#56, 0.70.0)

The overlay's cursor follows the Windows pointer while the game is in a window smaller than its screen and does not clip the pointer. Steps and what each should show: [docs/overlay.md, "The cursor in a windowed game: test"](overlay.md#the-cursor-in-a-windowed-game-test-0700).

| Run | Result |
|---|---|
| Build, 2026-11-22, 0.70.0, by Claude | Builds; native tests pass. Not checked in the mock game, which has no game window. Awaits its in-game test |
| Game 2.5, dev PC, 2026-11-23, REDnode 0.70.0 | **Pass**, all 7 steps: Windowed at 1920 x 1080; in the pause menu the cursor started at the pointer, stayed on it slow and fast, was not drawn outside the window and took over where the pointer came back, and the launcher's buttons and drag worked. The log: `the game is in a window smaller than its screen`, `follows the Windows pointer` at F10 in the pause menu, `moves by raw mouse input` at F10 in the world (the game holds the pointer there; one 24 ms flip to follows and back), `the game is full screen` after the switch back. MCP `game_state` answered `gameWindow: { windowed: true, pointer: "follows" }` |

## Fight events (#61; 0.73.0)

`game.on("combat")` and `game.on("npcDowned")`, from the game's own handlers. Steps: [docs/world.md, "Fight events test"](world.md#fight-events-test).

| Run | Result |
|---|---|
| In game, dev PC, 2026-11-25, 0.73.0, by the owner (Chooms!'s fights code not yet deployed, so C3's step 12 did not run) | **Pass but step 9**: combat in and out; Voodoo Boys killed by V with full record and faction names; defeated then killed counted once; a System Collapse target defeated "by player"; Overheat alone left two targets defeated (still moving), Contagion then Overheat killed one, all "by player"; the grenade not told apart; others "by none"; tally "VoodooBoys 6" across a load. Step 9: a load sent "V left combat" with no fight (fixed in 0.73.1). People placed already down send "by none" as they stream in |
| In game, dev PC, 2026-11-25, 0.73.1, step 9, by the owner | **Pass**: no "V left combat" after a save load; one entered and one left per fight. Same session: four Maelstrom downed by V in Northside (3 killed, 1 defeated), a civilian killed by V in it; Chooms! logged "A fight with Maelstrom: 4 downed, 3 killed" and its C3 step 12 passed. **The whole test passed**; #61 closed |
| Host, stand-in plugin, 2026-11-25, 0.73.1, by Claude | **Pass**: 2 checks (scratchpad `f61/run.sh`): the run's combat states 0, 0, 1, 0, 1, 0 reach a mod as entered, left, entered, left; `npcDowned` unchanged |
| Scripts and package, 2026-11-25, 0.73.0, by Claude | **Pass**: REDnodeFights.reds compiles with 0 errors alone, beside Codeware and with the game's scc.exe (scratchpad `f61/check.ps1`); 11 checks of the package's fields against a stand-in transport (scratchpad `f61/check.mjs`) |

## agent.ask options (#54; 0.72.0)

`agent.ask`'s whole context with its limit stated, `tools: false` and a model family, with REDagent 0.4.5. Steps: [docs/services.md, "agent.ask options test"](services.md#agentask-options-test).

| Run | Result |
|---|---|
| Dev and packaged host, stand-in plugin and agent, 2026-11-25, 0.72.0, by Claude | **Pass**: 5 checks in the 30 of scratchpad `r71/run.sh`: a plain question with tools on and no model, `tools: false` with `model: "opus"` and 30,000 characters of context reaching the agent whole, over 65,536 characters of context, a question over 20,000 characters and a bad model name refused |
| REDagent with a stand-in Agent SDK, 2026-11-25, REDagent 0.4.5, by Claude | **Pass**: 18 checks (scratchpad `r71/a54check/check.mjs`): Sonnet with its tools by default; `tools: false` with no tools, no MCP server (the kernel not asked), one turn, its own briefing, every tool denied; opus, haiku and sonnet each to their model; an unknown family refused before anything is sent; 30,000 characters of context whole, over the limit refused; the Mods view's record |
| In game, dev PC, 2026-11-25, REDnode 0.73.0 with REDagent 0.4.6, by the owner | **Pass**, all six steps, with REDagent's own record (`mods.json`): Sonnet with tools for "Say hello" ($0.088); Haiku with no tools for the Judy post as JSON ($0.00014) and the inventory question ($0.00012); Opus with tools for the district ($0.265); the Mods view showed each. REDagent 0.4.6's default limit moved Ask mod and the Wardrobe Designer from $0.25 to $2.00 (neither set by the player). #54 closed |

## A person on the ground, a ray, and pick groups (#59, #60; 0.71.0)

`world.spawn` putting a person on the ground, `world.ray`, and `world.pick`'s `groups`. Steps: [docs/world.md, "#59, #60 test"](world.md#59-60-test).

| Run | Result |
|---|---|
| Plugin unit test, 2026-11-25, 0.71.0, by Claude | **Pass**: 12 checks (`raygroups_test`): the game's group names taken in order and once each, names with a space and query groups known, a name the game lacks or an empty one refused with the list, at most 8 |
| Dev and packaged host, stand-in plugin, 2026-11-25, 0.71.0, by Claude | **Pass**: 25 checks with #58's (scratchpad `r71/run.sh`, `MOCK_HOST_EXE` for the packaged host): a person spawned at the ground the stand-in's ray gives, `ground: false` and a prop kept where given, a prop with `ground: true` grounded, the line from 0.6 m above to 3 m below over Static, Terrain, PlayerBlocker and Dynamic, `world.ray`'s answer and miss, `world.pick` passing its groups |
| In game, dev PC, 2026-11-25, 0.72.0, step 6 (a baked floor) | **Pass**: standing on New Test Scene's baked mesh (V's feet at z 79.720), the ray over Static alone passed through it and hit 0.60 m lower (z 79.116, distance 1.604, `Static`); over Static and Dynamic it hit at V's feet (distance 1.000, `Dynamic`). So baked solid meshes are in Dynamic, as #60 found, and `groups` reaches them. |
| In game, dev PC, 2026-11-25, 0.72.0, steps 1 to 5 | **Pass**, from what the owner saw (no logs kept): the ray at V's feet, Floor refused, the paramedic spawned 1.5 m up standing on the ground, her arms-crossed workspot played with her feet on the ground and **no T pose** at its start, and Claude's `world_spawn` and `world_animate`. With step 6, the whole test passed; #59 closed, #60 waits for EDGEbuilder's Pick |

## Providers of a role (#58; 0.71.0)

`service.providers(role)` and `service.onProviders`. Steps: [docs/services.md, "Providers of a role test"](services.md#providers-of-a-role-test).

| Run | Result |
|---|---|
| Dev and packaged host, stand-in plugin, 2026-11-25, 0.71.0, by Claude | **Pass**: 25 checks with #59's and #60's (scratchpad `r71/run.sh`): the two other providers sorted by name and without the caller, the switch, the manifest's own block, the folder, `running`, the agent role and a bad name refused; `onProviders` at once, when a service became ready, when a package was installed in a development folder while the host ran and when it was removed |
| In game, dev PC, 2026-11-25, 0.73.0, by the owner | **Steps 1, 2, 3 and 5 pass**, from the Console's output: Counter service listed with enabled, running, its folder and its manifest (no Counter copy installed); onProviders gave "Counter service on running" at once, then "off stopped" and "on running" as it was switched; `providers("agent")` refused with "The agent role is reached with agent.ask". Step 4 (`stop()`, then no more lines) passed in a second run the same day, with the Console closed and opened again (a second `onProviders` in the first run had overwritten the first handle). **The whole test passed**; #58 closed. Found on the way: `stop()` drops only the handler, and the host keeps checking the role each second until the package stops, telling nobody (harmless; to fix: an unwatch when the last handler of a role goes) |

## The WL build (0.70.0)

`world.load`'s `kinds` and `skip` (#49, #48), the editor channel's `service.call` with its Allow per tool and package (#48), and a pin's `id` and `yaw` from Drop a pin here (#50 part 3). Steps: [docs/world.md, "WL test"](world.md#wl-test).

| Run | Result |
|---|---|
| Plain Node, 2026-11-21, 0.70.0, by Claude | **Pass**: 32 checks (scratchpad `wl/plain.mjs`): the filters on scene formats 1 and 2 (only the people, kinds and skip together, lights still not spawned, an empty list, unknown kinds and non-lists refused, a missing skip id noted); a set from before #50 reads and gets ids at its first write, the same ids at the next, kept across a rename; duplicate and over-long ids dropped; yaw read as degrees in (-180, 180]; Drop a pin here writes id and yaw, `world.pins` lists them, a package's load and save keeps them |
| Dev and packaged host, stand-in plugin, 2026-11-21, 0.70.0, by Claude | **Pass**: 25 checks (scratchpad `wl/run.sh`, `MOCK_HOST_EXE` for the packaged host): the Editor request window names the tool and package in its own words, Allow lets the call through with `service.caller()` `{ editor, name: "editor:EDGEdir" }`, a second call asks nothing, another package asks again and Deny holds, Try Live asks on its own; every refusal in words; a 150 KB cue sheet; the 30 s cap; Drop a pin here with V facing +X writes `yaw: -90` |
| Game 2.5, dev PC, 2026-11-23, REDnode 0.70.0 | **Pass**, all 8 steps, Claude driving the calls from VS Code. Steps 2 to 4: the Editor request window asked for REDnode test, Allow gave the count 1 after 8 s; `get` came back in 24 ms with no window; Deny test asked again and Deny answered 403 "The player denied Deny test calls to Counter service for this session". Step 5: `kinds: ["npc"]` spawned the two people standing still and skipped the box as `not in kinds`. Step 6: the same name with `skip: ["person-left"]` replaced the first load: the box and the right-hand person, `person-left` skipped by id, `world_spawned` listing only those two. Step 7: unload removed 2. Step 8: Drop a pin here wrote `yaw` -4.4 and 82 (86 degrees apart, a quarter turn), the first pin exactly at V's position, every pin with an `id`, the set at version 1. Claude Code's connection to the game's MCP server had failed at the session's start (the game was not running) and came back with /mcp Reconnect |

## Load modded saves without the mod check (0.75.0)

The launcher's switch that loads saves made with mods with no Mod Verification popup. Steps: [docs/overlay.md, "Load modded saves: test"](overlay.md#load-modded-saves-test).

| Run | Result |
|---|---|
| Script compiles, 2026-11-26, 0.75.0, by Claude | **Pass**: 0 errors in REDnode's scripts with redscript-cli alone, beside Codeware, and beside Codeware and Remove Mods Menu (Remove Mods Menu replaces `LoadListItem.IsModded`, REDnode wraps it); the game's scc.exe beside both, 0 errors (scratchpad `modded/check.ps1`). The plugin builds and its unit tests pass |
| Game 2.5, dev PC, 2026-11-26, REDnode 0.75.0, by the owner | **Pass**, all six steps. The host logged the switch on at 11:20:41; after the restart (step 5) the plugin was told at once (`Saves: modded saves load without the mod check`, 11:23:06). With Remove Mods Menu back on (step 6), no errors in `redscript_rCURRENT.log` |

## V as an actor: the call (#47, 0.78.0)

Asked for by the owner on 2026-11-29 ("Please build 47 now"), for REDcode's Animation Tools and EDGEdir's V track. `world.useWorkspot("player")` and the rest play a workspot on V through a device at V's feet, raise the scene tier while it plays (experimental), and give V back at the end, at Stop and when the package stops. The **V acting test** app also tries a third-person camera: a spawned entity carrying a camera component, switched on facing V. 14 steps and an optional 15th (REDcode's converted clip): [docs/world.md, "V as an actor: test (0.78.0)"](world.md#v-as-an-actor-test-0780).

| Run | Result |
|---|---|
| 2026-11-29, dev PC, 0.78.0 | Partly passed: 1 to 8 and 12 to 14 passed. The spawned camera with V's third-person body gives a third-person view (V whole, with a head, waving; the view moves round V; first person comes back). Steps 9 to 11 could not tell what the tiers do: the tier read said 1 at every tier (it read the blackboard's `SceneTier`, not `HighLevel`); tiers 4 and 5 jiggled the camera slightly. Step 12 gave V back, but the device was removed 2 s first. Step 15 runs in REDcode's hand tests. Both fixed in 0.78.1; retest in [world.md](world.md#v-as-an-actor-retest-0781) |
| 2026-11-30, laptop, 0.80.0 (0.78.1's fixes), retest | **Pass**: all 6 steps. The host logged each Play at its tier (3, 4, 5, 2). At tier 3 V could look round but not move or draw a weapon; Stop gave both back. Tiers 4 and 5 shifted the view slightly as the workspot started; nothing else seen (V's body is not visible in first person). In step 6, `V given back from v-acting-test's workspot, scene tier back to 1` came before `Removed 1 entity v-acting-test spawned` (both 07:17:15) and the view came back to normal |

## Get REDbridge after the Proton merge (#66)

Another session's `proton` branch, merged on 2026-11-29 at the owner's word: under Proton, Get REDbridge takes REDbridge's self-contained zip and unpacks it with REDnode's own zip reader; a REDbridge carrying its own .NET starts with no .NET check, on Windows too. On Windows, `tar.exe` still unpacks the usual zip.

Steps in the game, on Windows (REDnode 0.79.0 or later; the Mod Manager's button):

1. Rename `%LOCALAPPDATA%\REDnode\bridge` to `bridge.old` with the game closed, so REDnode has no copy of its own (EDGEdeck's and REDcode's copies still count: add `"bridgeTest": "clean"` to `%APPDATA%\@rednode\overlay\settings.json` to ignore them, and remove it after).
2. Start the game, F10, Mod Manager, a package that needs REDbridge (Sound Search), **Get REDbridge**. Expect: it downloads, unpacks and says ready; the host log says `.NET 10 for the machine` or `for this Windows user`; Sound Search finds sounds.
3. Under Proton (the Linux PC), once REDbridge 0.22.0 is released: the same button. Expect: the host log says `.NET 10 inside it (the self-contained build)`.

| Run | Result |
|---|---|
| Outside the game, 2026-11-29, by Claude | **Pass**: 12 checks (scratchpad `getbridge/check.cjs`, REDnode's own `bridge-install.js` and `redbridge.js` against GitHub, into scratch LOCALAPPDATA and APPDATA folders): not under Wine; the latest release's usual zip (REDbridge 0.21.0, 62 MB) installed by `tar.exe` in 1.3 s; status finds it with .NET for the machine; it starts and answers `bridge.info`; a self-contained copy (a local publish of main, folder `v99.0.0`) is taken as the newest with `dotnet: 'own'` and starts and answers; with `Z:\proc\version` faked to read Linux, `latestRelease` asks for the self-contained zip and names it in words when the release has none. The zip reader matched `tar.exe` on 0.21.0's 104 files earlier the same day (scratchpad `pr66/unzip-check.cjs`) |
| In the game, Windows (laptop), 2026-11-30, REDnode 0.80.0 | **Pass**: steps 1 and 2. The laptop had no `bridge` folder of REDnode's own; with `"bridgeTest": "clean"`, **Get REDbridge** in V acting test's details fetched REDbridge 0.21.0 (the host log: `REDbridge 0.21.0 installed at ...\REDnode\bridge\v0.21.0\REDbridge.exe`, then `ready, 0.21.0 from REDnode, .NET 10 for this Windows user`). Sound Search is not on the laptop, so its search was not tried. The button is in the details of a package that uses REDbridge (its `bridge` permission or `requires`), not in a row of its own |
| In the game, Proton (Linux laptop), 2026-11-30, REDnode 0.80.0, REDbridge 0.21.0 latest | **Partly run**: **Get REDbridge** in V acting test's details refused with the "has no self-contained zip" message, so REDnode saw it was under Proton and asked for the self-contained zip. The install itself waits for REDbridge 0.22.0 |
| In the game, Proton (Linux laptop), 2026-11-30, REDnode 0.80.0, REDbridge 0.22.0 released the same day | **Pass**: step 3. **Get REDbridge** in V acting test's details took `REDbridge-0.22.0-win-x64-selfcontained.zip` (79 MB, 2 s), matched GitHub's SHA-256, unpacked it with REDnode's own zip reader in 2 s, and the host log said `REDbridge 0.22.0 installed at C:\users\steamuser\AppData\Local\REDnode\bridge\v0.22.0\REDbridge.exe`, then `ready, 0.22.0 from REDnode, .NET 10 inside it (the self-contained build)`. Noticed in the same log: the host read 9.4 GB in 14 processes and about 675 MB for each mod process under Proton. Real, not counted twice: about 600 MB per Electron process under Proton against about 80 MB on Windows, a fixed cost of the executable under Wine (docs/linux.md, "The overlay's memory under Proton") |

## Places by name (#63, 0.82.0)

A `NodeRef` from a string in every game call, `world.place({ nodeRef } | { journal })`, `game.player.teleport({ journal })`, MCP `world_place` and `game_teleport` with `journal`. Steps: [docs/world.md, "#63 test"](world.md#63-test) (7 steps; Claude drives 1 to 5 through MCP).

| Run | Result |
|---|---|
| Outside the game, 2026-11-30, by Claude | **Pass**: 13 checks (scratchpad `n63/check.cjs`): the journal hash of two real paths, Judy's apartment and the q004 objective found in the real pin files with their places, a point of interest by its node, unknown paths and nodes null, the files read once, a lookup without REDbridge refused and the next one working |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.0 | **Failed at step 4**: steps 1, 3, 6 and 7 **pass**; 2 and 5 answer null (the alias). Step 4 gave the map pins' place with V in the apartment: `GetNodeTransform`'s out parameter was never asked for, so the game's place was never read (fixed in REDnode 0.83.2). Step 6 took about 15 s with nothing in the Console to say it was running (cause not found; 0.83.1 adds a Running… line). Steps 1 to 5 were run by a Claude Code session on the laptop |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.2 (steps 4 and 5 again) | **Pass**: `from: "game"`, `loaded: true`, yaw -100 for the journal; the node reference now gives its own node's place, about 14 m away. **The test is done** |

## The Console's Running line (0.83.1)

Asked for by the owner on 2026-12-01, after #63's step 6 took about 15 s with nothing in the Console to say it was running: a dim, italic **Running…** line under the entry, counting the seconds (pointing to **Stop** after 10 s), which the result replaces; what the entry prints shows above it.

1. Open the Console (launcher). Run `console.log("before"); await new Promise((r) => setTimeout(r, 12000)); 42`. Expect: "before", then a dim italic "Running… 1 s", "2 s", ...; from 10 s it adds "· Stop ends it". At 12 s the line goes and `$n = 42` takes its place.
2. Run the same again and press **Clear** while it runs. Expect: the output empties but the Running… line stays and is replaced by the result.
3. Run `await new Promise(() => {})` (never ends) and press **Stop** after the hint shows. Expect: the Console starts again ("its variables are cleared") and the Running… line is gone.

| Run | Result |
|---|---|
| Mock game, dev host, 2026-12-01, by Claude | **Pass**: 3 new checks with the Console's 11 (scratchpad `con/run.sh`): the line while it runs, prints above it, the result in its place |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.3 and 0.83.4 | **Pass**: all 3 steps (the Running… line counting and replaced by the result; Clear keeps it while it runs; Stop ends it) |

## Saves and loading (#57, 57b, 0.83.0)

`game.saves()` and `game.load()` in the package, the `saves` permission, MCP `game_saves` and `game_load`, and the Saves test sample 0.2.0. Steps: [docs/game-tests.md, "57b test"](game-tests.md#57b-test) (7 steps; Claude drives 6 and 7 through MCP).

| Run | Result |
|---|---|
| Mock game, 2026-11-30, by Claude | **Pass**: 24 checks (scratchpad `s57b/run.sh`), on the dev host and on the packaged host: the list with details and words, a save with no folder, `limit`, a load by name from the main menu, `last` at the main menu and in a game, `wait: false`, the refusals (a wrong name with near names, an index past the list, no target, while loading, a package without the permission), MCP `game_saves` and `game_load` with the ask flag on `game_load` only |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.0 | **Failed at step 4's screen**: every load completed (steps 1 to 3 and 5 to 7 **pass**; 6 and 7 by a Claude Code session on the laptop). At step 4 the log has the save loaded and V in the world 9.7 s after Continue at the main menu, but the player saw a loading screen with nothing drawn and no progress. Likely cause (unverified): the game's own Load menu calls `PreSpawnInitialLoadingScreen` at the main menu first, REDnode does not. Step 7's index differed from step 6's list: a new autosave shifts indexes; names are looked up at the call. Details: docs/game-tests.md, "57b test: first run" |
| Mock game, dev and packaged host, 2026-12-01, by Claude, REDnode 0.83.3 | **Pass**: 24 checks with the title screen's load: `last: true` at the title screen goes through `REDnodeTitleMenu.Load(0, <the save's loading screen>)`, not `LoadSavedGame`; with no title screen to load through, a load falls back to `LoadSavedGame` |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.3 (the retest) | **Fail**: the load was made from the opening "press Space" screen, where the main menu's controller does not exist; the host fell back to `LoadSavedGame` ("no title screen to load through") and the world loaded behind a backdrop that never ended, which hiding the overlay and pressing keys did not end |
| Mock game, dev and packaged host, 2026-12-01, by Claude, REDnode 0.83.4 | **Pass**: 25 checks: outside a game a load goes through the main menu (`REDnodeTitleMenu.IsOpen`, then `Load` with the save's loading screen), never `LoadSavedGame`; on the opening screen it is refused |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.4 (the retest in docs/game-tests.md, "57b: loads outside a game through the main menu", 4 steps) | **Pass**: all 4 steps: refused on the opening screen; Continue and a load by name at the main menu (after Exit to Main Menu too) show the game's normal loading screen and reach the world; the in-game load as before. **57b is done** |

## Fewer processes under Proton (0.81.0)

Built on 2026-11-30 after the other session's memory findings (docs/linux.md, "The overlay's memory under Proton"): with `"fewProcesses"` on (the default under Wine), app pages share one renderer, the network service runs in the host, and Node mods share one mod process unless the player set one apart. A page whose renderer ended reloads, on Windows too. The steps are in docs/linux.md, "Fewer processes: test" (6 steps: 1 to 5 on the Linux laptop under Proton, 6 on Windows).

| Run | Result |
|---|---|
| Outside the game, 2026-11-30, by Claude | **Pass**: 17 checks (scratchpad `fp/check.mjs`, dev host on Windows, the setting forced on and off): on, one renderer for the launcher and three pages, no network service process, two mods shared while the player's choice and an isolated mod keep their own, a crash of the shared renderer reloads all four pages into one new renderer; off, a renderer per page and a process per mod; 5 processes against 10 |
| In the game, Proton, Linux laptop, 2026-11-30, REDnode 0.81.0 (steps 1 to 5) | **Pass**: the log line after `Render path: gpu`; windows drew and answered, F10 modes worked; `Mod processes:` showed one entry, `shared [hello-mod, proton-tools, quest-test] 692 MB`; 4 Electron processes and 2.6 GB (PSS) against 16 and 8.7 GB on 0.75.0, overlay 0.10 ms a frame, game 92 to 109 fps (measured by the laptop's own session, docs/linux.md "Fewer processes: results"); Hello mod set apart restarted in its own process and stayed so after a restart (the player reported all steps passed) |
| In the game, Windows, dev PC, 2026-11-30, REDnode 0.81.0 (step 6) | **Pass**: the host log says `A process per app page and per Node mod` at 14:29:25, and the overlay worked as before (the window_places and Mod Editor checks ran in the same session). The first start of that session hung at the main menu and the game's watchdog closed it after 120 s: the dump has the game thread in its frame loop while a thread was stuck in a kernel call releasing GPU memory through NVIDIA's driver and two more (one of them DLSS frame generation's) waited on the driver's lock; REDnode's two threads were idle, and the plugin's code is 0.80.x's apart from its version. The second start was fine |

## The Console: resizable, and its question before closing (0.79.0)

Order item 5, built on 2026-11-30 (docs/overlay.md, "Console: resizable, and a question before it undoes TweakDB changes"). In a loaded save:

1. F10. Open the **Console** from the launcher. Drag its bottom-right grip: it grows and shrinks, and stops at 520 x 300. Close it with ✕ (no question: nothing changed yet) and open it again: it keeps the size.
2. Type `await tweakdb.set("Items.Preset_Lexington_Default.friendlyName", "Console test")` and press Enter: `true`.
3. Press ✕. Expect: the Console stays open, with the line "1 TweakDB change made here is undone when the Console closes." and **Close and undo**, **Keep open**.
4. Press **Keep open**: the line goes, the Console stays.
5. Press ✕, then **Close and undo**. Expect: the Console closes; the host log says `Undid 1 TweakDB change(s) of console`.

| Run | Result |
|---|---|
| Mock game, 2026-11-30, by Claude | **Pass**: 11 checks (scratchpad `con/run.sh`) |
| In the game, laptop, 2026-11-30, REDnode 0.80.0 | **Pass**: all 5 steps |

## Solo's end and window places (#65, #64; 0.79.0)

Built on 2026-11-29 at EDGEweb's nightly ask on open requests. #65 (EDGEbuilder): when solo mode ends, the package that had it goes to the back of the app layer (the plugin's new `window.back`), so the windows it hid come back above it and take clicks at once. #64 (EDGEweb's Screenshot Dossier): the read-only MCP tool `window_places` gives each window's box on the screen, front to back, with what hides it, and a full-screen page's `rn-window` panels.

Steps (Layers test 0.2.0 fills the screen with a tint while solo is on; Claude drives step 4):

1. F10. In the Mod Manager, select **Layers test** and allow **solo mode** (its permission switch), and switch it on. Open the **UI kit** sample from the launcher, and drag it to the middle of the screen.
2. Press **Solo on** in Layers test: the UI kit window goes, a tint covers the screen.
3. Press **End** beside the launcher's tab (the "SOLO" one). Expect: the UI kit window shows again, and a drag on its title bar moves it; buttons in it press. Before 0.79.0 it came back under Layers test's full-screen page.
4. Leave the UI kit window, Layers test and the launcher open. Claude calls MCP `window_places` and `game_image` with `overlay: true`, and cuts the UI kit window out by its `share` box. Expect: the cut is the UI kit window, edge to edge, with the game showing through; the launcher and Layers test are listed too, front to back, tools first; Layers test is `"fill": "screen"` with its panel's box.
5. Optional, with EDGEbuilder: Edit on, solo on, open UI Workbench, end solo in the launcher. Expect: a drag on UI Workbench's title bar moves it, not a world object.

Checked outside the game: a mock game (scratchpad `w64/run.sh`, 20 checks; a stand-in plugin keeping the window order as windows.cpp does) on the dev host: one `window.back` with the solo package's window when solo ended, it at the back of the app layer, the tool layer on top; `window_places` through a package's `kernel.mcp()` during solo (a hidden window says `solo mode`) and after (front order, tools first, a plain window's box in all three units, not rolled up, a full-screen page's two panels with their screen boxes, one rolled up). The plugin builds and its unit tests pass.

| Run | Result |
|---|---|
| Laptop, 2026-11-30, REDnode 0.80.0, step 4 (a Claude Code session on the laptop) | **Pass**, with two findings: the cut is the UI kit window; windows listed front to back with the launcher (tool) first, then the UI kit, REDagent (`rolled: true`) and Layers test; Layers test is `"fill": "screen"` with its panel at 744, 98, 460 x 185, matching the picture. Findings: the UI kit's box was about 7 px larger on each side than the window drawn (its page draws `rn-window` 6 px inside, and the box is the page's), and the launcher's box was its whole 1040 x 560 page while only its tab showed. Fixed in 0.80.1: every page lists its `panels` and `drawn`, the box round what it draws, and the launcher's tab counts as a panel (mock check `w64/run.sh`, 24). Steps 1 to 3 passed too (the host log: solo granted 07:26:16, on 07:26:44, ended by the player 07:27:03; the UI kit window came back on top and took drags and clicks). Step 5 (optional, EDGEbuilder) to run on the dev PC, where EDGEbuilder is installed |
| Dev PC, 2026-11-30, REDnode 0.81.0, step 4 again for 0.80.1's fix, by Claude | **Pass**: every window has its `drawn` box, matching `game_image` with the overlay: the launcher closed to its tab is 16, 1020, 266 x 42 (only the tab; Settings and Keys listed as not shown, no size), and opened 16, 512, 380 x 550 (its panel and the tab); the UI kit rolled up is 1288, 160, 588 x 49, 6 px inside its page box; Layers test's and EDGEbuilder's panels as drawn. A window hidden by its space keeps its panels, and one that never drew has `drawn: null` |
| Dev PC, 2026-11-30, REDnode 0.81.0, step 5 (EDGEbuilder) | **Pass**: with EDGEbuilder's Edit on and solo on, UI Workbench opened, solo ended from the launcher, and a drag on UI Workbench's title bar moved it, not a world object. Every step has now passed |

## Edit in a title bar (REDnode 0.85.0, Mod Editor 0.3.1)

Every player app's title bar offers **Edit in Mod Editor** when the Mod Editor is installed: the app is copied to `Documents\REDnode\Mods` at once and opened in the editor (docs/mod-editor.md, "Edit in a title bar: built"). Steps: [docs/mod-editor.md, "Edit in a title bar: test"](mod-editor.md#edit-in-a-title-bar-test) (7 steps). Needs REDnode 0.85.0 deployed and the pack's `mod-editor` app 0.3.1 in the game's apps folder.

| Run | Result |
|---|---|
| Mock game, dev host and packaged 0.85.0 host, 2026-12-01, by Claude | **Pass**: 16 checks each (scratchpad `te/run.sh`): the item on an installed page app and its copy, none on the Mod Manager or the Mod Editor, the action refused for the Mod Manager, the copy made with no question and opened, one copy only; ME1's 24 checks pass as before (the Mod Manager's Edit still asks) |
| Mock game, dev host, by script, night of 2026-12-05, main 0fc2ca2, EDGEweb's session | **As expected**: 16 PASS, 0 FAIL. The script then named the real game folder in `--game` (read only); since the same night it names a stand-in folder (scratchpad `fakegame`), and the 16 checks pass with it (Claude) |
| Mock game, dev host, by script, night of 2026-12-06, main 2669d7a (REDnode 0.88.0), EDGEweb's session | **As expected**: 16 PASS |
| Mock game, dev host, by script, night of 2026-12-07, main 0d6c4bd, EDGEweb's session | **As expected**: 16 PASS (the scratchpad's stand-in game folder made again first: it had been cleared) |
| In the game, 2026-12-07, dev PC, REDnode 0.88.0, Mod Editor 0.3.1, by the owner | **Pass**, all 7 steps (docs/mod-editor.md, "Edit in a title bar: results") |

## Test sessions (#57 step 2, REDnode 0.86.0)

An assistant asks with `test_session_start`; the player allows it in REDnode's Test session window; `test_call` then runs REDnode's asking tools without asking, for that assistant only, until End in the launcher, its time, a revoke, or the game's link dropping (docs/game-tests.md, "Step 2: built"). Steps: [docs/game-tests.md, "Step 2 test"](game-tests.md#step-2-test) (9 steps; Claude drives through MCP). Needs REDnode 0.86.0 deployed.

| Run | Result |
|---|---|
| Mock game, dev host and packaged 0.86.0 host, 2026-12-02, by Claude | **Pass**: 29 checks each (scratchpad `s2b/run.sh`, two packages as two assistants, the Test session window and the launcher driven through DevTools): the three tools listed with no ask flag while the covered tools keep it; `test_call` refused with no session, for a read tool, for `mod_call` and an unknown tool; the window names the assistant, minutes and reason; Deny refuses and holds new asks off; Allow starts 60 minutes and lists the covered tools; `game_load` runs through `test_call`; another assistant is refused; the tool's own arguments are checked; asking again answers the running session; the launcher's TEST line and End; `test_session_end`; the link dropping ends it |
| Mock game, dev host and packaged host, by script, night of 2026-12-05, main 0fc2ca2, EDGEweb's session | **As expected**: 29 PASS, 0 FAIL on each. The script then named the real game folder in `--game` (read only); since the same night it names a stand-in folder (scratchpad `fakegame`), and the 29 checks pass with it on the dev host (Claude) |
| Mock game, dev host and packaged host, by script, night of 2026-12-06, main 2669d7a (REDnode 0.88.0), EDGEweb's session | **As expected**: 29 PASS |
| In the game, 2026-12-07, dev PC, REDnode 0.88.0, Claude Code driving, the owner playing | **Pass**, all 9 steps: docs/game-tests.md, "Step 2 test: results" |
| Mock game, dev host and packaged host, by script, night of 2026-12-07, main 0d6c4bd (REDnode 0.88.0), EDGEweb's session | **As expected**: 29 PASS on each |

## Input spike (#57 step 3, REDnode 0.89.0)

Keys, mouse moves and clicks played into the game by three routes (raw input posted to the game's window, added to its raw input buffer, or legacy window messages), with the game in front or not, and the game's own reads counted (docs/game-tests.md, "Step 3 spike: built"). Steps: [docs/game-tests.md, "Step 3 spike: test"](game-tests.md#step-3-spike-test) (10 steps, most of them **Look:** steps for the owner). Needs REDnode 0.89.0 and the Input spike app deployed.

| Run | Result |
|---|---|
| Unit tests, 2026-12-07, by Claude | **Pass**: `REDnode_inject_tests` 32 (key names, the timeline of holds, waits, moves in pieces, clicks and the wheel, refusals by step, raw keyboard and mouse records, message lParams, appending to a read buffer on 8-byte boundaries); every other native test passes on 0.89.0 |
| In the game, 2026-12-11, dev PC, REDnode 0.92.1 on game 2.51, the owner | **Answered**: route raw works (steps 2 to 7), also with the game not in front; buffer (step 8) and message (step 9) do nothing: the game never calls GetRawInputBuffer and takes no gameplay keys from window messages. docs/game-tests.md, "Step 3 spike: results" |

## Save Manager: SM1 (REDnode 0.84.0, pack 0.1.0)

The Save Manager for REDnode pack's first phase (docs/save-manager.md, "SM1: built"): `game.save()` and `game.deleteSave()` in REDnode 0.84.0, and the explorer window. Steps: [docs/save-manager.md, "SM1 test"](save-manager.md#sm1-test) (11 steps). Needs REDnode 0.84.0 and the pack's `save-manager` app copied into the game's apps folder, and a throwaway manual save made first.

| Run | Result |
|---|---|
| Mock game, dev host and packaged 0.84.0 host, 2026-12-01, by Claude | **Pass**: 34 checks of saving and deleting (scratchpad `s57b/run.sh`) and 23 of the Save Manager page (scratchpad `sm1/run.sh`, 32 with 0.1.2's drag and picker checks), on both hosts |
| In the game, dev PC, 2026-12-01, REDnode 0.84.0, Save Manager 0.1.0 to 0.1.2 | **Pass**: all 11 steps. Fixed during the run: dragging (0.1.1, pointer events) and the library picker (0.1.2). Step 9's wait before a load is the game's list of 941 saves asked for first; a later load with 0.1.2 was faster, so it is not a blocker |

## Mod Editor: ME3 Completion (pack 0.3.0)

The Mod Editor for REDnode pack's third phase (docs/mod-editor.md, "ME3: built"): completion as you type and hover help in the Mod Editor, from API Docs' data, and `rednode-app.json`'s fields and values. Steps: [docs/mod-editor.md, "ME3 test"](mod-editor.md#me3-test) (8 steps). Needs REDnode 0.80.0 or later and the pack's `mod-editor` and `api-docs` apps 0.3.0 copied into the game's apps folder.

| Run | Result |
|---|---|
| Plain Node, 2026-12-01, by Claude | **Pass**: 23 checks of `complete` and `hover` (scratchpad `me3/plain.mjs`) |
| Mock game, dev host and packaged 0.83.4 host, 2026-12-01, by Claude | **Pass**: 11 checks each (scratchpad `me3/run.sh`), typing through DevTools into the Mod Editor's page; ME2's checks pass again after the data moved to `apidata.mjs` (29 plain, 23 mock on both hosts) |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.4, pack 0.3.0 | **Pass**: all 8 steps. **ME3 is done** |

## Mod Editor: ME2 API Docs (pack 0.2.0)

The Mod Editor for REDnode pack's second phase (docs/mod-editor.md, "ME2: built"): the **API Docs** window, searching the `rednode` package and the game's API, and **F1** in the Mod Editor. Steps: [docs/mod-editor.md, "ME2 test"](mod-editor.md#me2-test) (8 steps). Needs REDnode 0.80.0 or later and the pack's `mod-editor` and `api-docs` apps copied into the game's apps folder.

| Run | Result |
|---|---|
| Plain Node, 2026-12-01, by Claude | **Pass**: 28 checks of the service (scratchpad `me2/plain.mjs`) |
| Mock game, dev host and packaged 0.83.0 host, 2026-12-01, by Claude | **Pass**: 22 checks each (scratchpad `me2/run.sh`); the packaged host's service read the game's types from its `resources/gameapi` in 63 ms |
| In the game, Windows laptop, 2026-12-01, REDnode 0.83.0, pack 0.2.0 then 0.2.1 | **Pass**: all 8 steps, F1 included. Found at step 7: `gamedataQuality` listed 15 "methods" with undefined names (an enum's values put in its member list); Mod Editor 0.2.1 lists only its values, and the retest passed |

## Mod Editor: ME1 (0.80.0)

The Mod Editor for REDnode pack's first phase (docs/mod-editor.md, "ME1: built"): the Mod Manager's **Edit**, the copy of an installed mod to `Documents\REDnode\Mods`, editing with errors as you type, Save to run, Debug, New mod. Steps: [docs/mod-editor.md, "ME1 test"](mod-editor.md#me1-test) (9 steps). Needs REDnode 0.80.0 deployed and the pack's `mod-editor` app copied into the game's apps folder.

| Run | Result |
|---|---|
| Mock game, dev host, 2026-11-30, by Claude | **Pass**: 24 checks (scratchpad `me1/run.sh`) |
| In the game, laptop, 2026-11-30, REDnode 0.80.0, Mod Editor 0.1.0 | **Pass**: all 9 steps. Step 8 was first run with the Mod Manager's Debug switch, which only turns Debug on (the debugger then opens from its **In the game**); with the Mod Editor's own **Debug** the debugger opened by itself. The step now names the Mod Editor's button |
| In the game, dev PC, 2026-11-30, REDnode 0.81.0, Mod Editor 0.1.1 to 0.1.3 | **Pass**: **Debug** on Hello mod opened its debugger beside it (0.1.1's wait). Found on the way and fixed: with the admin permission not yet allowed the mod list was empty and the reason only in the log strip (0.1.2 says it in the middle too); the empty text lost its spaces round the bold words (a flex box; 0.1.2); the editor and log did not shrink with the window (grid tracks of `1fr`; 0.1.3 uses `minmax(0, 1fr)`), checked with `window_image` at about 1030 px wide |

## The launcher closes, the Mod Manager's search (0.77.0)

Asked for by the owner on 2026-11-28. A click on a package's name in the launcher closes the launcher and clears its filter. A package switched on from the launcher or the Mod Manager takes the keyboard when its first window opens (the host sends `window.front`, `takeKeysOnOpen` in main.js; a new window never took it before), and the Mod Manager focuses its search box when it starts.

Steps (the Mod Manager switched off first, in the launcher):

1. F10. Open the launcher, type part of an app's name in its filter (one switched off), and click its name: the app opens, the launcher closes.
2. Open the launcher again: its filter is empty and the pinned list shows.
3. Press **Open** beside the filter: the Mod Manager opens. Type at once, without clicking: the letters go into its search box and the list narrows.
4. Click a name for an app that is already on (its window showing): the launcher closes, with a note "Already showing".
5. Close the Mod Manager with ✕, then switch it on again with its launcher toggle: typing at once searches again.

| Run | Result |
|---|---|
| In the game, laptop, 2026-11-30, REDnode 0.80.0 | **Pass**: all 5 steps |

## Hide on a click in the game (0.69.0)

The launcher's switch that makes a click outside REDnode's windows hide the whole overlay, not leave windows pinned to the HUD. Steps: [docs/overlay.md, "Hide on a click in the game (0.69.0)"](overlay.md#hide-on-a-click-in-the-game-0690).

| Run | Result |
|---|---|
| Dev and packaged host, stand-in plugin, 2026-11-21, 0.69.0, by Claude | **Pass**: 11 checks (scratchpad `clickaway/run.sh`): off by default and shown off in the launcher, the host sends `overlay.clickAway` with `hide: false` at hello, on sends `hide: true` at once and is kept in settings.json, a new hello sends it again, the same value again sends nothing, off sends `hide: false`. The plugin's unit test checks that a click on empty screen goes to hidden with it and to passive without it |
| Game 2.5, dev PC, 2026-11-21, REDnode 0.69.0 | **Pass**: all six steps. The host logged the switch on at 21:03:16; after the restart the plugin was told at start that a click hides the overlay (step 6), and a click went from interactive straight to hidden (21:05:10), F10 then passive. No errors in the plugin, host or script logs. The first launch that evening crashed before REDnode loaded: a Vortex collection had deployed the game 2.31 builds of RED4ext, ArchiveXL, Codeware and TweakXL over EDGEdeck's, and its purge put back REDnode 0.68.1 from a `.vortex_backup`; redeployed with EDGEdeck and deploy-native.ps1 |

## App keys (0.67.0, 0.67.1)

A key the player gives an app (its title bar's **Key binding…**, or the Mod Manager): it shows only that app with the cursor, and hides it again; keys the game uses are refused. Steps and what each should show: [docs/overlay.md, "App keys: test"](overlay.md#app-keys-test).

| Run | Result |
|---|---|
| Dev host, stand-in plugin, 2026-11-17, by Claude | **Pass**: 24 checks (scratchpad `akey/run.sh`): show and hide from passive, interactive and hidden mode, F10 ending the one-app view, a key no app has, the Key binding window refusing Ctrl+B and keeping F8, no app key firing while it listens. The plugin's watch needs the game |
| In game, dev PC, 2026-11-17, 0.67.0 | **Failed at step 4**: F8 hid EDGEbuilder's whole page, so its gizmo went and the mouse went to the game (V turned; right-drag look in edit mode did nothing). EDGEbuilder is one full-screen page, its viewport and its panel in one window. Steps 2 and 3 passed (Ctrl+B refused, F8 kept). Fixed in 0.67.1: a page that fills the screen keeps its page and the cursor, and the key hides only its `rn-window`s (the owner chose to keep the cursor) |
| Dev host, stand-in plugin, 2026-11-17, 0.67.1, by Claude | **Pass**: 32 checks, the 24 above plus a full-screen test app: its key shows only it, then hides only its panels with the page and cursor kept, shows them again, and F10 brings everything back |
| In game, dev PC, 2026-11-18, 0.67.1 | **Pass**, every step: F8 hid only EDGEbuilder's panel, its gizmo moved the object and right-drag turned its camera with nothing reaching the game; F10 as before; the one-app view with solo ended (End beside the launcher tab); the Mod Manager on F7, then F6, hid whole and gave the game its input; both keys removed |

## The pause menu and the launcher's filter (0.67.2)

**Hide in the pause menu** (the launcher's switch, on by default; F10 still works in the pause menu) and the launcher's filter taking the keyboard. Steps and what each should show: [docs/overlay.md, "The pause menu and the launcher's filter: test"](overlay.md#the-pause-menu-and-the-launchers-filter-test-0672).

| Run | Result |
|---|---|
| Script check and stand-in plugin, 2026-11-18, 0.67.2, by Claude | **Pass**: redscript-cli alone and beside Codeware, the game's scc.exe beside Codeware (scratchpad `scripts-check/check.ps1`); 36 stand-in checks (scratchpad `akey/run.sh`), dev and packaged host |
| In game, dev PC, 2026-11-18, 0.67.2 | **Failed at step 6**: steps 1 to 5 passed; the pause menu hid REDnode only every other time (a flag kept from the last open). Fixed in 0.67.3. Step 8, the launcher's filter taking the keyboard, passed |
| In game, dev PC, 2026-11-18, 0.67.3 | **Pass**, steps 1 to 7: every pause menu open hid REDnode (eight in a row in the host log, also after a click into the game), each close gave the mode back, the F10 case kept the player's choice ("stays as the player left it"), and the switch off left REDnode on screen |

## World node registry: S24 (#24)

REDnode's world node registry, ported from RED Hot Tools (REDnode 0.66.0): which sector and node a world object comes from, `world.pick`, `world.highlight`, `world.setVisible`, with the World nodes test app. Steps and what each should show: [docs/world.md, "S24 test"](world.md#s24-test).

| Run | Result |
|---|---|
| Dev host, mock game, 2026-11-15, by Claude | The host's path passes (scratchpad `n24/`: the calls, the per-package lists, the show-again and outline clean-up when the package stops); the registry needs the game |
| In the game, 2026-11-15, by the owner, dev PC, REDnode 0.66.0 | **Fail** at step 2: the game crashed on loading a save. REDnode's buffer check read a 2.31 offset that is a small number on 2.5, and its `__try` did not catch the fault (the game's crash handler comes first). The 2.5 layout read from the crash dump and the exe; 0.66.1 finds it at run time and checks memory before reading. Details in [docs/world.md, "S24 first run"](world.md#s24-first-run-a-crash-and-the-25-layout-rednode-0660) |
| In the game, 2026-11-15, by the owner, dev PC, REDnode 0.66.1 to 0.66.7 | 0.66.1 to 0.66.6 found and fixed: slow loads (a memory check per setup), a crash on a GI space's field, the ray starting inside road and terrain boxes, LOD stand-ins, and decals with made-up boxes ranking first. **0.66.7: pass** for steps 1 to 4, 6 and 7: the bench picked first with its pin, outlined, hidden and shown again; a pick takes about 25 ms on the game thread. Step 5 not passed: the street lamp is an entity node, which picks cannot reach yet (N2). Details in [docs/world.md, "S24 test: results"](world.md#s24-test-results-rednode-0661-to-0667) |

## A written workspot (#46)

The Director spike (`packages/overlay/apps/director-spike`, REDnode 0.66.8, nothing in REDnode changed): two workspots written for one actor's clips through REDbridge and swapped in, played on two spawned people, jumps blended and instant, a root-motion clip left to run out, timed jumps, and the weather. Steps and what each should show: [docs/world.md, "A written workspot: test"](world.md#a-written-workspot-test).

| Run | Result |
|---|---|
| Outside the game, 2026-11-16, by Claude | The two workspots written from the game's own, read back and packed (scratchpad `s46/make.py`); the app starts in the mock host. The game run waits for A2's test |
| Laptop, 2026-11-16, by the owner, Director spike 0.1.0 | **Fail at step 5**: build, swap and play worked (a brief T pose at the start), but jumps were unreliable and the actors left the workspot 40 to 80 s after each play: each clip played once and the next followed, then the fast exit. Fixed in 0.2.0 (clips loop until a jump, a jump by entry id, Watch 30 s) |
| Laptop, 2026-11-16, by the owner, Director spike 0.2.0 | **Pass with open items**: clips hold until a jump; an `instant` jump blends smoothly at once (a non-instant one waits for the clip's end); timers on time and both actors in the same frame. Open: the quest clip stays in a T pose, a brief T pose at the first play, root motion moves nobody, and the full tree's own exits take over. Results in docs/world.md, "A written workspot: second run (0.2.0)" |
| Round 3, laptop, 2026-11-16, by the owner, Director spike 0.3.0 | **Answered**: the quest clip plays from the game's quest workspot (no T pose) and from REDbridge's copy of it (a brief T pose first), never from ours built on the arms-crossed one, which kept that one's animation setup hash (the lead); the first play of an unused workspot file shows a brief T pose, a second play none. Results in docs/world.md, "A written workspot: round 3 results" |
| Round 4, laptop, 2026-11-16, by the owner, Director spike 0.4.0 | **Answered**: a new animation setup hash (FNV-1a 64 of the set paths) makes the quest clip play, as does a matching one; the template's hash and 0 leave a T pose that stays. Preloading the workspot file does not remove the first play's brief T pose. Results in docs/world.md, "A written workspot: round 4 results" |
| The call, stand-in host and real REDbridge, 2026-11-16, by Claude | **Pass**: 18 checks of `world.writeWorkspot` (scratchpad `ws/check.mjs`). The game run: docs/world.md, "A written workspot: the call's test" (REDnode 0.66.9, Director spike 0.5.0) |
| Weather (#46), stand-in plugin and MCP, 2026-11-16, by Claude | **Pass**: 12 host checks and 6 MCP checks (scratchpad `wx/check`); the plugin's reader on the real 2.5 exe finds the setter and the flag. The game run: docs/world.md, "Weather (#46): test" (REDnode 0.66.10, Director spike 0.6.0) |
| In game, dev PC, 2026-11-18, 0.67.0 | **Partly passed**: steps 1 to 8 and 10 passed (rain at once with a smooth change over a couple of seconds; held through skipped time; fog; sunny at once; given back). Step 9 failed: the app's stop released the hold, but the rain stayed until the game's cycle would move on. docs/world.md, "Weather (#46): first run" |
| In game, dev PC, 2026-11-18, 0.67.2 | **Pass**, the retest of step 9: Give it back and the app's stop each blended back from rain to the cloudy sky from before, then gave it to the game's cycle. docs/world.md, "Weather given back: retest (0.67.2)" |
| Stand-in plugin, 2026-11-18, 0.67.2, by Claude | **Pass**: giving the weather back blends back to the weather from before (the cycle's, then released; a quest's, put back in its name) (scratchpad `wx/check`). Retest in game: docs/world.md, "Weather given back: retest (0.67.2)" |
| The call, laptop, 2026-11-16, by the owner, REDnode 0.66.9, Director spike 0.5.0 | **Pass**: written and swapped; after Play the quest clip and the others jump at once and loop. The first play's T pose comes once per person. Results in docs/world.md, "A written workspot: the call's test results" |

## Animations on a spawned character: A2 (#39)

`world.spawn({ workspot })`, `world.useWorkspot`, `world.stopWorkspot`, `world.workspotState` and the MCP tool `world_animate` (REDnode 0.66.8), with the Animation test 0.4.0's A2 section. Steps and what each should show: [docs/world.md, "A2 test"](world.md#a2-test).

| Run | Result |
|---|---|
| Dev host, mock game, 2026-11-15, by Claude | **Pass**: 7 package checks and 7 MCP checks through a client (scratchpad `a2/`) |
| Laptop, 2026-11-16, by the owner, REDnode 0.66.8 (update zip over 0.65.3), Animation test 0.4.0 | **Pass**: steps 1 to 8 as written (step 9, the MCP route, not run) |
| Dev PC, 2026-11-18, by the owner with Claude Code, REDnode 0.67.3 | **Pass**, step 9: `world_spawn` with a workspot, `world_animate` play, state and stop, and `world_remove`, each asked for first; the paramedic held the arms-crossed pose |

## Animations on a spawned character: A1 (#39)

The Animation test app (`packages/overlay/apps/anim-test`, through `api` and `world` only) plays a workspot on a person REDnode spawned: the prologue's Trauma Team medic idles and a gameplay pose as the control. Steps and what each should show: [docs/world.md, "A1 test"](world.md#a1-test).

| Run | Result |
|---|---|
| Dev host, mock game, 2026-11-15, by Claude | Starts and builds its window; the workspot calls need the game |
| In the game, 2026-11-15, by the owner, dev PC, REDnode 0.66.0, Animation test 0.1.0 to 0.3.0 | **Answered**: a workspot plays when the spawned person carries it and is the device (0.1.0's box, a bare entity, was refused); gameplay workspots loop and enter smoothly; the prologue's quest medic and soldier workspots play outside their scene but once (2.4 s), with a T pose at each start that keeping their clips loaded does not remove, and playing them again shows a hitch. Details in [docs/world.md, "A1 test: results"](world.md#a1-test-results) |

## Calls from mods (#22)

The player's say over which packages may call another package's tools (REDnode 0.66.0, Admin Tools 0.2.0): `"calls"` in a manifest, the Mod Manager's **Calls** section, the Tools Manager's **MODS** switch. Steps and what each should show: [docs/services.md, "Calls from mods test"](services.md#calls-from-mods-test).

| Run | Result |
|---|---|
| Dev host, mock game, 2026-11-15, by Claude, REDnode 0.66.0 | **Pass**: 15 calls over three runs (scratchpad `g22/run.sh`) and 19 checks of the two managers' data through DevTools (`g22/ui.mjs`); pictures of both managers looked right |
| In the game, 2026-11-15, by the owner, dev PC, REDnode 0.66.7, Tools Manager 0.2.0 from a development folder (`packs/admin-tools/apps`, since EDGEdeck's Admin Tools files are hardlinks) | **Pass**, every step as written. The Mod log has each refusal with its reason (not allowed for Counter panel, not listed in its "calls", switched off for mods, not allowed for Roles test as `counter.add`), `get` open, `add` working once allowed, `reset` working with the package switch on, and the grants `call:counter-service.add` and `call:counter.add` kept in settings.json across a restart. #22 closed |

## The controller (0.65.1)

Run on REDnode 0.65.2 or later. REDnode 0.65.0 reads Xbox pads through XInput; 0.65.1 adds Sony pads from their HID reports. Mods hear changes with `input.onGamepad` (`packages/rednode/src/input.ts`). The **Controller test** sample (`packages/overlay/apps/controller-test`) shows the state and logs each press to the Mod log. It only reads: the game still gets every button.

1. Open the game's pause menu (Esc), then the overlay (F10), so the buttons only move the menu's selection (keep A off Load Game and Exit). In the launcher, switch on **Controller test** (its **Allowed** switch too, if the Mod Manager shows one). Expected: its window, "No controller heard yet". The overlay stays open for the whole test: REDnode reads the pad whenever the game is in front.
2. Press any button on the pad. Expected: "Controller connected." at the top of the window, and the button in the list.
3. Press every button once: A, B, X, Y, both bumpers, both stick clicks, the four D-pad directions, Start (Menu) and Back (View). Expected: "Every button seen."
4. Squeeze each trigger slowly all the way, then let go. Expected: its bar climbs from 0 to 100 and back; "all the way in" and "let go" lines.
5. Hold two buttons at once (for example LB and A). Expected: "Held: lb + a".
6. Hold A and Alt+Tab out of the game, then press a few buttons in the other window. Expected: "Released a" as the game leaves the front, and nothing more until you come back.
7. Turn the pad off (hold the Xbox button) and on again. Expected: "Controller gone", then "Controller connected".

| Run | Result |
|---|---|
| In the game, 2026-11-15, by the owner, laptop, REDnode 0.65.2, Xbox pad | **Pass**, every step: connected, all 14 buttons, both triggers from 0 to 100 and back, two held together, released on Alt+Tab, gone and back with the pad turned off and on |

## EDGEmat and EDGEhack from npm (0.65.2)

Until 0.65.1 a build took EDGEhack's server from the EDGEhack repo beside this one, so a build on GitHub had none, and EDGEmat 0.3.1 ignored the shared REDbridge (#40). REDnode 0.65.2 pins both published servers in `packages/overlay/package.json`: EDGEhack 0.1.2 and EDGEmat 0.3.2. REDagent with an Anthropic key, and REDbridge (the Mod Manager's **Get REDbridge**), are needed.

1. Open the Tools Manager (Admin Tools) or ask REDagent which tools it has. Expected: `edgehack__hack_*` and `edgemat__mat_*` listed.
2. Ask REDagent: "Find the Overheat quickhack and describe its tiers." Expected: it calls `hack_find` and `hack_describe` with no ask, and lists six tiers.
3. Ask REDagent: "Which EDGEmat microblends look like scratches?" Expected: it calls `mat_microblends` with no ask and names a few (`paint_scratches` among them). The first EDGEmat call builds its library from the game, about 40 s.
4. In REDagent, press **Key**, then **Replace the key** (REDagent 0.4.4, REDnode 0.65.3). Expected: REDnode's Key request window says to paste a new Anthropic key in place of the saved one, with its last 4 characters and a **Replace** button. Press **Deny**: the saved key stays and REDagent still answers.
5. Quit. Expected in `red4ext/logs/rednode-overlay.log`: `edgehack 0.1.2 started`, `edgemat 0.3.2 started`, both `using REDnode's REDbridge`, and one `REDbridge ... starting`.

| Run | Result |
|---|---|
| Dev host, mock game, 2026-11-15, by Claude, REDnode 0.65.3 | **Pass**, 9 checks of `askShared`'s `replace` (scratchpad `keyrep/check.mjs`): a first ask saves a key, a plain ask answers it at once, `replace` asks again with the saved key's last 4 and Replace, refuses an empty box, saves the new key, and Deny keeps it |
| Packaged host, mock game, 2026-11-15, by Claude | **Pass**: EDGEhack's 8 checks and EDGEmat's 4 (14 tools listed, `mat_templates` 386 surfaces after a 40 s library build, `mat_microblends`), both on the shared REDbridge |
| In the game, 2026-11-15, by the owner, laptop, REDnode 0.65.2, REDagent 0.4.1 | **Pass**, steps 1 to 3 (before step 4 existed): EDGEmat 0.3.2 and EDGEhack 0.1.2 started in about 0.8 s, both `using REDnode's REDbridge`, one REDbridge 0.12.1 start (EDGEdeck's copy); `hack_find`, `hack_describe` (Overheat, 6 tiers; the catalog took 66 s on the laptop) and `mat_microblends`. The first question failed until REDagent's **Allowed** switch (the `mcp` permission) was on: a newly installed REDagent starts without it |
| In the game, 2026-11-15, by the owner, laptop, REDnode 0.65.3, REDagent 0.4.4 | **Pass**, every step as written: REDagent answered with the saved key, **Replace the key** opened the Key request window with the saved key's last 4 and Replace, and Deny kept the saved key |

## G3 Archive swaps on game 2.51 (0.92.1)

REDswap 1.1.0 swaps archives on game 2.51 again, from a static reading of 2.51's archive loader ([docs/world.md, "REDswap on 2.51"](world.md#redswap-on-251-static-reading-2026-12-11)). The first swaps on 2.51, so a crash is possible: save first. Sound archive swaps stay refused on 2.51.

Before: REDnode 0.92.1 and REDswap 1.1.0 deployed with the game closed. The test trousers are `Items.Pants_01_basic_01`, and their two versions are V1 (`E:\Gallery\Files\EDGEmat A\EDGEmatA.archive`) and V2 (`E:\Gallery\Files\EDGEmat B\EDGEmatA.archive`), with the same file list. Neither is installed in `archive\pc\mod` at the start. Claude makes the swaps with MCP `archives_reload`, which asks you in VS Code each time.

1. Start the game and load a save. In the REDnode Console, run `await game.player.addItem('Items.Pants_01_basic_01')`, then put the trousers on from the inventory and close it. Tell Claude.
2. Claude swaps V1 in (an archive not installed yet: added). Look: does V now wear the V1 trousers, with no crash?
3. Claude swaps V2 (replaces V1 in place). Look: does V show V2?
4. Open the inventory (I) and leave it open. Claude swaps V1 back. Look: do V and the inventory's preview both show V1?
5. Close the inventory. Claude swaps V2 again. Expected: V shows V2, no crash.
6. Quit to the desktop. Claude reads `redswap-*.log` (each swap's line, "Loaded 1 archive(s)"), the plugin log (no fault) and the host log, then removes `EDGEmatA.archive` from `archive\pc\mod` with your OK.

Expected: every swap answers with `via: "redswap"`, the archive in `done` ("added" at step 2, "replaced" after), no crash. If a swap answers but V keeps the old look, say so: that would mean 2.51 keeps an index of archives that REDswap does not refresh.

### G3: results (2026-12-11, dev PC)

**Passed, all 6 steps**: the first archive swaps on game 2.51. The owner wore the trousers and answered the looks; Claude made the four swaps with MCP `archives_reload`.

| Step | Swap | REDswap | What the owner saw |
|---|---|---|---|
| 2 | V1, added | 91 ms; 9 resources (1 dropped) | V in V1, the game running |
| 3 | V2, replaced | 86 ms; 7 left by the old archive (3 dropped) | V in V2 |
| 4 | V1 back, inventory open | 85 ms; 7 left (3 dropped) | V and the inventory's preview in V1 |
| 5 | V2, inventory closed | 82 ms; 7 left (3 dropped) | V in V2, no crash |

Every answer had `via: "redswap"` and no failure; REDnode refreshed V's six outfit slots and the preview after each. The fault watch counted 0 faults in each 15 s window, the game quit cleanly, and there was no crash report. So 2.51's new depot lists keep no index of archives that a swap leaves stale. The 7 left paths are real: V1 and V2 share only 2 of their 9 files (scratchpad `swap251/hashes.py`), so no other archive held them and none was loaded again.

## G2 REDnode on game 2.51 (0.92.0)

Built 2026-12-11: REDnode 0.92.0 and REDswap, the first builds for game 2.51, against the owner's RED4ext.SDK fork (branch `patch-2.51`), with 2.51's places for `world.bones`, the sound tables and the Sound Tracer ([docs/world.md, "Game 2.51: the static reading"](world.md#game-251-the-static-reading-2026-12-10-and-11)). Every address hash in the two DLLs is in 2.51's list but four that are looked up without stopping the game. The first in-game test on 2.51, before any other waiting test.

Before: the game at 2.51, with the owner's 2.51 fork builds of RED4ext, Codeware, ArchiveXL and TweakXL deployed from EDGEdeck, then REDnode 0.92.0 deployed with deploy-native.ps1. On 2.51 these are off by design and refuse with a reason, so they are not failures here: archive swaps (REDswap), sound archive swaps, and the world node registry (`world.pick` and the rest).

1. Start the game. At the main menu, F10: the launcher shows; its Settings drawer shows Version 0.92.0. The Mod Manager opens.
2. Load a save. Switch on **Vitals** and **Coords**: health and the position show and change as V moves.
3. Switch on **Ink Coords** and **Ink vitals**: the game draws them on its HUD. Open the inventory and close it: they hide with the HUD and come back.
4. **Quest test**: **Read**, then **Set +1**. **TweakDB test**: **Read**, then **Change**; switch it off.
5. **World objects test**: spawn a box and a person near V, then remove them.
6. **Bones test** (from the deploy's samples): **Spawn** (a person with the arms crossed appears beside V), **Read**, then **Remove**. Look: does Read list the person's bones with numbers, and no error? (V's own bones are read by Claude in step 9 with `world_bones`; the app reads a spawned person, not V.)
7. **Sound test**: **Chime left**, **Chime right**, **Stop all**. **Sound Tracer** (Sound Tools): start a trace, fire a weapon: rows come in.
8. **World pins**: in the Pins window, **Drop a pin here**: the pin shows over the world.
9. Tell Claude: it checks the MCP tools against the running game (`game_state`, `game_image`, `api_read`, `tweakdb`, `world_bones`) and that a swap and `world.pick` refuse with their reasons.
10. Quit to the desktop: no crash.

Expected: every step as written; in RED4ext's log REDnode and REDswap loaded (not "incompatible"); in the plugin log no `fault` and no `not found` for a pattern; no REDnode errors in `r6/logs/redscript_rCURRENT.log`.

### G2: results (2026-12-11, dev PC)

**Passed, all 10 steps.** The owner ran steps 1 to 8 and 10; Claude ran step 9 through MCP.

| What | Result |
|---|---|
| RED4ext (the owner's fork 1.31.1+patch-2.51.3) | Loaded REDnode 0.92.0 and REDswap 1.0.3 on game 2.51 (file version 3.0.88.65183) |
| Steps 1 to 8 | Passed (the owner): launcher and Mod Manager, Vitals and Coords, the ink HUD widgets, Quest and TweakDB tests, a spawn and its removal, the Bones test's read, the Sound test and the Sound Tracer, a dropped pin |
| Step 9 | `game_state`, `game_image` (3840 x 2160), `api_read`, `tweakdb` and `world_bones` answered; V's skeleton read live, 665 bones over six rigs, in 234 ms. `archives_reload` refused ("REDswap 1.0.3 cannot swap archives in this game"), and World nodes test's Start refused ("the world node registry is not available on this game version: the sector destructor is not in RED4ext's address list") |
| Step 10 | The game quit cleanly; the host logged "The game has exited"; no crash report |
| Plugin log | No fault, no pattern not found. Bones found at 2.51's places; the sound tables found in 172 ms; the Sound Tracer's hooks attached in 16 ms, 307 posts and 388 loads traced, none dropped |
| redscript | Every script compiled, REDnode's eight files included |

**Found on the way: a stale modded script cache.** The first start closed at RED4ext's script validation ("Missing native class 'RenderScriptInterface'"). The game compiles mods' scripts over its own copy of the base scripts in `r6/cache/modded/`, and that copy (`final.redscripts`, with `tweakdb.bin` and `tweakdb_ep1.bin`) was still game 2.5's from 2026-10-27: the patch to 2.51 replaced `r6/cache/final.redscripts` but not the copy. 2.5's copy names a class 2.51 removed. The owner copied the three 2.51 files from `r6/cache/` over the copies in `r6/cache/modded/`, and the next start passed. Not a REDnode fault; players moving a modded game from 2.5 to 2.51 may hit it too.

Step 6 was first written as a read of V's bones; the Bones test reads a person it spawns, so the step now says so, and V's bones are read in step 9.

## Get REDagent in the Mod Manager (0.91.0)

The Mod Manager lists REDagent while it is not installed, and **Get REDagent** installs it from its GitHub releases into REDnode's own folder, `%LOCALAPPDATA%\REDnode\apps\redagent`, outside the game. Mods that ask REDagent (the Ask mod sample) offer the same button. Design: [docs/overlay.md, "Get REDagent: built"](overlay.md#get-redagent-built-rednode-0910). Needs REDnode 0.91.0 and the network; it runs once the game runs on 2.51.

| # | Do | Should see |
|---|---|---|
| 1 | With the game closed, move the folder `red4ext\plugins\REDnode\apps\redagent` out of the game folder (keep it for step 8; skip this if it is not there). Start the game, load a save, press F10 and open the Mod Manager. **Look:** is REDagent listed, greyed, with NOT INSTALLED as its status? | Yes |
| 2 | Click REDagent's row | Its details: "App · v0.4.6 on GitHub · Edgemodders · not installed", its description, and under **Install** "REDagent is not installed.", the version and size, and a **Get REDagent** button |
| 3 | Press **Get REDagent** | Within a few seconds the row becomes REDagent's own (its status OPEN), and its window opens at the right. Its details say "REDagent 0.4.6 from REDnode's own folder" with **Remove**. The folder `%LOCALAPPDATA%\REDnode\apps\redagent` exists |
| 4 | In REDagent's window, go through its first start as its guide says (Get the Agent SDK if offered, your key), and in the Mod Manager switch on **Allowed** under its "REDnode's tools for AI agents" permission. Ask "what mods are running?" | It answers |
| 5 | In the Mod Manager, click **Ask mod**, switch it on, and switch on **Allowed** under its permission to ask REDagent. **Look:** do its details show no Get REDagent button now that REDagent is installed? | Yes; Ask mod's question gets an answer |
| 6 | Click REDagent, press **Remove** | REDagent's window closes, its row goes back to NOT INSTALLED, and the folder from step 3 is gone. Ask mod's details now show "REDagent is not installed." with **Get REDagent** under its permission |
| 7 | Press **Get REDagent** in Ask mod's details, then quit the game and start it again | It installs as in step 3; after the restart REDagent starts again from REDnode's own folder |
| 8 | Quit the game, put the folder from step 1 back into `red4ext\plugins\REDnode\apps`, start the game, open the Mod Manager and click REDagent | Its details name the game folder's copy, with no Remove, and say "The copy REDnode installed waits behind this one; this one wins." |
| 9 | Afterwards, if you want only the game folder's copy, delete `%LOCALAPPDATA%\REDnode\apps\redagent` by hand | |

| Run | Result |
|---|---|
| 2026-12-11, dev PC, REDnode 0.92.0 on game 2.51 | Passed, all 9 steps (the owner) |

## Drop where I click (0.90.0)

The Pins window's **Drop where I click** (REDnode 0.90.0): a yellow pin follows the mouse over the game and a click drops a pin there, in the set in use; Shift+click drops more; a right click, Esc or F10 stops. Steps and what each should show: [docs/world.md, "Drop where I click: test"](world.md#drop-where-i-click-test) (8 steps, two of them **Look:** steps).

| Run | Result |
|---|---|
| Not run yet | |

## A person speaks a line (#69)

The Speak spike (sample, not in the player zip): Angie, spawned in a written workspot, says one of her own lines through the game's dialog line event, beside a bark as the control; the line through a clip change and a walk, stopped part way and started at 1 s. It waits for game 2.51 support in RED4ext, redscript and Codeware. Steps and what each should show: [docs/world.md, "#69: test"](world.md#69-test).

| Run | Result |
|---|---|
| Stand-in `rednode`, by Claude, 2026-12-08 | **Pass**: 18 checks (scratchpad `s69/stand/check.mjs`) |
| 2026-12-11, dev PC, game 2.51, REDnode 0.92.1, Speak spike 0.1.0 then 0.1.1 | **Answered**: her own line plays from her, through a clip change and a walk, and stops part way; no lip sync, no subtitles, and the start at 1 s plays from the beginning. 0.1.0 wrote the workspot for the male rig (fixed in 0.1.1); the bark control cannot work on Angie (no voice tag). Details: docs/world.md, "#69 test: first run" |
| 2026-12-11 and 12, dev PC, game 2.51, Speak spike 0.3.0 to 0.4.0, scene spike builds 1 to 12 | **Pass** (round 3): a scene of our own casts REDnode's Angie by an entity tag and plays her line with voice, lips and subtitle. Details: docs/world.md, "#69 round 3: passed" |
| 2026-12-12, dev PC, game 2.51, Speak spike 0.4.1, scene spike thirteenth build swapped in live | **Pass**: a scene swapped through REDswap is read again (she says the new line, lips moving), and with no body idle in the scene a written workspot keeps her body (Jump to gesture plays while she speaks). Outside a scene no try gives lips, nor does a line sent while a scene holds her. Details: docs/world.md, "#69 round 3: passed" |

## World pins WP3: the Pins window (#43)

The Pins window (REDnode 0.64.0): every pin with its distance and **Go there**, **Drop a pin here**, the player's pin sets saved as `.pins.json` files, **Hide all**, **Click a pin to go there**, and `world.goTo` and `world.pinSet` from the Console. Steps and what each should show: [docs/world.md, "WP3 test"](world.md#wp3-test).

| Run | Result |
|---|---|
| 2026-11-14, REDnode 0.64.0, dev PC | **Pass**, steps 1 to 13 (the host log has the drops, Go there, the clicks, the session end and the sets shown again after a restart; step 11 on a second try). #43 closed. Details in [docs/world.md, "WP3 test: results"](world.md#wp3-test-results) |

## World pins WP2 (#43)

World pins with styles, scales and walls (REDnode 0.60.0): ten labelled boxes found again from 100 m and 1 km, through a wall, a pin on an entity, the `fit`, `world` and `screen` scales, package styles, and the pins hidden in menus, photo mode and the overlay's hidden mode. Steps and what each should show: [docs/world.md, "WP2 test"](world.md#wp2-test).

| Run | Result |
|---|---|
| 2026-11-10, REDnode 0.60.0, dev PC | **Pass**, steps 1 to 10. Costs in [docs/world.md, "WP2 test: results"](world.md#wp2-test-results) |

## World pins WP1 (#43)

The spike of world pins (REDnode 0.59.0): `world.pin` from the Console, the label on its post as the camera turns, the edge arrows, 100 pins, a pin from 300 m, a ray cast behind a wall, and the pins hidden in the pause menu and photo mode. Steps and what each should show: [docs/world.md, "WP1 test"](world.md#wp1-test).

| Run | Result |
|---|---|
| 2026-11-09, REDnode 0.59.0, dev PC | **Pass**, steps 1 to 9. Details in [docs/world.md, "WP1 test: results"](world.md#wp1-test-results). The game's own quit stalled again after the host had ended: a dump points at Discord's overlay (unverified) |

## A game started from VS Code (0.59.1)

Found on the laptop on 2026-11-10: F10 showed only REDnode's cursor, with no launcher or apps. EDGEdeck's Run game, with `"edgedeck.launch": "exe"`, starts `Cyberpunk2077.exe` from VS Code's extension host, which runs with `ELECTRON_RUN_AS_NODE=1`; the game passed it on to the overlay host, which ran as plain Node, refused its arguments and exited before writing `rednode-overlay.log`. Reproduced by starting the packaged host by hand with the variable set. REDnode 0.59.1's plugin starts the host without it (`HostEnvironment` in `native/src/overlay/host.cpp`). Requests filed for the launchers: EDGEdeck #12, REDcode #24.

Steps: start the game from VS Code (EDGEdeck's Run game with `edgedeck.launch` set to `exe`, or a VS Code terminal), press F10 at the main menu, quit. The plugin log should have `Overlay: the game was started with ELECTRON_RUN_AS_NODE set` then `Overlay: host connected`, and the launcher should show.

| Run | Result |
|---|---|
| 2026-11-10, REDnode 0.59.1, laptop | **Pass**: the line, `host connected`, the launcher and apps at F10; at the quit `the host was ended` and `Unloading` |

## The game's MCP port (0.57.1)

Found on 2026-11-04: another Claude session's sign-in opened the browser with a pairing code, but no Connect window showed in the game. The game's host log said `MCP server could not start on port 41820: listen EADDRINUSE`: a REDnode test host, started by an EDGEbuilder session the evening before and still running, held the port, so the sign-in reached it. Claude stopped that test host (pid 68180) with the owner's OK. REDnode 0.57.1 keeps 41820 for the game's host (any other host uses 41821), and the game's host tries again every 10 s while the port is taken, naming its holder in the log and the launcher.

Checked outside the game on 2026-11-04 (scratchpad `mcpport-check.cjs`, 9 checks): a port held by another program is named (`node.exe (pid N)`), the server waits without a second try at once, starts within 10 s once the port is free, answers there, and stops.

Test, with the next deploy:

0. Test timer: **Start**, and **Mark** after each step.
1. Before starting the game, hold port 41820 with something else: in a terminal, `node -e "require('http').createServer().listen(41820,'127.0.0.1')"` (leave it running).
2. Start the game. In the launcher's Settings, under **MCP server**, a line says REDnode is waiting for port 41820 and names `node.exe` with its pid.
3. Close the terminal's node (Ctrl+C). Within about 10 seconds the line goes, and the host log says `MCP server on http://127.0.0.1:41820/mcp, after waiting N s for the port`.
4. Reconnect Claude Code to REDnode (`/mcp`): the Connect window shows in the game with the code your browser shows. Allow it.

**Passed on 2026-11-05** (dev PC, REDnode 0.58.0), in a second run: in the first, the holder was not running when the game started, so the host took the port and there was rightly no line. The host log: `port 41820 is in use by another program`, `held by node.exe (pid 17544)`, `MCP server on http://127.0.0.1:41820/mcp, after waiting 70 s for the port`, then the sign-in `asks to connect (code AGB-2561)`, `the player allowed`, `is connected`.

## Game 2.5

### G1 REDnode on game 2.5

Built 2026-10-25: REDnode 0.38.0, the first build for game 2.5 (RED4ext.SDK at its 2.5 revision, the sound patterns checked on the 2.5 exe, the game API from a 2.5 dump). One pass over every part, on the laptop and then on the dev PC.

Before: the game at 2.5, with RED4ext 1.31.0, redscript 0.5.32, Codeware 1.21.0, TweakXL 1.12.0 and ArchiveXL 1.28.0 (Cyber Engine Tweaks 1.38.0 if wanted). No RED Hot Tools: it has no 2.5 build, so hot swaps are left out of this test. The sample apps are all in the deploy; the Sound Tools pack's apps are copied in beside them.

Already seen on 2026-10-25 (the dev PC's 2.5 dump run, base game): RED4ext 1.31.0 loaded REDnode 0.38.0, the host connected, Present was hooked on a 3840 x 2160 SDR swapchain, the main menu and the language were read.

1. Start the game. At the main menu, F10: the launcher shows; its Settings drawer shows Version 0.38.0. The Mod Manager opens.
2. Load a save. Switch on **Vitals** and **Coords**: health and the position show and change as V moves.
3. Switch on **Ink Coords** and **Ink vitals**: the game draws them on its HUD. Open the inventory and close it: they hide with the HUD and come back.
4. **Quest test**: **Read**, then **Set +1**: the watcher logs the change. **Tracked** reads the tracked quest entry.
5. **TweakDB test**: **Read**, then **Change**; switch it off: the change is undone.
6. **World test**: **Spawn box** near V, **Spin 10 s**, **Remove**.
7. **Sound test**: **Chime left**, **Chime right**, **Music (OGG)**, **Stop all**.
8. **Sound Tracer** (Sound Tools): start a trace, walk and fire a weapon: rows come in. ▶ on a row with recordings plays it; G posts it through the game.
9. **Sound Search** (Sound Tools): search `katana`, play a result. The names come from REDbridge (0.10.0, built for 2.31): if it cannot read 2.5's files, the search finds nothing, which is a REDbridge finding, not a REDnode failure.
10. **Counter service** and **Counter panel** on: **+1**, **Read**, **Wait 3 s**.
11. **Pointer lock test**: lock, move the mouse, Esc ends it.
12. Tell Claude: it checks the MCP tools against the running game (`game_state`, `game_image`, `api_read`, `tweakdb`, `gameapi_lookup`).
13. Load the save again: the Ink apps come back. Quit to the desktop: no crash.

Expected: every step as written; in the plugin log no `fault`, no `not found` for a pattern, and the Sound Tracer's hook attached; no REDnode errors in `r6/logs/redscript_rCURRENT.log`.

#### G1 results

**Pass** on the dev PC on 2026-10-25 (REDnode 0.38.0; game 2.5 at 3840 x 2160 SDR; RED4ext 1.31.0 with ArchiveXL 1.28.0, Codeware 1.21.0 and TweakXL 1.12.0; REDagent 0.3.1 installed). The player: "It all seemed to work". A mark for each step from 1 to 11.

| Part | What the logs showed |
|---|---|
| Load | The four plugins loaded; REDnode's four scripts compiled with no errors |
| Main menu | Read on (IsPreGame true) and off; the language read as en-us |
| Ink | Ink Coords (3 widgets) and Ink vitals (15) built on the HUD; 5 bindings at about 58 us a frame (2.2 ms in the first second, while the sources are found); after the reload of step 13 both rebuilt, 3 of 3 and 15 of 15 |
| Sound | The sound pak tables found in 93 ms; the Sound Tracer's hooks attached on 2.5 (PostEvent at `+0x1b30e90`, the sound lookup at `+0x78bde8`); 924 posts, 890 loads, none dropped |
| REDbridge | 0.10.0 (WolvenKit 9.1.0, built for 2.31) read 2.5's 57 archives and gave 17,586 event names, so Sound Search found results |
| MCP (step 12) | `game_state`, `perf` (68 fps; the overlay about 0.1 ms CPU and 0.03 ms GPU a frame), `game_image` (4K with the overlay), `api_read` (a system, then a TweakDB record's method), `tweakdb` (a record, 1,384 vehicle records) and `gameapi_lookup` (2.5's signatures) |
| Quit | The pump stopped, the audio output stopped, the host disconnected, REDnode unloaded; no fault log |

Errors seen, neither from 2.5:

- **World test** crashed at 11:54:59: Remove was pressed while Spin ran, and the next move read the removed box. World test 0.1.1 ends a spin when its box is removed.
- **Sound Tracer** and **Sound Search** logged `Cannot read properties of undefined (reading 'trim')` while typing. The browser's own `input` event from the box inside `rn-input` (and `rn-slider`) crossed the shadow root, so a page's `input` handler ran twice, once with no `detail`. The search still worked through the kit's event. The UI kit now stops the browser's event at the box.

#### G1 retest, 0.38.1: results

**Pass** on the dev PC on 2026-10-25 (REDnode 0.38.1, same setup), a mark for each step. Steps: the version in the launcher's Settings drawer; type `katana` in Sound Search letter by letter; start a Sound Tracer trace and type in its filter; World test: Spawn box, Spin 10 s, Remove during the spin; quit. The host logged no page errors; the World test logged `Spin stopped: the box was removed` and kept running; the game quit cleanly, with no fault log.


## Adding a test

When a phase's test runs for the first time, add it here: a row in the table, then its steps with the expected result, what it showed and what is open, with a link to its source section in the phase's page. Keep the steps runnable with the current build; when a later version changes a step, say so in the step.

## Vortex installs REDnode (0.62.4)

A second player's Vortex 2.10.1 could not deploy REDnode 0.59.1: `failed to link ... host\resources\app.asar ... Invalid package`. Vortex is an Electron app, and Electron's fs treats a path through an `.asar` file as an archive. REDnode 0.62.4 ships the host's code as a plain `host\resources\app` folder, with no `.asar`.

Steps (game closed; only REDnode enabled in Vortex, so nothing is deployed over EDGEdeck's files):

1. Move any REDnode and REDswap files Vortex did not install out of the game folder (to the Recycle Bin), keeping your own apps in `red4ext\plugins\REDnode\apps`.
2. Drag the player zip into Vortex, enable it and deploy. Expected: no "Invalid package" error.
3. Start the game, load a save, press F10. Expected: the launcher opens (the host runs from `host\resources\app`).
4. Quit, purge in Vortex, start the game again. Expected: no overlay; RED4ext's log loads neither REDnode nor REDswap.

| Run | Result |
|---|---|
| 2026-11-11, by the owner, dev PC, REDnode 0.62.4 + REDswap 1.0.3, Vortex | **Pass**, every step. RED4ext's log at 16:11 loaded REDnode 0.62.4 and REDswap 1.0.3, and at 16:12, after the purge, three plugins without them. The purge also took REDnode's own log files from `red4ext\logs` |

## Maps: Hong Kong on the game's map (MP1)

A spike for the maps research, with no part of REDnode in it: a test archive that puts Hong Kong's meshes on the game's own map entity, to see whether ordinary meshes draw there and which material suits buildings. What it holds and its eight steps: [maps.md](maps.md), "MP1: built" and "MP1 test". The archive (`HongKongMap.archive`, from the project `Projects\HongKongMap`) replaces Night City's map while it is installed: remove it after the run.

| Run | Result |
|---|---|
| 2026-11-28, by the owner, dev PC, game 2.5 | **Partly run** (steps 1, 2, 5 and 6, from a screenshot). The map opens and shows Hong Kong's terrain, roads and buildings, with nothing of Night City's model. The quarter on the flat pink material is too bright; the other two materials look alike. Night City's pins, outlines and district bar still show, as expected. Results: [maps.md](maps.md), "MP1 test: first run" |
| 2026-11-28, the owner's answers to the rest | **Pass.** The camera feels like Night City's map, nothing flickers, the cursor floats while panning (fine), no noticeable hitch on opening. MP1 is done |

## Maps: Hong Kong on a screen of its own (MP5)

Hong Kong opens from the hub's MAPS panel on a copy of the game's map screen, and Night City's map is its own again. It needs the **Hong Kong map** archive and the **Maps test** script, both installed through EDGEdeck. What it holds and its eight steps: [maps.md](maps.md), "MP5: a second screen, built" and "MP5 test".

| Run | Result |
|---|---|
| 2026-11-28, by the owner, dev PC, game 2.5 | **Pass**, all 8 steps: the HONG KONG button opens the map on Hong Kong with Night City's pins, outlines and district name gone, and Night City's own map is unchanged. Results: [maps.md](maps.md), "MP5 test: results" |

## Maps: districts on the Hong Kong map (MD1)

Six placeholder sectors on the Hong Kong map, each borrowing one of Night City's districts for the engine's hover test and outline, with the name swapped by a script. It needs the **Hong Kong map** mod (archive and script) and the **Maps test** script, through EDGEdeck. What it holds and its six steps: [maps.md](maps.md), "MD1: districts, built" and "MD1 test".

| Run | Result |
|---|---|
| 2026-11-28, by the owner, dev PC, game 2.5 | **Pass**, all 6 steps, with the owner's five districts (Central, Tsim Sha Tsui, Mong Kok, Sham Shui Po, Kowloon Walled City) as four-sided shapes: each is named in the location bar and outlined, with nothing of Night City's, and Night City's own map is unchanged. Results: [maps.md](maps.md), "MD1 test: results". Irregular shapes (MD2) looked good the same day, and the district icons (MD3) show but too big |

## Maps: a place V can stand in Hong Kong (MS1 a to c)

Can V be far out in the western sea, where a second city could go, and does the Hong Kong map's model stand there at full size? The **Map place spike** app (`packages/overlay/apps/map-place-spike`), through `api` and `world` only. What it does and its seven steps: [maps.md](maps.md), "MS1 a to c: built" and "MS1 a to c: test".

| Run | Result |
|---|---|
| 2026-11-28, by the owner, dev PC, app 0.1.0 | **Partly run** (steps 1 and 2): the game took V back after each Go, with and without the platform. V's positions were not logged, so why is not known. App 0.1.1 logs V's path and gives the platform a solid setup. Details: [maps.md](maps.md), "MS1 a to c: first run" |
| 2026-11-28, by the owner, dev PC, app 0.1.1 | **Partly run.** The log settles it: 11 km west V falls freely with no sea under them and the game returns V below about z -90 (a fall rescue, not a boundary); 7 km west V lands in the sea and swims. The run-time platform could not be built. A ground entity with a box collider is built for the next run. Details: [maps.md](maps.md), "MS1 a to c: second run" |
| 2026-11-28, by the owner, dev PC, app 0.2.0, archive through REDswap | **Partly passed.** V stands on the ground entity 11 km west, the city spawns at full size around V (red), V returns safely. But V stood under the city's ground (a flat slab at 5 m, terrain at 6 m and more), in fog a quest was holding. Ground rebuilt as 4,211 boxes following the terrain, weather set to sunny. Details: [maps.md](maps.md), "MS1 a to c: third run" |
| 2026-11-28, by the owner, dev PC, app 0.2.1 | **Pass.** V stands at street level in Hong Kong, 12 km west of Night City, on ground that follows the terrain in 100 m steps; the buildings are the right size; the ground holds, with an unseen wall at a step; Night City shows on the horizon; V returns safely. Details: [maps.md](maps.md), "MS1 a to c: fourth run, passed" |

## Maps: the map at the city's place, and a way in (MS1 e and f)

The Hong Kong map's model sits where the city stands in the world, 12 km west of Night City, with camera settings of its own; V's marker shows on it when V is there; and holding the fast travel key on its Star Ferry pin takes V in. It needs the **Hong Kong map** mod (archive, script and TweakXL settings), the **Maps test** script, and the **Map place spike** app 0.3.0. What it holds and its seven steps: [maps.md](maps.md), "MS1 e and f".

| Run | Result |
|---|---|
| 2026-11-28, by the owner, dev PC, `hong-kong-map-10` | **Partly run, two faults.** The screen opens on the city at its place in the world. With V in Night City the marker showed at the screen's right edge; a click on the Star Ferry pin did not travel (the build wanted a hold of the fast travel key). A script fix for both waits for a restart. Details: [maps.md](maps.md), "MS1 e and f: first run" |
| 2026-11-28, by the owner, dev PC, `hong-kong-map-11` | **Partly passed.** V's marker is gone from the Hong Kong map while V is in Night City, and a click on Star Ferry Pier takes V to Hong Kong at once. Faults: the map opens off the city's east side, and on arrival the quest's fog made everything white. Fixes built (the game's own open-on-a-place, and clear weather while V is in the city). Details: [maps.md](maps.md), "MS1 e and f: second run" |
| 2026-11-29, by the owner, dev PC, `hong-kong-map-12`, app 0.4.0 | **Pass with one fault.** The map opens on the city; a click on Star Ferry Pier takes V in; V's marker shows on Hong Kong's map with V there and is gone from Night City's; Back to Night City gives the weather back; Hong Kong shows on the horizon from Night City. Fault: the hub menu showed for a moment at the travel, and V arrived in bright haze, unable to move, until the hub was opened and closed by hand (the hub left half open, likely). A script fix (`hong-kong-map-13`, a second close) waits for a restart. Details: [maps.md](maps.md), "MS1 e and f: third run" |
| 2026-11-29, by the owner, dev PC, `hong-kong-map-15`, app 0.4.0 | **The arrival fault is fixed** (V arrives able to move, the city in view), and the district badges pass (size and colours). Left: the hub still shows for a moment before the teleport; Hong Kong's map opens off its east side with V in Hong Kong; Night City's map opens on its west edge with V in Hong Kong; a click on a Night City fast travel pin sets a waypoint (the game's own behaviour), so the map gives no way back. Script fixes (`hong-kong-map-16`) wait for a restart. Details: [maps.md](maps.md), "MS1 e and f: fourth run" |
| 2026-12-02, by the owner, dev PC, `hong-kong-map-16` then `-17` with `hong-kong-roads-3` | **Pass.** No hub flash on travelling in; Hong Kong's map opens on the Star Ferry Pier, zoomed out, with V in Night City, and on V's marker with V in Hong Kong; Night City's map opens on the city's middle with V in Hong Kong; a click on a Night City fast travel pin takes V back. Footsteps and hits sound right on the road (asphalt), sidewalks and ground (concrete). Details: [maps.md](maps.md), "Surfaces, and the map's opening" |

## Maps: one bended road in a Hong Kong sector (road spike R2)

A new sector with one of the game's bended road nodes: 123 m of a Night City road template (a straight run, a 90 degree turn, a straight run) at the Star Ferry landing, and one unbent piece as a control. It needs the **Hong Kong roads** mod (`hong-kong-roads`, through EDGEdeck) beside the Hong Kong map, and the **Map place spike** app with **Keep Hong Kong in the world** on. Its six steps: [maps.md](maps.md), "R2 test".

| Run | Result |
|---|---|
| 2026-12-02, by the owner, dev PC | **Pass with findings.** The game loads the sector, the road shows and bends as laid out. V stands about 0.3 m under the road's surface (the road has no collision; V walks on the unseen ground), and V fell through at a sidewalk (cause unverified). The control piece and the textures were not reported. Details: [maps.md](maps.md), "R2 test: results" |

## Maps: the road's collision (road spike R3)

Unseen box colliders along the test road's centre line, turned with the curve: one for the roadway and one per sidewalk for every metre, in an entity placed by the road's sector. It needs the **Hong Kong roads** mod (`hong-kong-roads-2`) and the same setup as R2. Its six steps: [maps.md](maps.md), "R3 test".

| Run | Result |
|---|---|
| 2026-12-02, by the owner, dev PC | **Pass.** V steps up the kerb, the road and sidewalks are solid through the turn, V drops off the edges to the ground, bullets hit. Seen: a pink wall at the end of the turn that V walks through (likely one of the map's own meshes, unverified). Raised: footstep sounds, which follow the collider's physical material; a build with asphalt and concrete is packed, not deployed. Details: [maps.md](maps.md), "R3 test: results" |

## Maps: real streets round the pier, filled automatically (road fill spike F1)

54 runs of real Tsim Sha Tsui streets within 600 m of the Star Ferry Pier (5.9 km, 487 road pieces), laid from OpenStreetMap centre lines with a Night City road template picked by lanes, and box colliders along each. It needs the **Hong Kong roads** mod (`hong-kong-roads`, deployed through EDGEdeck) and the Hong Kong map mod. Steps: [maps.md](maps.md), "F1 test". The pier itself has no road in this build: reach Salisbury Road with the Console, `await game.player.teleport({ x: -11073, y: -137, z: 41 })`.

| Run | Result |
|---|---|
| 2026-12-02, by the owner, dev PC, `hong-kong-roads-4` | **Failed** at step 3. The game starts and the save loads; on Salisbury Road there is a road under V, but further on the pieces break apart, do not line up, and a few float off to the side. That build wrote one bended road node per run (54); the game's own sectors hold one for every piece (likely cause, unverified). Also seen: V drops 8 m just west of the pier landing, at the edge of a ground cell (the stepped ground, not the roads) |
| `hong-kong-roads-5` (every piece in one road node), deployed 2026-12-04 | Run 2026-12-29 by EDGEweb: steps 1, 2, 3 and 6 as expected; step 4 not (a 7.5 m gap where roads meet end to end); step 5, heights at junctions, is the street-level ground (later, the owner's choice RN57). docs/maps.md, "F1: second run" |
| `hong-kong-roads-6` (the end-to-end junctions mended), 2026-12-31, EDGEweb's run (REDnode 0.107.1) | **Step 4 passed**: at the join near (-11040, -95) run 47 runs into run 15 with no gap, seen from both ends, and V stood on both. With steps 1, 2, 3 and 6 from the run before, **F1 is done**; step 5 goes with the street-level ground |

## Maps: pins on the Hong Kong map (MN1)

Three pins of Hong Kong's own (a fast travel point, a vendor, a quest marker), registered by script while its screen is open, with Night City's pins filtered out. It needs the **Hong Kong map** mod (archive and script) and the **Maps test** script, through EDGEdeck. What it holds and its eight steps: [maps.md](maps.md), "MN1: pins, built" and "MN1 test".

| Run | Result |
|---|---|
| 2026-11-28, by the owner, dev PC, first build | **Failed** at step 1: the game crashed as the Hong Kong screen opened. The dump points at `GetScriptData()` called on the game's own pins (likely, not proven). A second build that tells pins apart by id is deployed. Details: [maps.md](maps.md), "MN1 test: first run, a crash" |
| 2026-11-28, by the owner, dev PC, second build | **Pass with one fault.** No crash; the three pins show, follow zoom and filters, and give their own tooltips; nothing of Hong Kong's reaches Night City's world or map. Fault: Night City's hidden pins still showed tooltips under the cursor. Seen: the game's GPS lines run from V's real place along Night City's roads, so they are hidden again. A third build with both changes waits for a deploy. Details: [maps.md](maps.md), "MN1 test: second run" |
| 2026-12-31, EDGEweb's run (REDnode 0.107.1, the map as now deployed) | **The two checks left passed**: game_input's point on five places where Night City's pins lay gave no tooltip, while Hong Kong's own (Salisbury Road's fast travel pin, Lippo Centre's job pin) gave theirs; no GPS lines on the Hong Kong map, zoomed in and out, with Nocturne Op55N1 tracked (Night City's map shows its yellow line). **MN1 is done** |
