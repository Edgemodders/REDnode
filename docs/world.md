# World API

Status: **in use**, each phase passed in game: W1 spawning and moving (REDnode 0.15.0, 2026-10-13); W2 requirements and the shared REDbridge (0.17.0, 2026-10-14); W3 REDbridge for players (0.25.0, 2026-10-17); hot-loading archives, H0 to H1d (0.26.0 to 0.26.8, sound archives included); H2b, refreshing what V wears after a swap (0.26.20, 2026-10-22). Next: H2c, world objects (NPCs and props from EDGEbuilder's scenes), whose spike awaits its run. To use these, read [Overlay apps: Placing things in the world](overlay-apps.md#placing-things-in-the-world) and [Swapping archives in the running game](overlay-apps.md#swapping-archives-in-the-running-game). The phases answer requests from [EDGEbuilder](https://edgemodders.github.io/EDGEbuilder/design.html), the world builder, filed as [`request` issues](https://github.com/Edgemodders/REDnode/issues?q=is%3Aissue+label%3Arequest).

EDGEbuilder places objects in the running game: an empty entity spawned through Codeware, with a mesh, light or other component attached while it assembles. The `api` in the `rednode` package can call any game function and read properties ([Overlay apps: the game API](overlay-apps.md#the-game-api)), but it cannot yet build objects, write properties, pass resource references or hear an entity assemble.

## W1 World API

For EDGEbuilder's phase B1 (browse and drop) and B2 (position).

| Piece | Request | Plan |
|---|---|---|
| `api.$new(className, props?)` | [#1](https://github.com/Edgemodders/REDnode/issues/1) | The plugin builds any native object by class name and returns a game reference, like any object `api` returns. `props` sets properties first, with the same type checks function arguments get. A plain struct comes back as its value |
| `ref.$set(prop, value)` | [#1](https://github.com/Edgemodders/REDnode/issues/1) | Writes one property of a game object, type checked like `$get` reads |
| Resource references | [#3](https://github.com/Edgemodders/REDnode/issues/3) | Where a function or property expects a resource reference (`rRef`, `raRef`, `ResRef`), a path string (`"base/.../crate_a.mesh"`, hashed the way the game hashes depot paths) or a hash string is accepted. Reading one gives the hash; turning a hash back into a path needs an asset index, which REDbridge has |
| Entity callbacks | [#2](https://github.com/Edgemodders/REDnode/issues/2) | A small redscript part of REDnode, active only when Codeware (1.14 or later) is installed, turns Codeware's `Entity/Initialize` and `Entity/AfterAttach` (alias `Entity/Attached`) callbacks into REDnode events for the entities a mod watches (not every entity in the world, which would flood the pipe) |
| `api.spawn(...)` | [#2](https://github.com/Edgemodders/REDnode/issues/2) | A helper on top: spawns an entity through Codeware with a template, transform, appearance and components to attach, and resolves when it is attached. Hides the timing from every mod that places things |
| Per-frame budget | [#1](https://github.com/Edgemodders/REDnode/issues/1) | Measure `api` round trips per game frame in game. Add `api.$batch([...])` only if one call per frame is tight |

**Codeware, researched 2026-10-13** from its source at tag v1.20.5 (the latest) and its wiki. Codeware is MIT. The user's game has it installed.

| Fact | Source | Consequence for W1 |
|---|---|---|
| `GameInstance.GetCallbackSystem().RegisterCallback(eventName, target, function)` returns a handler with `AddTarget(...)`, `SetRunMode(...)`, `SetLifetime(...)`, `Unregister()` | `scripts/Callback/CallbackSystem.reds`, `CallbackSystemHandler.reds` | REDnode's redscript part registers from a `ScriptableSystem`, where callbacks stay registered until unregistered |
| Lifecycle order: `Entity/Extract`, `Entity/Assemble` (no entity ID yet), `Entity/Initialize` (ID assigned), `Entity/Reassemble`, `Entity/Attach` (may fire more than once), `Entity/AfterAttach`, `Entity/Detach`, `Entity/Uninitialize` | wiki "Game events"; `src/App/Callback/Controllers/` | |
| **`Entity/Attached` is deprecated:** it is now an alias of `Entity/AfterAttach` | `EntityAttachHook.hpp` | REDnode names the event `Entity/AfterAttach` and accepts `Entity/Attached` as an alias, since EDGEbuilder asked for that name |
| `Entity/Initialize` is dispatched before the entity gathers its components, so `Entity.AddComponent(component)` there is picked up. Codeware's wiki warns components must be added "at the right moment, for example, when entity is assembled" | `EntityRequestComponentsHook.hpp`; wiki "Components" | `api.spawn` attaches the components in `Entity/Initialize` |
| Targets by ID or tag match only once the entity has an ID, which it lacks at `Entity/Assemble` | `DynamicEntityTarget.Matches` | Watch with `EntityTarget.ID(...)` or `DynamicEntityTarget.Tag(...)` from `Entity/Initialize` on. **Unverified in game** |
| `GameInstance.GetDynamicEntitySystem().CreateEntity(spec) -> EntityID`; `DynamicEntitySpec` has `recordID` or `templatePath`, `appearanceName`, `position`, `orientation`, `tags`, `persistState`, `persistSpawn`, `alwaysSpawned`, `spawnInView`, `active`; `GetEntity(id)`, `IsSpawned(id)`, `DeleteEntity(id)` | `scripts/World/DynamicEntitySystem.reds`, `DynamicEntitySpec.reds` | `api.spawn` builds the spec from its options and tags its entities, so the callbacks target only REDnode's |
| `entMeshComponent` has `mesh` (`raRef<CMesh>`), `meshAppearance`, `visualScale`, plus Codeware's `LoadAppearance()` | `scripts/Base/Addons/MeshComponent.reds` | The resource reference support (#3) sets `mesh` from a path |
| Minimum versions: the handler API and targets 1.9.0, `Entity/AfterAttach` 1.14.0. The redscript module is `Codeware`; `Codeware.Require(version)` checks at run time | `git log` of the repo; `scripts/Facade.reds` | REDnode's redscript part needs Codeware 1.14 or later and compiles only when it is installed. The exact `@if(ModuleExists(...))` syntax is redscript's: **to confirm** |
| No Codeware example spawns an entity with a mesh component attached; the nearest adds a mesh to the player | wiki "Components", "Spawning dynamic entities" | Spawn, attach in `Entity/Initialize`, and the mesh appearing is what the W1 test proves |

**Codeware stays optional** (agreed with the user on 2026-10-13). REDnode itself never needs it: `$new`, `$set` and resource references are plain REDnode plugin code. Only the entity events and `api.spawn` use Codeware. Their redscript part is compiled only when Codeware is installed; without it, those calls fail with a clear message ("needs Codeware 1.14 or later"), and a package that uses them says so with W2's `requires`. Rebuilding Codeware's entity hooks inside REDnode would duplicate a maintained MIT library and risk the two clashing in players' games.

**The test proves:** a mod spawns a crate in front of V, with its mesh set by path, moves it every frame without dropping frames, and removes it; the entity events arrive for it and only it.

### W1: built

| Piece | Where |
|---|---|
| `rtti.new`, `rtti.set` | `native/src/overlay/reflect.cpp`. An object made by `rtti.new` is held by its reference (references are otherwise weak) until released or a save loads |
| Resource references | `reflect.cpp`: a path is hashed with the SDK's `ResourcePath::HashSanitized`, the game's own clean-up and hash; an `rRef` starts loading when set. Scripts' `ResRef` (`redResourceReferenceScriptToken`) reads and writes as the reference itself |
| Codeware part | `native/scripts/REDnodeWorld.reds`, compiled only with Codeware (`@if(ModuleExists("Codeware"))`): a `ScriptableSystem` registers `Entity/Initialize`, `Entity/AfterAttach` and `Entity/Detach` for entities tagged `REDnode`, or watched by ID. `Spawn` gives each spawn its own tag too, which keys its components, so they are added in that entity's `Entity/Initialize` and no other. `Delete`, `Move` (Codeware's `Entity.SetWorldTransform`) and `Watch` |
| Events | A native `REDnode_EntityEvent(name, entityID, entityType)` queues them; the plugin sends them as game events with `entityId` and `entityType`. The entity itself is not sent: game events go to every mod and page, and references are counted per hand-out |
| Package | `api.$new`, `ref.$set`, and `world` (`packages/rednode/src/world.ts`) |
| Sample | `packages/overlay/apps/world-test` |
| Plugin | 0.15.0 |

Checked before the game: both scripts compile with the redscript compiler (v1.0.0-preview.22) against the game's own script bundle, with Codeware's scripts and without them; the check found and fixed two errors (`OnAttach` must be public, and `EntityID.GetHash` gives only 32 bits, so the event takes the `EntityID` itself). The package's `world.spawn`, `move`, `remove`, `$new` and `$set` pass a check against a fake game. The plugin builds and its unit tests pass. **Not checked before the game:** building objects, writing properties, resource references and the Codeware part, which only the game can run.

### W1 test

Use the **Test timer**: Start, then Mark after each step. At the time of this test the World test used World Builder's empty entity and box (`base\spawner\...`). Since REDnode 0.17.1 it uses only base-game assets ([#6](https://github.com/Edgemodders/REDnode/issues/6)): the bare `suitcase_small_placeholder.ent`, a textured cardboard box (`cardboard_box_a_closed.mesh`, since 0.18.1: the level-design kit's box rendered black) and the kit's marker mesh.

1. Close the game. Deploy REDnode. Start the game and load a save. Check `r6/logs/redscript_rCURRENT.log` compiled without errors (REDnode's scripts are in it). Mark.
2. F10, Mod Manager: switch **World test** on. Its window says "World API ready (Codeware found)". Mark.
3. Face an open spot and press **Spawn box**. A box appears about 3 metres in front of V; the window says how long it took, and the events `Entity/Initialize` and `Entity/AfterAttach` appear for it. Mark.
4. Press **Spin 10 s** and watch: the box circles for 5 seconds one move at a time, then 5 seconds ten at a time. The window shows the moves per second each way. Mark.
5. Press **Remove**: the box goes, and `Entity/Detach` appears. Mark.
6. Press **Next mesh**, then **Spawn box**: the base game's marker mesh this time. Remove it. Mark.
7. Quit the game. I read the moves per second against the plugin's frame rate in its perf lines, to answer EDGEbuilder's per-frame question.

### W1 results

**2026-10-13: passed.** REDnode 0.15.0, Codeware installed. The scripts compiled in the game. World test spawned World Builder's empty entity with a mesh component built by `api.$new` with its mesh set by path, in 254 to 257 ms from the click; the box appeared in front of V. `Entity/Initialize` and `Entity/AfterAttach` arrived for it, and only for it. `world.remove` removed it, and `Entity/Detach` arrived. The base game's marker mesh worked the same way.

| Measure | Result |
|---|---|
| Spawn to in the world | 254 to 257 ms |
| Moves, one after another (each awaited) | 30 a second at 30 fps: one call a frame, since a call's answer comes the frame after it runs |
| Moves, ten at a time | 302 a second at 30 fps: every call waiting when a frame starts runs in that frame. So `api.$batch` is not needed: send the calls without awaiting each one. The game thread takes at most 256 waiting calls a frame |
| Frame rate | 53 to 61 fps before and after, **30 fps during the 10 seconds of moves**. Unknown yet whether the moves cost it (a few ms can halve the rate under vsync) or something else: the plugin did not time game calls. **Added in 0.15.1:** the perf line gives game calls a second and their milliseconds a frame |

| Finding | Notes |
|---|---|
| World test's window did not show until Restart | The plugin drew at most 16 windows, and refused the 17th (World test's) with only a line in its own log; 17 were open with the samples, mods and built-in apps. **Fixed in 0.15.1:** up to 64 windows, and a refused window is reported in the host's log |

## W2 Packaging

| Piece | Request | Plan |
|---|---|---|
| `requires` in the manifest | [#5](https://github.com/Edgemodders/REDnode/issues/5) | `"requires": { "codeware": ">=1.16", "archivexl": ">=1.23" }`. The host checks the RED4ext plugins and redscript modules installed in the game; the Mod Manager shows what is missing next to the package, and the package can read the result |
| `kernel.bridge()` | [#4](https://github.com/Edgemodders/REDnode/issues/4) | How to reach a running REDbridge, behind a `bridge` permission the player grants, like `kernel.mcp()`. The host finds the copy EDGEdeck or REDcode already fetched and starts it on demand. REDbridge stays its own GPL-3.0 program, reached over JSON-RPC |

**The test proves:** a package that requires something missing says so in the Mod Manager, and a package with the `bridge` permission lists the game's archives through REDbridge.

### W2: built

REDnode 0.17.0. How to use both: [Requirements](overlay-apps.md#requirements) and [The game's files through REDbridge](overlay-apps.md#the-games-files-through-redbridge).

| Piece | Where |
|---|---|
| Game folder scan | `packages/overlay/gamefiles.js`: RED4ext plugins with their DLL file versions (read from the version resource, three parts; the fourth is a build number some plugins fill with a date that overflows), redscript modules, CET mods, and RED4ext, CET and redscript. Rescanned at most every 30 seconds. The host finds the game folder from its own place (`<game>/red4ext/plugins/REDnode/host`), or `--game` |
| `requires` | Checked in the manifest (a bad range is a manifest error). The Mod Manager: **NEEDS** next to the name, the list under **Requires**, and the Errors filter. The launcher: a "Needs ..." line. A Node mod's log: a line at each start. The MCP `apps` tool: each package's `requires`. `kernel.requirements()` in the `rednode` package |
| REDbridge | `packages/overlay/redbridge.js`: finds `REDbridge.exe` (`REDBRIDGE_EXE`, then the newest copy in EDGEdeck's or REDcode's storage in VS Code, VS Code Insiders, VSCodium, EDGEkit or Cursor), starts it with `--game` on the first call, and speaks Content-Length framed JSON-RPC on its stdio. One process for every package; it stops after 10 minutes without calls, and exits by itself if the host dies (its stdin closes). `DOTNET_ROOT` is set for it only when .NET 10 is per-user |
| `kernel.bridge()` | The `bridge` permission. `kernel.bridge()` resolves with `{ version, source, call(method, params) }`, or rejects with why (not allowed, or not installed and how to get it). The Mod Manager shows where REDbridge was found |
| Sample | `apps/packaging-test`: requires Codeware, ArchiveXL and `not-a-real-mod`; lists and searches the archives |

Tested in the mock game, with the real game folder: Codeware 1.20.3 and ArchiveXL 1.27.3 found, `not-a-real-mod` missing, shown in the table, details, the mod's window and its log. After **Allowed**, the first call started REDbridge 0.5.1 from REDdeck's copy, which loaded 57 archives and 583,798 files in 2.8 seconds; a search found 7 files. No REDbridge was left running after the host closed. **Unverified:** REDbridge reading the archives while the game runs.

### W2 test

Use the **Test timer**: Start, then Mark after each step.

1. Close the game. Deploy REDnode. Start the game and load a save. Mark.
2. F10. In the Mod Manager, find **Packaging test** (it is new, so use the **New** filter or search). It shows **NEEDS**. Select it: under **Requires**, Codeware and ArchiveXL have a tick with their versions and `not-a-real-mod` is crossed out. The **Errors** filter lists it too. Mark.
3. Switch it on. Its window lists the same three lines. Mark.
4. In its details, under **Permissions**, the line says where REDbridge was found. Switch **Allowed** on. Mark.
5. In the Packaging test window, press **Archives**: after a few seconds it says 57 archives and about 584,000 files. Press **Search**: it lists files named `player_ma_tpp`. Mark.
6. Check the theme change from 0.16.1: in the launcher pick **EDGE**, then open a window debugger (Developer mode's bug button): its title bar is yellow. Switch back to the theme you like. Mark.
7. Quit the game.

### W2 results

**Result, 2026-10-14: passed.** REDnode 0.17.0. Every step worked, the 0.16.1 theme check included.

| Check | What the logs show |
|---|---|
| `requires` | The Packaging test showed NEEDS, with Codeware and ArchiveXL ticked and `not-a-real-mod` missing; its log line said so at each start |
| `kernel.bridge()` | REDnode picked the newest copy it found, REDdeck's REDbridge 0.6.0, and started it with the game folder: 57 archives and 583,798 files loaded in 3.0 seconds **while the game ran**, which W2 had marked unverified. The Packaging test listed them twice and found 7 `player_ma_tpp` files |

| Finding | Change |
|---|---|
| ArchiveXL counted as installed, "version unknown", though its folder held only logs and Vortex's marker after a purge ([#9](https://github.com/Edgemodders/REDnode/issues/9), found by the EDGEbuilder session) | REDnode 0.17.1: a RED4ext plugin counts only when its folder holds a DLL; RED4ext's own log confirms it loads nothing else (after the purge it loaded exactly the two folders with a DLL, Codeware and REDnode). A folder without one is "not installed", with a note that it is left over from an uninstall |
| Plugins whose DLL has no version resource (REDnode's own, audioware, RedData) read "version unknown" | REDnode 0.17.1: the version each plugin reported to RED4ext, from RED4ext's newest log, while the DLL is unchanged since |

Also in REDnode 0.17.1, from EDGEbuilder's requests: the World test sample uses only base-game assets ([#6](https://github.com/Edgemodders/REDnode/issues/6)), and a saved window position applies only while the window keeps the size it was saved with ([#8](https://github.com/Edgemodders/REDnode/issues/8)). Positions saved before 0.17.1 have no size and are ignored once.


## W3 REDbridge for players

Agreed with the user on 2026-10-17, as REDnode 0.25.0, right after the Polish and EDGEdeck test (0.24.4). Today REDnode only finds a REDbridge that EDGEdeck or REDcode fetched in VS Code, so a player without VS Code who installs a mod that uses `kernel.bridge()` gets "not installed" and no way forward. W3 lets REDnode fetch REDbridge itself, with the player's OK, from inside the game.

| Piece | Plan |
|---|---|
| **Get REDbridge** in the Mod Manager | Where a package needs REDbridge and none is found, a button replaces the red error. It says what it does before anything happens: "Downloads REDbridge 0.10.0 (58 MB) from GitHub, and the .NET 10 runtime if it is missing. No admin rights." Then a progress bar, and the package's line turns to "REDbridge 0.10.0 from REDnode" |
| Download | The latest release of Edgemodders/REDbridge, asset `REDbridge-<version>-win-x64.zip`, into `%LOCALAPPDATA%\REDnode\bridge\<tag>\`. Checked against the SHA-256 GitHub gives for the asset before it is unpacked; a mismatch deletes it and says so |
| .NET 10 | Only when no .NET 10 runtime is found: Microsoft's `dotnet-install.ps1`, runtime only, for this Windows user, the way EDGEdeck does it. Never machine-wide, and never a user-level `DOTNET_ROOT` (it broke Vortex's .NET check for EDGEdeck); the host already sets `DOTNET_ROOT` for the REDbridge process alone |
| Lookup | `findRedbridge` adds REDnode's own folder after the setting and `REDBRIDGE_EXE`, beside EDGEdeck's and REDcode's copies; the newest version still wins. The source reads `REDnode` |
| Updates | When REDbridge starts, the host asks GitHub once a session for a newer release; the Mod Manager offers **Update REDbridge**. Never automatic |
| `requires` | `"requires": { "redbridge": ">=0.10" }` in a manifest, checked like the game's plugins, so the Mod Manager shows the need, and the button, before the mod runs. `kernel.requirements()` reports it |
| MCP and messages | The "not installed" messages point to the Mod Manager's button first, EDGEdeck and REDcode second. The MCP `apps` tool shows where REDbridge is |

Not in W3: REDbridge in the REDnode zip (58 MB more, plus .NET, for players who never use it), and REDbridge as its own Nexus mod (it would still need .NET from elsewhere; maybe later, for Vortex users).

**The test proves:** on a Windows user with no REDbridge and no .NET 10, a package that needs REDbridge shows the button; one click fetches both, and the package lists the game's archives. The test needs a second Windows user, or the dev PC's EDGEdeck and REDcode copies moved aside and .NET 10 hidden, to start from nothing.

### W3: built

REDnode 0.25.0, built on 2026-10-17. Also in it: the launcher's **Tooltips** switch (on by default; off, the UI kit draws no `title` tooltips in any window), asked for by the user after the Polish test.

| Part | Where |
|---|---|
| Download, SHA-256 check, unpacking (Windows' `tar.exe`, else `Expand-Archive`), .NET 10 per user with `dotnet-install.ps1`, removing REDnode's older copies | `packages/overlay/bridge-install.js` |
| Lookup: REDnode's own copies with the others, newest wins, a tie goes to REDnode's; .NET checked before REDbridge starts; `dotnet` in the status | `packages/overlay/redbridge.js` |
| The job (one at a time, its steps and bytes sent to the Mod Manager four times a second at most), the update offer, `redbridge` as an installed `requires` entry, the messages | `packages/overlay/main.js` |
| **Get REDbridge**, the progress bar, **Try again**, **Update REDbridge to ...**, under the package's REQUIRES when it names REDbridge, else under its bridge permission | `packages/overlay/manager/app.js` |
| The Packaging test sample asks for `"redbridge": ">=0.10"` (sample 0.2.0) | `packages/overlay/apps/packaging-test` |

GitHub is asked for the newest release only: when a package needs REDbridge and none is found (once a session, so the button names the version and size), when the player presses the button, and once a session after the first REDbridge call (for **Update**).

**The clean test switch:** `"bridgeTest": "clean"` in the host's `settings.json` (`%APPDATA%\@rednode\overlay`), set by hand. The lookup then sees only REDnode's own copy and the .NET check only a per-user runtime, as on a PC without VS Code or .NET. Remove it after the test.

Checked before the game:

| Check | Result |
|---|---|
| The install, with `LOCALAPPDATA` pointed at an empty folder | GitHub's v0.10.0 (58 MB) downloaded, matched its SHA-256 and unpacked; a wrong SHA-256 was refused and the file deleted; .NET 10 installed per user with no admin rights; REDbridge started from REDnode's copy on that runtime and listed the game's 583,798 files |
| The Mod Manager in the mock game, clean, from nothing | REQUIRES showed `redbridge >=0.10` missing, the text "REDbridge 0.10.0 (58 MB)" and **Get REDbridge**; pressed, it showed each step and a progress bar, and 8 s later `✓ REDbridge >=0.10 · 0.10.0 installed` and "REDbridge 0.10.0 from REDnode" |
| The launcher in the mock game | The **Tooltips** switch, on |
| The packaged host (the build the game starts), in the mock game with the game's arguments | The same Get REDbridge run, 8 s; this check found `bridge-install.js` missing from the packager's file list (`tools/overlay/package-host.mjs`), fixed before the commit |
| **Update REDbridge** | **Unverified**: it needs an older copy and a newer release |

### W3: test

Before the game: REDnode 0.25.0 deployed, and `"bridgeTest": "clean"` in the host's settings. On a PC without .NET 10 for this user, step 2 really installs it into `%LOCALAPPDATA%\Microsoft\dotnet` (about 70 MB) and REDbridge into `%LOCALAPPDATA%\REDnode\bridge`.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load a save, press F10, and start the timer. In the Mod Manager, select **Packaging test**. Under REQUIRES: ✕ `redbridge >=0.10` not installed, "REDbridge is not installed", a line naming REDbridge 0.10.0 (58 MB), and **Get REDbridge**. Mark.
2. Press **Get REDbridge**. The steps show: downloading with a bar, then .NET 10. Within a minute: ✓ `redbridge >=0.10 · 0.10.0 installed` and "REDbridge 0.10.0 from REDnode". Mark.
3. Switch the Packaging test off and on again in the Mod Manager. Its window lists the game's archives. Mark.
4. In the launcher, switch **Tooltips** off and hover a title-bar icon: no tooltip. Switch it on again and hover: the tooltip shows. Mark.
5. Quit the game.

The host log should have `REDbridge: the newest release is 0.10.0`, `matches GitHub's SHA-256`, `installing the .NET 10 runtime`, `ready, 0.10.0 from REDnode`, `REDbridge 0.10.0 starting from REDnode`, and `Tooltips: off`, `Tooltips: on`.

**First run, 2026-10-17: steps 1 and 2 passed; 3 and 4 not proven.** REDnode 0.25.0, with the timer, marks matching the steps. The Mod Manager showed the missing REDbridge and the button; pressed, the host logged the release, the SHA-256 match, the .NET 10 install into `%LOCALAPPDATA%\Microsoft\dotnet` and `ready, 0.10.0 from REDnode` within 7 s, and the Packaging test then read `OK REDbridge >=0.10 0.10.0`. But:

| Step | What the logs showed |
|---|---|
| 3. The archives | REDbridge never started: the sample only starts it on its **Archives** button, which the step did not say to press |
| 4. Tooltips | `Tooltips: off` was logged, `Tooltips: on` was not, and the setting stayed off. Off and on again both worked in the mock game |
| The sample's window | One missing requirement painted every line red, the OK ones too. Packaging test 0.2.1 shows the OK lines in the normal colour |

### W3: retest

REDnode 0.25.0 with Packaging test 0.2.1, still with `"bridgeTest": "clean"`. Tooltips are off from the first run.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load a save, press F10, and start the timer. The Packaging test window: the OK lines in the normal colour, only `MISSING not-a-real-mod` in red. Mark.
2. Press **Archives** in the Packaging test window. Within a few seconds it reads "REDbridge 0.10.0 from REDnode" and lists the archives. Mark.
3. Hover a title-bar icon: no tooltip (they are off). In the launcher, switch **Tooltips** on, then hover the icon again: the tooltip shows. Mark.
4. Quit the game.

The host log should have `REDbridge 0.10.0 starting from REDnode` and `Tooltips: on`.

**Result, 2026-10-17: passed.** All steps, marks matching. The host started `REDbridge 0.10.0 starting from REDnode` from `%LOCALAPPDATA%\REDnode\bridge\v0.10.0` on the per-user .NET 10; it loaded 57 archives and 583,798 files in 3.6 s, and the sample logged `REDbridge: 57 archives, 583798 files`. `Tooltips: on` was logged and saved. With the first run, **W3 passed**. The test switch was then removed from the settings; the normal lookup picks REDnode's copy (a tie in version with EDGEdeck's 0.10.0 goes to REDnode's). Still **unverified**: **Update REDbridge**, which needs a newer release than the copy in use.

## Hot-loading archives (#12)

Asked for by EDGEmat and EDGEfab ([#12](https://github.com/Edgemodders/REDnode/issues/12)): seeing a changed asset in the running game without a restart. Agreed with the user on 2026-10-17: try RED Hot Tools first; if it gives trouble, REDnode's own.

**RED Hot Tools** (psiberx, MIT; 1.3.0-rc.2 of 2026-07-12, last commit 2026-07-29; its README still names game 2.21) watches `archive/pc/hot`. When an `.archive`, `.xl` or `.yaml` file arrives there, it waits half a second for more, then on its own thread unloads only the archives of the same name (wherever they are mounted: `archive/pc/mod` or another mod folder; a new one goes to `archive/pc/mod`), moves the new files over them, loads them, drops the cached resources they hold (ink widget libraries are swapped in place), and calls `ArchiveXL.Reload()`. Its log is `red4ext/plugins/RedHotTools/RedHotTools-<date-time>.log`, ending each swap with `Archives reload completed.` (read from its source, `src/App/Archives/ArchiveLoader.cpp`). Its script class `RedHotTools` also has `ReloadArchives()`, `ReloadResources(paths)` and `HotInstall(path)` (a copy into the hot folder); its own CET menu leaves `ReloadArchives()` unused and relies on the folder, as WolvenKit's Hot Reload does.

| Phase | What |
|---|---|
| H0 Try it | RED Hot Tools 1.3.0-rc.2 in the dev game: it loads on 2.31, and an archive copied into `archive/pc/hot` reloads without trouble |
| H1 `archives.reload` | In the `rednode` package and as an MCP tool: copy the named archives into the hot folder, have RED Hot Tools swap them, return `{ reloaded, failed, via, ms }`. `requires` can name RED Hot Tools |
| H2 `world.refresh` | Respawn or re-apply the appearance of objects using a reloaded mesh or material, V's clothing included |
| Fallback | The same swap in REDnode's plugin, if H0 fails or RED Hot Tools stops being kept up |

Installed on the dev PC on 2026-10-17 from its GitHub release (`RedHotTools-1.3.0.zip`, SHA-256 checked): `red4ext/plugins/RedHotTools` and `bin/x64/plugins/cyber_engine_tweaks/mods/RedHotTools`. Deleting both removes it; it makes `archive/pc/hot`.

### H0 and Welcome: test

REDnode 0.25.1 deployed, with RED Hot Tools. Nothing to set by hand; the dev PC has never closed the Welcome window, so it opens.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game. At the main menu the Welcome window shows in the centre, with **Showing** lit and "Press F10 to use the mouse here". Press F10: **Using** lights up. Press **Got it**: it closes. Then load a save, switch on the Test timer, press **Start**, and **Mark**.
2. In the launcher's list, switch **Welcome** on: it opens again. Close it with its ✕. **Mark**.
3. Alt+Tab and tell me you are in the game. I copy `EDGEmat_M0_probe.archive` (EDGEmat's probe, 24 KB) unchanged from `archive/pc/mod` into `archive/pc/hot`; RED Hot Tools should swap it within a second. Go back to the game, play for half a minute, and **Mark**.
4. Quit the game.

Then: RED4ext's log should list RedHotTools as loaded, RED Hot Tools' log should have `Archives reload completed`, the host log `Welcome: closed`, and nothing should have crashed.

### H0 and Welcome: results

Run on 2026-10-18 on the user's laptop (the release zip of REDnode 0.25.1 with the Test timer added, RED Hot Tools installed there), not the dev PC: three starts. **Pass**, from what the user saw, the plugin logs of all three starts, the Mod log and the host log (`rednode-overlay.log` holds only the last start), and RED Hot Tools' logs of all three starts (sent the next day). RED4ext's log was not read.

| Start | What the logs show |
|---|---|
| 21:29, first run | The Welcome window opened at the main menu; F10 to interactive at 21:30:19; a press on it at 21:30:39 (**Got it**). No save was loaded: the main menu stayed on, so the timer's **Mark** 1 (00:02) and 2 (01:05) were made there, and step 2 reopened Welcome from the launcher (a new 600 x 500 window) and closed it. The game left the front at 21:31:52, the frame pump ran on at the main menu, and the plugin log ends at 21:36:04 with no "pump stopped". RED Hot Tools' log shows the swap of `TraumaTeamCutscenes.archive` starting at 21:36:07 and stopping after "Loading updated archives...": no "Resetting resource cache", no "Archives reload completed". The game died while loading that archive. A scene mod whose other parts were no longer installed, the user's own poor first pick |
| 21:45, retest | Steps renumbered (1 load and Start, 2 swap, 3 quit). A save loaded at 21:46:43; **Mark** 1 at 21:47:36; out of the game from 21:47:37 to 21:48:17 to copy a single archive known to work into `hot` (it left the folder). RED Hot Tools swapped `###_nim_material_override.archive` at 21:47:53, all steps through "Archives reload completed", in 113 ms, on its watcher's thread. A minute of play; **Mark** 2 at 21:49:26 and an extra **Mark** 3 at 21:49:29; "Game thread pump stopped" at 21:49:49, a clean quit. RED Hot Tools' warnings about `box_occluder.w2mesh` came at 21:47:11, before the swap, so the swap did not cause them |
| 21:52 | The main menu, then a clean quit at 21:53:08. Welcome did not open: the host opened the launcher and the timer only. No swap |

What it means:

- RED Hot Tools 1.3.0-rc.2 swaps an archive in a loaded save on game 2.31, and the game runs on and quits cleanly. H1 (`archives.reload`) can build on it.
- The Welcome window works as built: once, then only from the launcher.
- The first crash came during the swap itself, in RED Hot Tools' step that loads the new archive (its log stops there). The swap ran at the main menu, not in a save, with a mod missing its other parts. Unverified whether the main menu, the broken mod or both made it crash. H1 refuses swaps at the main menu, and its docs warn that a broken mod can crash the game at a swap even if it loaded at start.
- A good swap took 113 ms in RED Hot Tools. H1 calls it on the game thread, so expect the game to stop for about that long: a short stutter. Unverified until the H1 test.
- On quitting from the main menu the plugin logs `could not read IsPreGame; the main menu is only "no player"` once, as the game tears down: harmless, but it could be quieter.

### H1 `archives.reload`: built

REDnode 0.26.0. Agreed with the user on 2026-10-18 after reading RED Hot Tools' source: drive RED Hot Tools through its script call rather than its folder alone, so the answer says what happened, and add checks and a queue around it. Our own swap in the plugin stays the fallback: it would mean finding the engine's archive and resource internals again after every game patch, which RED Hot Tools' author already does.

| Piece | What it does |
|---|---|
| `packages/overlay/main.js` | `reloadArchives`: checks the caller (a package with the `archives` permission granted, or the MCP server), the files (a path, or a name in `archive/pc/mod`; `.archive`, `.xl`, `.yaml`; no two of the same name), the game (connected, not at the main menu) and RED Hot Tools (`RedHotTools.Version()` answers). Copies each file into `archive/pc/hot` under a temporary name and renames it, so RED Hot Tools never sees half a file, then calls `RedHotTools.ReloadArchives()` on the game thread with a 60-second limit. A file still in the hot folder afterwards failed, and is removed so it is not swapped later. If the call fails, it waits up to 10 seconds for RED Hot Tools' folder watcher instead. One swap at a time. Each swap is logged in the host log and the package's Mod log |
| `packages/rednode/src/archives.ts` | `archives.reload(files)`, for Node mods and pages |
| `packages/overlay/mcp.js` | The MCP tool `archives_reload` |
| `apps/hot-test` | Hot swap test 0.1.0: a field for a name or path, **Swap**, and the answer; asks for `archives`, requires `redhottools` |

Checked in the mock game, with a stand-in RED Hot Tools that moves the hot folder's files into the mod folder: refused at the main menu; a name in `archive/pc/mod` and a full path swapped, the second waiting for the first; a missing file, a `.txt` and two files of one name refused; RED Hot Tools missing refused with where to get it; a failing call answered from the folder watcher's swap; the Hot swap test swapped with the permission and was refused without it.

Unverified until the game: that `RedHotTools.ReloadArchives()` works when called on the game thread (RED Hot Tools' own menu calls only `ArchiveXL.Reload()`), and how long it holds the game's frame.

Later, agreed the same day: open the archive with REDbridge before a swap when REDbridge is installed, to refuse a corrupt one; and keep the replaced archive, with `archives.restore()` to put it back after a bad swap.

### H1 test

REDnode 0.26.0 deployed, with RED Hot Tools. In the launcher, switch on **Hot swap test**. Under it, the line "Asks for swapping archives in the game's mod folder..." has an **Allowed** switch: switch it on too. That is the permission; the swap itself is step 2. Pick a small archive in `archive/pc/mod` that you know works, with no `.xl` file and no required mods; the steps call it `Plain.archive`.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save. Switch on the Test timer, press **Start**, and **Mark**.
2. In Hot swap test's field type `Plain.archive` and press **Swap**. It answers "1 swapped in N ms". Watch for a stutter at the swap. **Mark**.
3. Type `Nope.archive` and press **Swap**: it answers that the file was not found. **Mark**.
4. Play on half a minute. **Mark**.
5. Quit the game.

Then: the host log has `Archives: hot-test swaps Plain.archive (RED Hot Tools ...)` and `1 reloaded in N ms`, RED Hot Tools' log in its plugin folder has `Archives reload completed.`, `archive/pc/hot` is empty, and nothing crashed.

### H1 test: results

Run on 2026-10-19 on the user's laptop (the 0.26.0 player zip with the Test timer and Hot swap test added, RED Hot Tools 1.3.0). **Pass**, from the plugin log, the host log, the Mod log and RED Hot Tools' log. The archive was `###_nim_material_override.archive`, given as a full path.

| Time | What happened |
|---|---|
| 06:48:51 | A save loaded |
| 06:51:04 | The first **Swap**, before the permission was on: refused with "Allow "Hot swap test" to swap archives in the REDnode launcher first". The check works. The test's "allow it to swap archives" was read as "do a swap"; the steps now name the **Allowed** switch |
| 06:51:32 | `Granted archives for hot-test` |
| 06:51:43 | The path pasted with Windows' double quotes around it: refused as the wrong file type, since the extension read as `.archive"`. Fixed after the test (commit 510334d): `archives.reload` drops quotes and spaces around a path, and the type error names the extension it saw |
| 06:54:09 | The path without quotes: "1 swapped in 71 ms". RED Hot Tools' log shows every step through "Archives reload completed." in 52 ms, on thread 10276, the game thread that runs REDnode's frame pump |
| 06:54:26 to 06:54:28 | Test timer started, **Mark** 1 |
| 06:55:06 | The same swap again: "1 swapped in 67 ms" (RED Hot Tools 49 ms). **Mark** 2 at 06:55:14 |
| 06:55:24 | `Nope.archive`: "Nope.archive was not found in archive/pc/mod". Marks 3 and 4 were not pressed |
| 06:56:27 | "Game thread pump stopped after 31271 frames": a clean quit |

What it means:

- `RedHotTools.ReloadArchives()` works when REDnode calls it on the game thread, and the answer is definite: no swap reported `failed`, and nothing stayed in `archive/pc/hot`.
- A swap holds the game's frame for about 50 ms, three frames at the laptop's 45 fps. The host's 5-second performance lines show no dip. Unverified whether the user saw a stutter.
- About 430 ms after each swap, RED Hot Tools' folder watcher fires on its own thread: it sees REDnode's copy into the hot folder, finds no archives left, and reloads ArchiveXL's extensions a second time, which takes under a millisecond. Harmless; it cannot be avoided while the swap goes through the hot folder.
- RED Hot Tools' `box_occluder.w2mesh` warnings come before and after swaps alike: the game's, not the swap's.

### H1 limit: sound paks crash a swap

Found on 2026-10-19 on the laptop (REDnode 0.26.1, RED Hot Tools 1.3.0), with `EDGEwaveTest.archive` from EDGEwave: a sound override in an opus pak. **Swapping it into a running game crashes the game, on either route; a normal install of the same archive works.**

| Run | Route | Thread | RED Hot Tools' last line | Result |
|---|---|---|---|---|
| 10:31:29 | REDcode's **Pack and Try** (now **Pack and Play**), which copies into `archive/pc/hot`; RED Hot Tools' folder watcher reloads | 27088, the watcher's | "Loading updated archives..." | Crash |
| 10:3x | The same archive in `archive/pc/mod`, game started normally | | | Runs |
| 10:43:19 | REDnode's Hot swap test, `archives.reload` | 23000, the game thread (REDnode's pump) | "Loading updated archives..." | Crash a second later |

What it means: the route is not the cause; loading an archive with sound paks into a running game is. Why is unverified. Plain archives swap fine on both routes; H0's other crash was a scene mod swapped at the main menu, and it also stopped at "Loading updated archives...".

More from the user's runs the same day:

- Every hot reload of an archive with opus paks crashed, through REDcode and through REDnode, and whether the game had loaded that archive at the start or not. So it is not about replacing an archive the game has open: adding sound paks to a running game is enough.
- No crash dialog appeared, and Windows' Application log has no "Application Error" or "Windows Error Reporting" entry for either crash. So the game was not ended by an unhandled fault: something in it caught the failure and ended the process.
- What RED Hot Tools does at that step (its `ArchiveLoader.cpp`, MIT): it closes and reopens the file handle of an archive of the same name, calls the game's own `ResourceDepot::LoadArchives` (the boot-time mount) for the new files, and writes the result into the depot's archive list, in place or inserted. Afterwards it refreshes only what the resource loader tracks (cached resources, ink widget libraries, ArchiveXL). Nothing tells the audio engine. The game's script API (2.31) has no function to reload or restart audio either; the only match is a test helper, `AudioFunctionalTests::IsSoundbankLoaded`.
- Hypothesis (the user's, unverified): an audio thread keeps running during the swap and reaches something the swap changed, such as a null reference. The game thread is already held during a swap through REDnode, so pausing the game loop alone does not cover the audio threads.

Agreed with the user on 2026-10-19: refuse such archives by default (H1b, below), and a research spike for a real fix: first find which thread and module fail.

### H1b: sound pak check and fault watch (REDnode 0.26.2)

Built on 2026-10-19:

| Part | What |
|---|---|
| `packages/overlay/archive-index.js` | Reads an `.archive`'s file table (RDAR header, then 56-byte entries starting with each path's FNV-1a 64 hash) without REDbridge, and finds the game's sound paks by hashing their paths: `base\sound\soundbanks\sfx_container.opusinfo` and `sfx_container_<n>.opuspak`. Checked against the game's `audio_2_soundbanks.archive`: 1,880 of them (the index and 1,879 packs, as REDcode counts), none in ep1 |
| `archives.reload` in `main.js` | Refuses an archive with sound paks: "X.archive changes the game's sound (N sound paks, such as sfx_container_42.opuspak), and swapping sound into a running game crashes it. Install it and restart the game instead." Before every swap it asks the plugin to watch for faults for 15 seconds |
| `native/src/overlay/faults.cpp` | `faults.watch`: while a watch is on, a vectored exception handler writes the first 8 faults to `red4ext/logs/rednode-faults.log` before the game's own handler sees them: the code, what an access violation read or wrote (a null reference reads an address near 0), the module and offset, the thread and its name, the stack. If the game exits through `ExitProcess` during the watch, `DllMain` writes who called it; no exit line means `TerminateProcess`. The plugin log says when a watch starts and ends, with the count. Unit tests in `native/tests/faults_test.cpp` (a real access violation) |
| `host.cpp` | The last game session's host log is kept as `red4ext/logs/rednode-overlay.prev.log`, so a crash's host log survives the next start |
| Spike settings, in `%APPDATA%\@rednode\overlay\settings.json` | `"soundPakSwap": "try"` lets sound pak archives through (with a warning in the host log). `"swapPause": "pause"` pauses the game around every swap with `TimeSystem.SetPausedState(true, "REDnode")`, waits half a second, swaps, and unpauses; unverified whether that pauses the game's audio. Remove both after the spike |

Checked in the mock game (default settings: the sound archive refused, a plain one swapped; spike settings: the sound archive swapped, the pause logged as failing, since the mock has no time system). Unverified until the game: the fault watch inside the game, and what it shows.

### H1b test

REDnode 0.26.2 on the laptop, with RED Hot Tools, Hot swap test (**Allowed** on), `EDGEwaveTest.archive` from EDGEwave (not installed in `archive/pc/mod`), and a plain archive known to swap (`###_nim_material_override.archive`). Three game runs: A with default settings, B and C with the spike settings in `%APPDATA%\@rednode\overlay\settings.json`, added while the game is closed.

Run A, default settings:

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save. Switch on the Test timer, **Start**, **Mark**.
2. In Hot swap test, paste the path of `EDGEwaveTest.archive` and press **Swap**. It is refused with "changes the game's sound ... Install it and restart the game instead", and the game keeps running. **Mark**.
3. Swap the plain archive. "1 swapped". **Mark**.
4. Quit the game. The plugin log has `Faults: watching 15 s (swap of ###_nim_material_override.archive)` and, 15 s later, `Faults: watch ended (...), 0 faults`.

Run B, the sound pak let through, with the fault watch: add `"soundPakSwap": "try"`.

0. Switch on **Test timer**, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save. Switch on the Test timer, **Start**, **Mark**.
2. Swap `EDGEwaveTest.archive`. The game is expected to crash. If it does not, **Mark** and type whether the new sound plays.
3. After the crash, send `red4ext/logs/rednode-faults.log`, `rednode-overlay.log` (or `rednode-overlay.prev.log` if the game was started again since), the crashed session's plugin log, and RED Hot Tools' log.

Run C, the same with the game paused: add `"swapPause": "pause"` as well.

0. Switch on **Test timer**, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save. Switch on the Test timer, **Start**, **Mark**.
2. Swap `EDGEwaveTest.archive`. The game pauses half a second before the swap. Crash or not; if not, **Mark** and type what the screen and the sound did.
3. The same logs as run B.

Afterwards remove both settings.

### H1b test: results

Run on 2026-10-19 on the laptop with the REDnode 0.26.2 test build, RED Hot Tools 1.3.0, the archive in `Documents` (not installed).

| Run | Time | What happened |
|---|---|---|
| A, default settings | 11:40 to 11:41 | `EDGEwaveTest.archive` refused: "changes the game's sound (2 sound paks, such as sfx_container.opusinfo) ... Install it and restart the game instead"; the game ran on. The nim archive swapped in 77 ms under a fault watch, with no faults. Marks 1 to 3 present. **Pass** |
| B, `"soundPakSwap": "try"` | 11:46 | Crash. `rednode-faults.log` has the watch's start at 11:46:17 and nothing after it: no fault of the error kind (`0xC...`) reached REDnode's handler, and no `ExitProcess` line |
| C, also `"swapPause": "pause"` | 11:49 | **No crash.** "game paused for the swap (IsPausedState true)", "1 reloaded in 29 ms", "unpaused (IsPausedState false)"; the game ran on, no faults. But drawing the katana played the base game sound, not the override |
| Afterwards | 11:51 | A last start with the archive removed from `archive/pc/mod`: the base katana sound plays. Installed before the test, the same archive had overridden the sound at a normal start |

What it means:

- H1b's refusal works, and the fault watch is quiet on a normal swap.
- Run B's ending passed REDnode's handler by: either a handler registered ahead of REDnode's ends the process at the fault, or a C++ exception (skipped by the watch as routine) ends it through `terminate`, or a fail-fast or `TerminateProcess`. Unverified which.
- Pausing the game with `TimeSystem.SetPausedState` around the swap avoided the crash (one run): what fails is something that runs while the game plays, as the user suspected, plausibly the audio engine's work.
- A clean swap does not change the sound: the audio engine evidently reads its index (`sfx_container.opusinfo`) at start and keeps it, so newly mounted paks are not used until a restart. Hearing a swapped sound would need the audio engine to reload its index, which the game's script API does not offer; it would mean reverse engineering native audio code. Unverified.
- The last start had the archive removed on purpose, to check the base sound; so nothing shows the swap broke the install. Installed normally, the archive overrides the sound.
- The user's reading (2026-10-19): with the pause, a new opus pak gets into the engine while the game runs; what remains is making the audio engine read its index again while paused. That is most likely one class and one or a few methods, found by following what reads `sfx_container.opusinfo` at start. Next step: H1c below.

### H1c: how the game loads its sound paks (research)

Found on 2026-10-19 by following the two paths in the game's code (`Cyberpunk2077.exe` of game 2.31, read with MSVC's `dumpbin`; offsets are from the image base and change with each game version). Static reading only; nothing ran in the game yet.

| Offset (2.31) | What it is |
|---|---|
| `0xA2E9FC` | The audio engine's start: Wwise's memory manager, stream manager and sound engine, each checked. Partway through it calls the opus index loader with the hash of `base\sound\soundbanks\sfx_container.opusinfo` (kept in a global set by a static initializer at `0xF8C20`) |
| `0x279ED4` | The opus index loader. It refuses if an index is already loaded (a count at `0x3495DF8`, at most 1), so calling it again does nothing. Otherwise it reads the whole file through the resource depot, checks the magic `SND ` and version `0xF0000002`, copies its tables into one 0x60-byte entry at `0x3B28FD0` (array pointers, the sound and pak counts, and two hash maps: sound hash to row, and one per pak), and opens the first N paks (N from the file's header) for good |
| `0x3A38CC0` | The open pak table: up to 2,048 entries of 0x70 bytes (count at `0x3495DFC`, a free list at `0x3496E00`): pak number, index number, a reference count, and the depot reader at +0x18 |
| `0x279890` | Looks up a sound when it plays: the sound hash through the index's hash map gives the pak number, offset and size; it reuses an open pak with that number or opens `sfx_container_<n>.opuspak` through the depot on demand and adds it to the table |
| `0x6E3740` | Releases a pak entry: drops its reader and puts the slot on the free list |

What it explains:

- The index is read once at start, from the archives mounted then. A swapped archive's `sfx_container.opusinfo` is never read, so the sound keeps the base game's offsets.
- Paks opened at start keep their readers on the archive they came from, so a sound in one of them plays the base game's data after a swap (run C's katana, plausibly). A pak opened on demand after a swap would be read from the new archive at the old index's offsets: garbage for the decoder, a plausible cause of run B's crash. Unverified which paks the katana and run B touched.

What a reload in REDnode would do, all on the game thread with the game paused: stop playing sounds; release every pak entry (`0x6E3740`) so readers on the old archives go; free the index's arrays and hash maps and set its count to 0; call the loader again (`0x279ED4`) with the same hash, which reads the new index and opens the start paks from the new archives. The functions and tables would be found by byte patterns at start, so a new game version turns the feature off (sound archives refused, as now) rather than crashing.

Next steps, agreed with the user on 2026-10-19: H1c-1, a read-only look at the index and the open pak table in the game, called before and after drawing the katana and around a paused swap, to confirm this reading without changing anything. H1c-2, the reload itself behind a spike setting, only if H1c-1 matches.

### H1c-1: sound state (REDnode 0.26.3)

Built on 2026-10-19:

| Part | What |
|---|---|
| `native/src/overlay/opus.cpp` | Bridge method `opus.state`. At its first call it finds the tables by four byte patterns in the game's code (the index loader's count check and its `SND ` header check, a sound lookup's pak count read, and the call that passes the index's path hash) and logs where: `Opus: found the sound pak tables in N ms (index count +0x..., ...)`, or what it missed. Then it reads, never writes: the index (sounds, a second table's size, a checksum of its tables) and each open pak (number, references, reader), and where the index puts given sound ids (pak, offset, size). Each call logs a summary line in the plugin log. Reads go through `__try`, so a wrong guess is an error, not a crash. Unit tests in `native/tests/opus_test.cpp` with fake code and tables; with `REDNODE_GAME_EXE` set, the test also maps the real exe and finds 2.31's five places (checked on the dev PC: the offsets above) |
| `archives.soundState(ids?)` in the `rednode` package | The same for packages; experimental, no permission needed |
| `archives.reload` in `main.js` | A sound swap let through by `"soundPakSwap": "try"` logs the state before the swap, after it and after the unpause |
| Hot swap test 0.2.0 | A **Sound state** button, with a box for sound ids; the summary goes to the Mod log |

Checked in the mock game (the three lines around a sound swap). Unverified until the game: the patterns on the laptop's game, and every reading of the layout.

### H1c-1 test

REDnode 0.26.3 on the laptop, with RED Hot Tools, Hot swap test (**Allowed** on), and `EDGEwaveTest.archive` not installed. Add `"soundPakSwap": "try"` and `"swapPause": "pause"` to `%APPDATA%\@rednode\overlay\settings.json` while the game is closed, as in H1b's run C. If EDGEwave shows the id of the sound it overrode (a number like 123456789), have it ready; without it the test still works.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save, with the katana in V's inventory but not drawn. Switch on the Test timer, **Start**, **Mark**.
2. In Hot swap test, type the sound id in the sound ids box (or leave it empty) and press **Sound state**. A line like "1 index of ... sounds, checksum 0x...; N paks open: ..." shows. **Mark**.
3. Draw the katana and put it away. Press **Sound state** again. **Mark**.
4. Swap `EDGEwaveTest.archive` (paste its path, **Swap**). The game pauses for a moment; it is expected not to crash. **Mark**.
5. Draw the katana; note in the timer which sound played (expected: the base game's). Press **Sound state**. **Mark**.
6. Quit the game. Send `rednode-mods.log`, the plugin log (`rednode-*.log` of this session), `rednode-overlay.log` and `rednode-faults.log`.

Afterwards remove both settings.

### H1c-1 test: results

Run on the laptop on 2026-10-19 (REDnode 0.26.3, game 2.31, RED Hot Tools 1.3.0). The sound id was 746693166, the katana sound EDGEwave overrode. A first try (18:34) was restarted because Alt+Tab, used to read the steps, drew the katana through a game key binding (the user remapped it). The run that counts started at 18:41. No crash; the fault watch saw no faults.

| Step | Result |
|---|---|
| Patterns | Found in 235 ms at the same five offsets as on the dev PC (`index count +0x3495df8, index +0x3b28fd0, pak count +0x3495dfc, paks +0x3a38cc0, path hash +0x3493b58`). Every read worked: the layout reading holds |
| 2. Sound state | 1 index of 73,139 sounds, checksum `0x84b342b65b6327fd`; 24 paks open; sound 746693166 in pak 881 at offset 179386 |
| 3. Katana drawn | Not read at this step (no Sound state press logged) |
| 4. Paused swap | State before the swap, after it and after the unpause: the checksum unchanged, the same 24 paks with the same readers (only pak 56's references moved, 4 to 2). Swap 50 ms |
| 5. Katana drawn | **Silent**: no sound played (H1b's run C played the base game's sound) |
| Control | The same archive installed normally and the game restarted: the new sound played. The archive is fine |

What it shows:

- **The index is never re-read.** The checksum is the same before and after the swap, as the research said. The sound still points at pak 881, offset 179386, from the base game's index.
- **Paks open on demand and close again.** Pak 881 was not open in any read, even after the katana was drawn at step 3 and before the swap. The list held 24 paks in every read (in this run and the 18:34 try), with different paks each time, and entries with 0 references stayed in it. That looks like a cache of about 24 readers that drops the oldest, unverified. The research read the first paks as kept for good; they are not, or not these.
- **Why silence.** At step 5 the game opened `sfx_container_881.opuspak` again, now from the swapped archive, and read it at the base index's offset and size. The mod's rebuilt pak has its sounds at other places, so the decoder got no valid sound there: silence this time, a crash in H1b's run B. In run C pak 881 was plausibly still open from before the swap, so the old reader played the base sound. Both unverified, but both fit.

What it means for H1c-2: the reading is confirmed. Reloading the index is the missing step, and it can be simpler than planned: reload the index, and drop the cached pak entries with no references so the next play opens them from the new archive. Entries still playing (references above 0) wait, or their sounds stop, before the reload.

### H1c-2: the sound index reload (REDnode 0.26.4)

Agreed with the user on 2026-10-19 after H1c-1. More reading of the 2.31 exe first, on who touches the tables:

| Offset (2.31) | What it is |
|---|---|
| `0x6E490C` (thunk `0x6E4904`) | The pak tick: takes finished reads, looks up new sounds (`0x279890`), issues reads (`0x6E4B40`), drops references (`0x6E4AAC`). The audio start registers it as a Wwise global callback at the end of each audio frame (location `0x40`). So the pak table and the lookups belong to the **audio thread**, with no lock: a change from the game thread would race them |
| `0x1ACBCC0` | RegisterGlobalCallback (callback, location bits, cookie, ...): takes a lock, appends to the location's list. Returns 1 on success |
| `0x1AD1AE0` | UnregisterGlobalCallback (callback, location bits): takes the same lock, unlinks and frees |
| `0x6E3740` | Not a plain release: the cache's eviction. When more than 10 entries have no references, it drops the one used longest ago. That is the cache of about 24 paks H1c-1 saw |
| `0xA2D398` | The loader's hash map setup: clears the map and allocates new storage; the old storage is not freed |

The paks the loader opens at start keep one reference forever, and a lookup takes the first entry with the pak's number. So old entries would hide new ones unless they are retired.

Built on 2026-10-19:

| Part | What |
|---|---|
| `native/src/overlay/opus.cpp` | At the first reload, finds RegisterGlobalCallback and UnregisterGlobalCallback by the audio start's registration of the pak tick and the shutdown's unregistration (two patterns; both are needed, or nothing is registered), and registers REDnode's callback at location `0x40`: it runs right after the pak tick, on the audio thread, every audio frame, and does nothing unless a reload was asked. The reload: every pak table entry gets pak number `0xFFFE` (no lookup matches it; idle ones are then evicted by the cache as usual, playing ones finish on their old reader); the index count goes to 0; the game's own loader runs again with the same path hash, so it reads the swapped `sfx_container.opusinfo` and opens its start paks. If the loader refuses the file, or anything faults (`__try`), the old index entry, its count and the pak numbers go back. The old index's memory (about 2.5 MB) is not freed. Bridge methods `opus.reload` (ask) and `opus.reloadStatus` (waiting, running, done with the result, or cancel). The callback is unregistered when the plugin stops |
| `main.js` | `"soundPakSwap": "reload"`: a sound archive is swapped with the game paused (whatever `swapPause` says), then the host asks for the reload and polls until it is done, or cancels it after 3 s. Logged: the state before the swap, after it, the reload's result, the state after the reload and after the unpause |
| Unit tests | `native/tests/opus_test.cpp`: both patterns, a fake loader that behaves like the game's (the count first, the entry only on success): a reload, a refused index and a fault, each putting everything back; with `REDNODE_GAME_EXE`, the real exe gives `+0x1acbcc0`, `+0x1ad1ae0` and the loader `+0x279ed4` |

Checked in the mock game: the swap with a reload (and with `swapPause` off, the pause still runs), and an audio thread that never runs it (cancelled after 3 s, then the unpause). Unverified until the game: everything that runs on the audio thread.

Known risks: anything else that reads the index outside the audio thread (none found, but `0x1D80A40` calls the lookup through a vtable, unverified from where); a sound played between the swap and the reload (a frame or two, paused) can still read the new pak at an old offset.

### H1c-2 test

REDnode 0.26.5 on the laptop (first run on 0.26.4, below), with RED Hot Tools and Hot swap test (**Allowed** on), `EDGEwaveTest.archive` **not** installed. In `%APPDATA%\@rednode\overlay\settings.json`, while the game is closed, set `"soundPakSwap": "reload"` (the host log's swap line must say `"soundPakSwap": "reload" is set`); `swapPause` can stay or go (the reload pauses anyway). The katana sound's id is 746693166. Swap in gameplay with F10, not from the game's pause menu.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save with the katana in V's inventory, not drawn. Switch on the Test timer, **Start**, **Mark**.
2. In Hot swap test, type `746693166` in the sound ids box and press **Sound state**. **Mark**.
3. Draw the katana and put it away: the base game's sound. **Mark**.
4. Swap `EDGEwaveTest.archive` (paste its path, **Swap**). The game pauses for a moment. The Mod log shows "sound index reloaded in N ms: ... sounds before, ... after; N pak entries retired", or why it failed. **Mark**.
5. Draw the katana. Note in the timer which sound played: EDGEwave's (the goal), the base game's, or none. **Mark**.
6. Press **Sound state** again. **Mark**.
7. Play for a minute: walk, draw other weapons, shoot, open a menu. Note any sound that is missing or wrong. **Mark**.
8. Swap `EDGEwaveTest.archive` again (a second reload), then draw the katana and note what played. **Mark**.
9. Quit the game. Send `rednode-mods.log`, the plugin log (`rednode-*.log` of this session), `rednode-overlay.log` and `rednode-faults.log`.

Afterwards set `"soundPakSwap"` back (remove it) and remove `swapPause`.

### H1c-2 test: first run (0.26.4)

Run on the laptop on 2026-10-19 at 19:15; stopped at step 4 by a crash. The settings still said `"soundPakSwap": "try"`, so **the reload never ran** (no `Opus: reload` line; the host log says "try"): this was H1b's run B again, with the game paused. What the logs show:

| Finding | Detail |
|---|---|
| Who swapped | RED Hot Tools' folder watcher (thread 18616), not REDnode's call on the game thread: the host copied the archive into `archive/pc/hot` before the pause and its 500 ms settle, and the watcher took it during that wait |
| When it crashed | Within milliseconds of RED Hot Tools' "Loading updated archives...", inside the archive load. The swap was started from the game's pause menu, with its sounds playing |
| Fault log | Nothing, as in run B. The watch recorded only error-class exceptions; a failed assert in the game (a breakpoint, `0x80000003`) or a fail-fast that skips exception dispatch would leave no line |
| Cursor | The overlay's arrow vanished in gameplay that session (the log says it was drawn every frame) and was fine in the next session; not followed up now |

So sound swaps crash inside the archive load itself, sometimes (run B, this run), not always (run C, H1c-1). The likely race, unverified: the audio thread reading paks through the resource depot while RED Hot Tools changes its archives. The game's pause does not stop the audio thread.

### H1c-2b: the audio thread waits for the swap (REDnode 0.26.5)

Built on 2026-10-19 from that run:

| Part | What |
|---|---|
| `opus.cpp` | `opus.park {"capMs"}`: REDnode's end-of-frame callback holds the audio thread there (after the pak tick: no pak tick, no lookups, no decoding) until the host asks for the reload, which then runs on it, or cancels, or the cap runs out (3 s by default, at most 10 s), so it can never hang the game. `opus.reloadStatus` answers waiting, parked, running, done (with how long it waited) or idle (and whether a wait ran out) |
| `main.js` | With `"soundPakSwap": "reload"`: pause, wait for the audio thread to stop (at most 1 s, or no swap), then copy the archive into `archive/pc/hot` (so RED Hot Tools' watcher cannot start before), swap, read the state, reload, then the audio thread goes on and the game unpauses. Every mode now copies only after the pause |
| `faults.cpp` | The fault watch also records breakpoints (`0x80000003`, a failed assert) |
| Unit tests | A thread stands in for the audio thread: it stops while asked to wait, the reload runs on it, a cancel and the cap end the wait |

Checked in the mock game: a swap with the wait and the reload, and an audio thread that never stops (no swap, the hot folder left empty, the game unpaused). Unverified until the game: whether the game's other threads wait on the audio thread during a swap (the cap bounds it), and whether the wait prevents the crash.

### H1c-2 test: second run (0.26.4)

Run on the laptop on 2026-10-19 at 19:37, with `"soundPakSwap": "reload"` set and the swaps done in gameplay. The plugin was still 0.26.4 (the log says "REDnode 0.26.4 loading"), so without H1c-2b's wait. **No crash**, two swaps, 0 faults.

| Step | Result |
|---|---|
| Before | Index checksum `0x84b342b65b6327fd` (the base game's); sound 746693166 in pak 881 at 179386 |
| First swap (19:40:13) | The reload ran on the audio thread in 4.8 ms, 47 ms after asking. The checksum became `0x67add29894c2a988` and the sound moved to offset 313786: **the new index is in**. 31 pak entries retired |
| Katana after it | **The base game's sound** |
| Second swap (19:42:26) | Reloaded again in 7.9 ms (the same index, the same checksum); 24 entries retired |
| Katana after it | **EDGEwave's sound**: the first hot-swapped sound to play in a running game |

Why the base sound the first time, found in the code the same evening: the game keeps a second table, of **loaded sounds** (`0x3B49050`, 16 bytes each: sound id, references, data object; count at `0x3497E38`). The pak tick acquires a sound there (`0x6E3D94`: an entry with the same id just gets one more reference; otherwise a new data object is filled by the lookup) and releases it (`0x113A51C`). Nothing else touches the table: the game has no function that empties it. So a sound still held when the index is reloaded keeps the data it was loaded with until the game lets it go. The katana was drawn just before the first swap, so its entry was held; between the swaps the user drew other weapons, it was let go, and the next draw loaded it fresh from the new index. The other path, Wwise's own file hook (`0x1D80A40`, Open by sound id, 66 for not found), looks a sound up on every open, so streamed sounds follow the reload at once.

Also found: RED Hot Tools moves a swapped archive into `archive/pc/mod`, so it stays installed: the 19:15 session started with EDGEwave's index already loaded. Remove it from there before a fresh session.

### H1c-3: which sounds the game holds (REDnode 0.26.6)

Built on 2026-10-19, diagnostics only:

| Part | What |
|---|---|
| `opus.cpp` | Finds the loaded sounds table by the acquire's pattern (optional: without it the state just leaves it out). `opus.state` says how many sounds are held, and for each given id whether it is held and by how many references. After a reload, the held sounds whose pak, offset or size differ between the old index (still in memory) and the new one are listed in the plugin log and the reload's result |
| `main.js` | After a reload the Mod log says how many held sounds keep their old data, with their ids |
| `archives.soundState()` | `held`, and `held` per sound |

The real exe gives the table at `+0x3b49050` (count `+0x3497e38`). Next, depending on the test: if letting the sound go (unequipping, loading a save) is enough, the API says so and can tell which sounds wait; if not, a refresh of held entries in the plugin, which needs research first (how Wwise uses the data object).

### H1c-3 test

REDnode 0.26.7 on the laptop (check the plugin log's first line says "REDnode 0.26.7 loading"; 0.26.7 also draws the overlay's arrow from a texture), with RED Hot Tools and Hot swap test (**Allowed** on), `"soundPakSwap": "reload"` in the settings. **Before each game start, remove `EDGEwaveTest.archive` from `archive\pc\mod`** (a swap moves it there). Swap in gameplay with F10. The katana sound's id is 746693166.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save where the katana is in V's inventory but **not equipped** in a weapon slot. Switch on the Test timer, **Start**, **Mark**.
2. Type `746693166` in the sound ids box, press **Sound state**: the line ends "not held". **Mark**.
3. Swap `EDGEwaveTest.archive`. The Mod log says "sound index reloaded ..." and how many held sounds keep their old data (746693166 should not be among them). **Mark**.
4. Equip the katana and draw it. Note which sound played (expected: EDGEwave's). **Mark**.
5. Quit the game. Remove `EDGEwaveTest.archive` from `archive\pc\mod`. Start the game again, load the same save, equip and draw the katana (the base sound), put it away. Press **Sound state**: "held" or "not held"? **Mark**.
6. Swap `EDGEwaveTest.archive`. Is 746693166 in the Mod log's list of held sounds? Draw the katana: which sound? **Mark**.
7. Unequip the katana (take it out of its weapon slot), wait 10 seconds, press **Sound state** (held or not), equip it again and draw it: which sound? **Mark**.
8. If it still played the base sound: load the save again (it keeps the swapped archive and index), draw the katana: which sound? **Mark**.
9. Quit the game. Send `rednode-mods.log`, both sessions' `rednode-*.log`, `rednode-overlay.log` and `rednode-overlay.prev.log`, and `rednode-faults.log`.

Afterwards remove `soundPakSwap` and `swapPause` from the settings, and `EDGEwaveTest.archive` from `archive\pc\mod` if it should not stay installed.

### H1c-3 test: results

Run on the laptop on 2026-10-19 between 20:06 and 20:53 (REDnode 0.26.6, then 0.26.7 from 20:41), with `"soundPakSwap": "reload"`, swaps in gameplay. Four swaps with the audio thread held (it waited 375 to 407 ms each time, the reload took 5 to 9 ms), **no crash**, no faults.

| Session | Katana before the swap | After the swap |
|---|---|---|
| 20:06, 20:11, 20:41 | Not equipped or not drawn; "not held" | **EDGEwave's sound**, every time |
| 20:47 | Equipped and drawn, then put away | The base game's sound (step 6); after unequipping and equipping again, **EDGEwave's sound** (step 7) |

What it shows:

- **The swap works**: with the index reloaded, a sound the game loads after the swap plays from the new archive.
- **The held-sounds table was not the cause.** At the 20:49 swap the game held one sound in it, unchanged by the reload, and not the katana's. Something else kept the katana's old data after it had just played, until the weapon was equipped again; likely Wwise's own stream cache, which keeps recently streamed data by file id (unverified). Re-equipping plausibly makes the game load the weapon's sounds again.
- **The arrow**: on 0.26.7 the overlay's arrow showed and stayed in the game (the user's note at 20:42), drawn from its texture.
- **Holding the audio thread** around the swap: four swaps without a crash (the two crashes since H1b came without it, one from the pause menu). A small sample.

For players and modders today: after a sound swap, a sound that has just played may keep its old version until the game loads it again (for a weapon, equip it again). Next, to agree: make the reload the normal behaviour for sound archives (with the hold), and look for the stream cache's flush.

### H1d: sound swaps by default (REDnode 0.26.8)

Agreed with the user on 2026-10-19 after H1c-3 (then the optional app pack, with a Sound Tracer; the stream cache's flush as a later spike). Built the same day:

| Part | What |
|---|---|
| `main.js` | A sound archive swaps with the hold and the reload by default: no setting needed. Before the swap the host checks that the plugin knows this game version's sound tables (`opus.state`); if not, the archive is refused with the reason. `"soundPakSwap"` stays for research: `"refuse"` (as before), `"try"` (plain, no hold or reload). The answer gets `sound: { index, note }`; the Mod log gets the note about sounds that just played |
| `opus.cpp` | After a reload, the old index's tables and its two hash maps go back to the game's allocator, through the free the loader itself calls (found in the loader's body: `mov rdx,r12; xor ecx,ecx; call`, `+0x1a6f260` in 2.31). A hash map's storage starts 8 bytes before its pointer, with its capacity in the header. `"soundIndexFree": "keep"` in the host's settings keeps the old index instead. The 0.26.6 comparison of held sounds is gone (it read the old index after the reload, and the table was not the cause) |
| `rednode` package, MCP | `archives.reload`'s answer and docs, and `archives_reload`'s description, say how sound swaps work |
| Unit tests | The free the loader calls is found; a reload frees the old maps from their headers, then the tables, and says how much; nothing is freed without the flag, without the free, or when the new index is refused |

Checked in the mock game with no sound settings. Unverified until the game: the free (a wrong guess would corrupt the game's heap, so it is the first thing the test watches).

### H1d test

REDnode 0.26.8 on the laptop (the plugin log's first line says "REDnode 0.26.8 loading"), with RED Hot Tools and Hot swap test (**Allowed** on). **Remove `soundPakSwap` and `swapPause` from `%APPDATA%\@rednode\overlay\settings.json`** (the defaults are what is tested), and `EDGEwaveTest.archive` from `archive\pc\mod` before the game starts. Swap in gameplay with F10.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Step 1 comes before it can be reached.
1. Start the game and load a save with the katana in V's inventory, not equipped. Switch on the Test timer, **Start**, **Mark**.
2. Swap `EDGEwaveTest.archive`. The Mod log says "sound index reloaded ... the old index freed (... KB)" and the note about sounds that just played. **Mark**.
3. Equip the katana and draw it: EDGEwave's sound expected. **Mark**.
4. Swap `EDGEwaveTest.archive` again (it frees the index the first swap loaded). Draw the katana: which sound? **Mark**.
5. Play for two minutes: walk, draw other weapons, shoot, open the map and a menu. Note any sound that is missing or wrong, and any stutter. **Mark**.
6. In the Mod Manager switch on **Welcome**: it shows the note about F9. Close it. **Mark**.
7. Quit the game. Send `rednode-mods.log`, the plugin log (`rednode-*.log` of this session), `rednode-overlay.log` and `rednode-faults.log`.

### H1d test: results

Run on the laptop on 2026-10-19 between 23:03 and 23:09 (REDnode 0.26.8, no sound settings), swaps in gameplay. **Passed**: "everything worked", no problems. Two marks were missed, so the steps are matched by the logs:

| When | What the logs show |
|---|---|
| 23:05:06 | First swap: game paused, the audio thread held (375 ms), the index reloaded in 9.1 ms, 26 pak entries retired, **the old index freed (3270 KB)**. The Mod log shows the note about sounds that just played |
| 23:05:25 | Second swap, before drawing the katana: held 344 ms, reloaded in 4.7 ms, 28 entries retired, **the index the first swap loaded freed (3270 KB)** |
| 23:06:06 | The katana drawn: **EDGEwave's sound** (the user's note) |
| 23:06 to 23:08 | About two minutes of play: no sound reported missing or wrong, no stutter |
| 23:08:27 | The Welcome window opened, with the F9 note |
| 23:09:38 | Quit: the game exited normally, REDnode's audio callback unregistered |

No faults in either 15 s watch. Freeing with the game's own free held up through two frees and four more minutes of play, so 0.26.8's defaults stay.

One thing not explained: this session's index at the start had checksum `0x31d115933a11cfcb`, where every earlier session had `0x84b342b65b6327fd`; after the swap it was `0x67add29894c2a988`, the same as in earlier runs. So the game loaded a different `sfx_container.opusinfo` at start: the user had been deploying sounds from an EDGEwave session since the last test, which explains it.

**What H1d covers.** EDGEwave has two routes into the game (its `docs/a3-game.md`). The swap covers the **override** route: an archive with the touched `.opuspak` and a whole new `sfx_container.opusinfo`. Since that index is one shared file, the swapped one replaces any other override mod's, as it would at a restart (the last one loaded wins). The **REDmod** route (`customSounds` and `info.json`, deployed by `redMod.exe` when the game starts) is not an archive, so a swap does not reach it; hot-loading it would need REDmod's deploy and a way to make the running game read its custom sounds again (not researched).

**The user's theory for the sound that lingers** (2026-10-19): an object chain keeps a reference to the sound's loaded data, such as the equipped weapon's emitter; unequipping drops it, and the next play loads the new data. If so, some objects may never drop theirs. It fits H1c-3: the game's table of loaded sounds held nothing of the katana's, so the reference would be elsewhere (the emitter, or Wwise's stream of the old pak). The user will test it with the Sound Tracer, which therefore shows plays and loads apart: a sound that plays with no load after a swap is being served from a reference kept from before.

### H1 quoted path: retest

Run on 2026-10-19 on the laptop with REDnode 0.26.1 (after its NVIDIA driver update). **Pass.** The path came from File Explorer's **Copy as path**, with its double quotes.

| Time | What happened |
|---|---|
| 09:29:17 | Test timer started, **Mark** 1 (a save loaded at 09:28:31) |
| 09:29:21 | The quoted path: "1 swapped in 70 ms". The host log names the bare file, `Archives: hot-test swaps ###_nim_material_override.archive`; RED Hot Tools: "Archives reload completed." in 52 ms on the game thread. **Mark** 2 |
| 09:29:36 | The quoted path with spaces around it: "1 swapped in 75 ms" (RED Hot Tools 56 ms). **Mark** 3 |
| 09:30:34 | Played on; **Mark** 4 |
| 09:30:43 | "Game thread pump stopped after 41029 frames": a clean quit |

The Mod log line repeats the path as typed, quotes included; the host and RED Hot Tools see it without them. RED Hot Tools' watcher fired its harmless second reload again, about 430 ms after each swap. The cursor lines from the same run show the arrow drawn on every frame, about 44 fps in the game, with no jumps.

## H2 `world.refresh`: plan

Agreed with the user on 2026-10-21: H2 next, then the ink API (I1), then the Sound API's S2.

**The problem.** A swap replaces the archive, and RED Hot Tools drops the resources the loader has cached, but what is already in the world keeps what it loaded: the clothes V wears, a weapon in hand, an NPC or a placed object nearby. The new mesh or material shows only when the game loads that thing again (equip it again, load a save). H2 is a call that makes it load again, right after the swap.

**What the game offers** (from `gameapi/2.31/rtti.json`; none of it tried for this yet, so all **unverified**):

| Target | Game call | Expected |
|---|---|---|
| V's clothing and held items | `TransactionSystem.RefreshAttachment(owner, slot, keepWorldTransform)` on each slot (`AttachmentSlots.Head`, `Face`, `Chest`, `Torso`, `Legs`, `Feet`, `Outfit`, `WeaponRight`...) | Re-attaches the item in the slot, loading its meshes again |
| An item's appearance | `TransactionSystem.ResetItemAppearance(owner, item)`, `ChangeItemAppearanceByName(owner, item, name)` | Applies the appearance again; a stronger fallback: remove the item from its slot and add it back (`RemoveItemFromSlot`, `AddItemToSlot`) |
| An NPC, device or object | `entEntity.ScheduleAppearanceChange(name)` with its current appearance (`GetCurrentAppearanceName()`), or through another appearance and back if the same name does nothing | Rebuilds its appearance's components |
| What REDnode spawned | Delete and spawn again through the DynamicEntitySystem (W1's `api.spawn`), same spec and transform | A full respawn |
| What V looks at | `TargetingSystem.GetLookAtObject(player, ...)` | Picks the target for the two rows above |

The open question behind every row: whether a refreshed thing reads the new file or a copy the engine still holds. The resource loader's cache is dropped by RED Hot Tools, but a mesh or material held by another live object may stay alive. The spike answers it.

**Finding what uses an asset** (the swapped archive's meshes and materials) is the hard part in general: the game has no "who uses this file" lookup. So H2 targets by place, not by asset, and lets the modder say what: V, what V looks at, what REDnode spawned, or everything near V. Reading which entities near V use the swapped files (their components' resource paths) is a later step, if the spike shows it is needed.

| Step | Builds | Answers |
|---|---|---|
| **H2a Spike** | A test app, `apps/refresh-test`, calling the game through `api` only (no plugin change): buttons for V's clothing (each slot, `RefreshAttachment`), V's clothing the stronger way (remove and add back), what V looks at (appearance again), a spawned box (respawn) | Which calls pick up a swapped mesh or material, what each costs (a hitch, a flicker, an animation), and whether anything breaks (a quest item, a weapon in hand, an NPC's state) |
| **H2b `world.refresh`** | The call in the `rednode` package and the MCP tool: `world.refresh({ player, lookAt, spawned, near })` with what the spike found works; Hot swap gains a **Refresh** switch after each swap, on by default for V | One call after a swap shows the change |

The spike's test needs a clothing archive the user can change and swap (a texture or material change that is easy to see on V), a world prop mod with a visible change, and an NPC appearance mod if one is at hand.

### H2a: built

Built on 2026-10-21: **Refresh test** 0.1.0 (`packages/overlay/apps/refresh-test`, a Node mod, closed at start), calling the game through `api` only. No part of REDnode changed, so it runs on the released REDnode 0.26.15 and VERSION stays. It asks for the `archives` permission and requires RED Hot Tools, for its own **Swap** field. Every press goes to its log and the Mod log with what it called and how long it took.

| Section | Buttons | Game calls |
|---|---|---|
| 1. Swap | **Swap** | `archives.reload` (as Hot swap) |
| 2. V's clothes | **Re-attach**, **Reset look**, **Same look**, **Off and on**, on each clothing slot that holds an item (Head, Eyes, Chest, Torso, Legs, Feet, Outfit), or the slots typed in (`Legs`, or a full record such as `OutfitSlots.Torso`) | `RefreshAttachment(V, slot, false)`; `ResetItemAppearance(V, item)`; `ChangeItemAppearanceByName(V, item, its current appearance)`; `RemoveItemFromSlot(V, slot, true, false, true)` then `AddItemToSlot(V, slot, item)` |
| 3. What V looks at | **Same appearance**, **Through a missing one** | `TargetingSystem.GetLookAtObject(V, false, false)`, then `ScheduleAppearanceChange` with its current appearance, or with a name it does not have and back after 0.5 s |
| 4. A spawned object | **Spawn** (the cardboard box, or a `.mesh` depot path typed in), **Respawn**, **Mesh off and on**, **Remove** | `world.spawn` and `world.remove` in the same place; `FindComponentByName` then `Toggle(false)`, `Toggle(true)` |

Checked in the mock game: every button of sections 2 and 3 made the calls above with the right arguments (a jacket and trousers worn, a vendor looked at), and section 4 said what was missing. The docs example page runs it against the simulation. **Unverified** in the game, which is the point of the test.

### H2a test

REDnode 0.26.15 on the laptop, with RED Hot Tools, Codeware, the Test timer and the **Refresh test zip** extracted into the game folder. The test swaps between two versions of the same clothing archive, so each button starts from a V who still shows the other version.

**Before you start, with the game closed:**

- Make two versions of a clothing mod with the **same file name**: **A** as it is, **B** with a change that is easy to see, such as another colour. Something on the legs or feet is easiest to see in first person (the Fia leggings from SP4 would do).
- Put A in `archive\pc\mod`. Keep a copy of each in its own folder, for example `Desktop\A\` and `Desktop\B\`: the swaps use their full paths (Shift+right-click, Copy as path, works).
- Note the item's `.mesh` depot path from WolvenKit, for step 9.
- Optional, for step 8: an NPC or prop appearance mod, in two versions the same way.

**Steps:**

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**: the note goes to the log with it. Step 1 comes before it can be reached.
1. Start the game, load a save, and put on the item (version A). **F10**, Mod Manager: switch on **Refresh test** and allow it to swap archives. Its first lines say RedHotTools OK and the world API OK. Switch on the Test timer, **Start**, **Mark**.
2. Paste B's full path into **1. Swap** and press **Swap**. Does V's item change by itself? (Expected: no.) **Mark**.
3. The baseline: in the inventory, take the item off and put it on again. Does it show B now? Close the inventory. **Mark**.
4. Swap **A**, then press **Re-attach**. Does it show A? Any flicker, animation or hitch? **Mark**.
5. Swap **B**, then press **Reset look**. B? **Mark**.
6. Swap **A**, then press **Same look**. A? **Mark**.
7. Swap **B**, then press **Off and on**. B? Is the item still equipped in the inventory? **Mark**.
8. Face an NPC (with your appearance mod: swap its other version first) and press **Same appearance**, then **Through a missing one**. What did it show each time: no change, a flicker, a different look, nothing for a moment? **Mark**.
9. Type the item's `.mesh` depot path into **4. A spawned object** and press **Spawn**: the item stands about 3 m ahead (if nothing shows, the mesh may have no `default` appearance: say so). Swap the other version, then press **Mesh off and on**. Did it change? **Mark**.
10. Swap the first version back, then press **Respawn**. Did it change? Press **Remove**. **Mark**.
11. Quit the game. Send `rednode-mods.log`, the plugin log (`rednode-*.log` of this session) and `rednode-overlay.log`. RED Hot Tools leaves the swapped archive in `archive\pc\mod`: put A back there, or remove it, before the next session.

### H2a test: first run (crash in the inventory)

2026-10-21 on the laptop, REDnode 0.26.15 with Refresh test 0.1.0. Step 1 passed (Mark at 00:00; the app started and was granted `archives`). At step 2, the player swapped B (`EDGEmat_M3.archive`) **with the inventory open**, watching V's trousers on the inventory's preview of V. The game closed during the swap:

| Log | Last lines |
|---|---|
| Plugin | 13:50:18.411 the fault watch starts for the swap; nothing after |
| Host | 13:50:18 the swap goes to RED Hot Tools 1.3.0, then "The game has exited" |
| RED Hot Tools | "Unloading game archives", "Moving updated archives", "Loading updated archives", then nothing |
| `rednode-faults.log` | only the watch line, no fault (as with the sound pak crashes of H1) |

The crash is inside RED Hot Tools' load of the new archive, with a menu open that shows V and wears the item from the swapped archive. Earlier swaps of plain archives in gameplay passed (H1, SP4), and the H0 crash also came after a swap outside gameplay (the main menu). Unverified whether the inventory is the cause or this archive is: the retest swaps the same archive in gameplay, menus closed. If the inventory is the cause, REDnode should hold a swap until the menus close (the swap queue already exists), not only document it.

### H2a test: second session (the player's findings)

2026-10-21 on the laptop, the Fia leggings mod removed from the game first. Reported by the player; logs not read yet.

| Finding | Detail |
|---|---|
| The swap works | `EDGEmat_M3.archive` swapped from the base trousers to the leather version, with Hot swap and with Refresh test alike |
| Worn items keep the old look | While V wears the trousers, the new material does not show. Taking them off and putting them back on in the inventory shows it, and so does a restart (a fresh save load not checked) |
| Crashes after a few swaps | After a few swaps, every swap crashed the game. Cause unknown: the player suspects something kept in the save |

Reading (unverified): what V wears holds the loaded mesh, material and textures, so they keep the old archive's data until the game lets them go, the same pattern as the held sounds of H1c-2. Unequipping drops the last reference, and the next equip loads from the new archive. The first two crashes may have come from the leggings mod being installed at the same time (unverified). So H2b's first candidate is the release and reload done by a call (the Refresh test's **Off and on**), not rewriting the live objects in place.

### H2a test: third session (loose, no crash)

2026-10-21 on the laptop, the player's own order, no timer; no crash in this round.

| Finding | Detail |
|---|---|
| **Reset look** redrew once | V's trousers changed to the swapped version while watched, after **Reset look**; not reproduced after |
| The world and the inventory disagree | After swapping A back, V in the world kept B, even after taking the trousers off and on in the inventory, while the inventory's preview showed A |

Reading (unverified): RED Hot Tools drops the resource cache entries of a swapped archive, so a fresh load (the inventory's preview, a new entity) reads the new file. V's own garment keeps objects it already holds, and taking it off in the inventory may not destroy the item's entity. Leads: **Off and on** (`RemoveItemFromSlot` with the entity destroyed), time or distance before equipping again, a save load. A plugin diagnostic could settle it: the SDK's `ResourceLoader::FindToken` tells whether a path's resource is still loaded, and the game's garment data (`entGarmentParameter`, compiled per component) may be a second place V keeps it.

The logs of that session (16:40 to 16:56, nine swaps of `EDGEmat_M3.archive`, all reloaded in 63 to 83 ms, no faults) change the reading:

- **The buttons never reached the trousers.** Every press found items only in Head, Eyes, Chest, Torso and Feet; **Legs** held nothing. So **Re-attach** and **Reset look** ran on the helmet, glasses, t-shirt, vest and boots, never on the swapped item.
- **The equipped items were hidden.** Until 16:43:46 every one read `empty_appearance_default`; the first **Reset look** gave them their own appearances (`h1_helmet_10_old_02_&Female&FPP` and so on), and they kept them after. That is likely the one redraw the player saw, and why it did not come again. Hidden equipped items point to an outfit system (the game's wardrobe or Equipment-EX) drawing what V shows, through other slots (unverified).
- **Crashes by session** (from `rednode-faults.log`, one game thread per session): the sessions starting at 13:50, 13:58, 15:52, 15:54, 15:57, 15:59 and 16:29 each ended at their first swap with no result logged; the sessions of 15:43 (six swaps), 16:01 (two) and 16:40 (nine) did not crash. What differed is not in the logs.

Follow-up leads, run by the player the same day after a swap:

| Lead | Result |
|---|---|
| Take the trousers off and put them back on in the inventory | The new look shows at once; no wait or distance needed |
| Load a save | V shows the current version |
| **Off and on** | Not run: the Refresh test does not find the trousers' slot |

So the release and reload that the game does when an item is equipped is enough. H2b's refresh for V is that done by a call, on the items the swap touched; the Refresh test first needs to find the slot that holds the visible trousers (0.2.0, proposed).

### Refresh test 0.2.0

Built on 2026-10-21 from the sessions above (app only, REDnode stays 0.26.15):

| Change | Why |
|---|---|
| **Scan** lists every attachment slot in TweakDB (`tweakdb.records("AttachmentSlot")`) that holds an item, with the item's name, type and appearance, and marks clothing (`Clo_` types) with `*` | 0.1.0's fixed list missed the slot of the trousers V showed; a mod's slots (Equipment-EX's `OutfitSlots`) are records too |
| The buttons act on the clothing Scan found, or on the slots typed in, by the name Scan shows | So one item can be tried alone |
| **Off and on** takes every item off, waits 500 ms, then puts them back | The player's own re-equip worked; the wait gives the game time to let go of the old copy |
| One step at a time: a press while a step runs is refused and logged | 0.1.0 let calls of two buttons interleave |

Checked in the mock game (Scan, Off and on, a press refused while busy, Re-attach). Unverified in the game: the number of slots (each Scan asks every one) and how Off and on behaves with an outfit system.

### Refresh test 0.2.0: test

On the laptop with REDnode 0.26.15, RED Hot Tools, Codeware, the Test timer and the Refresh test 0.2.0 zip. Each step tries one button, then **Off and on** if it did not work, so V always shows the swapped version before the next swap.

**Before you start, with the game closed:**

- Extract the Refresh test 0.2.0 zip into the game folder (it replaces 0.1.0).
- Put A (`EDGEmat_M3.archive`, the base look) in `archive\pc\mod`. Nothing of it in `mods\`, and `archive\pc\hot` empty. The Fia leggings mod stays out.
- Keep A and B in their own folders, for their full paths.

**Steps:**

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Load a save wearing the trousers (A), no menu open. **F10**, then switch on **Refresh test** and press **Scan**. Find the trousers' line (marked `*`) and type its slot name, as the line shows it, into the slots field. Note the name in the timer. **Mark**.
2. Look down at V's legs. Swap **B**. Do the trousers change by themselves? **Mark**.
3. Press **Re-attach**. B? If not, press **Off and on**: B? **Mark**.
4. Swap **A**, press **Reset look**. A? If not, press **Off and on**: A? **Mark**.
5. Swap **B**, press **Same look**. B? If not, press **Off and on**: B? **Mark**.
6. Swap **A**, press **Off and on**. A? Did the trousers vanish for a moment? **Mark**.
7. Open the inventory: are the trousers still equipped, and does the preview show A? Close it. **Mark**.
8. Quit the game. Send `rednode-mods.log`, the plugin log of this session, `rednode-overlay.log` and the RED Hot Tools log. Put A back in `archive\pc\mod` before the next session.

### Refresh test 0.2.1

Step 1 of the 0.2.0 test (2026-10-21, laptop): **Scan** found items in Feet, Torso, Chest, Head and Eyes only, nothing in Legs, while V showed the trousers and the inventory could take them off and put them back. So the trousers V shows are not an item attached in any slot TweakDB lists (unverified why: the wardrobe, or V's underwear area, are candidates).

0.2.1 (app only) goes through the inventory's own system instead:

| Button | Game calls |
|---|---|
| **Equipment** | `EquipmentSystem.GetPlayerData(V)`, then for each clothing area (Head, Face, OuterChest, InnerChest, Legs, Feet, Outfit, UnderwearTop, UnderwearBottom) `GetActiveItem` and the wardrobe's `GetVisualItemInSlot`, with each item's `FriendlyName` and appearance, and whether a wardrobe set is active |
| **Inventory off and on** | For each area typed in (such as `Legs`), or every clothing area with an item: an `UnequipRequest`, 500 ms, then a `gameEquipRequest` with the same item, queued on the EquipmentSystem as the inventory does; then checks the area holds the item again |

Checked in the mock game. The window is taller (860), for the log.

### Refresh test 0.2.1: test

On the laptop with REDnode 0.26.15, RED Hot Tools, Codeware, the Test timer and the Refresh test 0.2.1 zip. Each step tries one button, then **Inventory off and on** if it did not work, so V always shows the swapped version before the next swap.

**Before you start, with the game closed:**

- Extract the Refresh test 0.2.1 zip into the game folder (it replaces 0.2.0).
- Put A (`EDGEmat_M3.archive`, the base look) in `archive\pc\mod`. Nothing of it in `mods\`, and `archive\pc\hot` empty. The Fia leggings mod stays out.
- Keep A and B in their own folders, for their full paths.

**Steps:**

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Load a save wearing the trousers (A), no menu open. **F10**, then switch on **Refresh test** and press **Equipment**. Which area lists the trousers, and does it say a wardrobe item is shown? Type that area (such as `Legs`) into the slots field. **Mark**.
2. Look down at V's legs. Swap **B**. Do the trousers change by themselves? **Mark**.
3. Press **Re-attach**, then **Reset look**. B after either? **Mark**.
4. Press **Inventory off and on**. B? Did the trousers vanish for a moment? **Mark**.
5. Swap **A**, press **Inventory off and on**. A? **Mark**.
6. Open the inventory: are the trousers still equipped, and does the preview show A? Close it. **Mark**.
7. Quit the game. Send `rednode-mods.log`, the plugin log of this session, `rednode-overlay.log` and the RED Hot Tools log. Put A back in `archive\pc\mod` before the next session.

### Refresh test 0.2.2

The player then said (2026-10-21) that V wears the trousers in a slot an outfit mod adds, **Legs Middle** (there is also Legs Outer): Equipment-EX, which almost every player uses. The base game has one Legs slot. So a refresh must reach mod slots too.

Why 0.2.0's Scan missed it (a reading, unverified): every slot it found had a name the app had learned; every other id came back empty. `tweakdb.records` lists ids with TweakDB's flat-table offset in the high bits, and an id passed back that way does not match the slot. 0.2.2 (app only):

| Change | Why |
|---|---|
| Scan passes each id with only its low 40 bits (the name's length and CRC32) | The id as the game hashes a name |
| Scan learns Equipment-EX's layered slot names (`OutfitSlots.LegsInner`, `LegsMiddle`, `LegsOuter`, and the same for Torso and Feet; names unverified) | So they show by name |
| Scan counts the slots it could not read, instead of taking them as empty | 0.2.0 hid errors |

Checked in the mock game (an `OutfitSlots.LegsMiddle` item found by name). If REDnode's own `tweakdb.records` should return plain ids, that is a REDnode fix for H2b (open).

### Refresh test 0.2.2: test

On the laptop with REDnode 0.26.15, RED Hot Tools, Codeware, Equipment-EX, the Test timer and the Refresh test 0.2.2 zip. Each step tries one button, then **Off and on** if it did not work, so V always shows the swapped version before the next swap.

**Before you start, with the game closed:**

- Extract the Refresh test 0.2.2 zip into the game folder (it replaces 0.2.1).
- Put A (`EDGEmat_M3.archive`, the base look) in `archive\pc\mod`. Nothing of it in `mods\`, and `archive\pc\hot` empty. The Fia leggings mod stays out.
- Keep A and B in their own folders, for their full paths.

**Steps:**

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Load a save wearing the trousers (A) in Legs Middle, no menu open. **F10**, then switch on **Refresh test** and press **Scan**. Is there a line marked `*` for the trousers, and with which slot name? Type that name into the slots field; if Scan did not find them, type `OutfitSlots.LegsMiddle`. Press **Equipment** too, for the log. **Mark**.
2. Look down at V's legs. Swap **B**. Do the trousers change by themselves? **Mark**.
3. Press **Re-attach**. B? If not, press **Off and on**: B? **Mark**.
4. Swap **A**, press **Reset look**. A? If not, press **Off and on**: A? **Mark**.
5. Swap **B**, press **Off and on**. B? Did the trousers vanish for a moment? **Mark**.
6. Open the inventory: are the trousers still worn in Legs Middle, and does the preview show B? Close it. **Mark**.
7. Quit the game. Send `rednode-mods.log`, the plugin log of this session, `rednode-overlay.log` and the RED Hot Tools log. Put A back in `archive\pc\mod` before the next session.

### Refresh test 0.2.2: results

2026-10-21, 18:12 to 18:23, on the laptop (REDnode 0.26.15, Refresh test 0.2.2, Equipment-EX). `EDGEmat_M3` is B (the leather look) and `EDGEmat_M3b` is A (the base look); A was installed at the start. No crash, no faults.

| What | Result |
|---|---|
| **Scan** | 354 attachment slots, 13 or 14 holding an item, in 8 to 9 s (each slot one call on the game thread). Found `OutfitSlots.LegsMiddle` (`l1_pants_01_basic_01_&Female`, the trousers) and `OutfitSlots.LegsOuter`, `OutfitSlots.TorsoInner` and three unnamed outfit slots. Equipment-EX's items read as type `Invalid`, with the look V shows; the base items it hides read `empty_appearance_default`, so 0.2.2 marked only those as clothing. The fix of the ids worked: unnamed slots are read now |
| Swap B (18:19:20) | The trousers did not change by themselves |
| **Re-attach** on Legs Middle | No change |
| **Off and on** on Legs Middle (500 ms between) | **B showed**: the player's note "off and on works" |
| Swap A (18:21:09), **Reset look**, then **Off and on** | **V kept B**; the inventory's preview showed A |

So the release and reload worked from A to B and failed from B back to A, the same as the player's manual re-equip earlier in the day (H2a, third session). Unverified why: A's archive may hold fewer files than B's (B adds files A does not have), or B's copies stay loaded somewhere a re-equip finds them, while a fresh entity (the preview) loads from the archive.

### Refresh test 0.2.3

App only: **Take off** and **Put back** as two presses, so the gap is the player's and a swap can happen while the item is off (nothing V wears holds the old version during the swap). Scan also marks Equipment-EX's items (type `Invalid` with a look V shows) as clothing, and learns more of its slot names (unverified). Checked in the mock game.

### Refresh test 0.2.3: test

On the laptop with REDnode 0.26.15, RED Hot Tools, Codeware, Equipment-EX, the Test timer and the Refresh test 0.2.3 zip.

**Before you start, with the game closed:**

- Extract the Refresh test 0.2.3 zip into the game folder (it replaces 0.2.2).
- Put A (`EDGEmat_M3b`'s `EDGEmat_M3.archive`, the base look) in `archive\pc\mod`. Nothing of it in `mods\`, and `archive\pc\hot` empty.
- Keep A and B in their own folders, for their full paths.

**Steps:**

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Load a save wearing the trousers (A) in Legs Middle, no menu open. **F10**, switch on **Refresh test**, and type `OutfitSlots.LegsMiddle` into the slots field (a short name like `LegsMiddle` works only after a **Scan**). **Mark**.
2. Look down at V's legs. Swap **B**, then press **Off and on**. B? **Mark**.
3. Swap **A**, then press **Off and on**. A, or still B? **Mark**.
4. Press **Take off**, wait about 10 seconds, press **Put back**. A? **Mark**.
5. Press **Take off**. With the trousers off, swap **B**. Press **Put back**. B? **Mark**.
6. Press **Take off**. Swap **A**. Press **Put back**. A? **Mark**.
7. Open the inventory: does the preview show the same version as V? Close it. **Mark**.
8. Quit the game. Send `rednode-mods.log`, the plugin log of this session and the RED Hot Tools log. Put A back in `archive\pc\mod` before the next session.

Also useful, with the game closed: the file list of A and of B (WolvenKit, or send both archives), to see whether B holds files A does not.

The player adds (2026-10-21) that taking the trousers off in the inventory **before** a swap and putting them on after already worked in an earlier manual try; 0.2.3's steps 5 and 6 repeat it with the app's buttons. If it holds both ways, H2b's refresh for V wraps the swap: take off what V wears from the swapped archive, swap, put it back (`archives.reload` with a refresh option), rather than refreshing after the swap.

**Likely cause of the one-way result** (the player, 2026-10-21): A is B with the trousers' meshes removed, so the base game's meshes come through; those mesh paths are in B and not in A. RED Hot Tools drops the cached resources of the files in the archive it loads (read from its source, "Hot-loading archives (#12)" above). Swapping A back loads an archive without those paths, so their cache entries, which hold B's meshes, are not dropped, and a re-equip finds them; the inventory preview may load them another way (unverified). Taking the item off before the swap lets B's meshes go before the swap, so the next load reads the base game's. If this holds, H2b must also drop the cache entries of paths the old archive had and the new one lacks: REDnode can find them by comparing the two archives' file tables (`archive-index.js`, hashes), and drop them through RED Hot Tools' `ReloadResources` or the SDK's `ResourceLoader` (to be checked). A test: an A that keeps the meshes, copies of the base game's, so both archives hold the same paths.

### H2a: clean test archives and the crash matrix

Agreed with the player on 2026-10-21. The EDGEmat test archives came from a larger project, so their contents could cause problems of their own. The player is making new trouser mods only for these tests. Every version keeps the same archive name, so a swap replaces the archive.

| Version | Contents | Tests |
|---|---|---|
| **V1** | One base-game garment, with only its texture overridden (look 1) | Baseline |
| **V2** | The same file list as V1, with a different texture (look 2) | New content at paths the game already loaded |
| **V3** | V2 plus files V1 and V2 lack, such as a mesh override | Paths only the old archive has (V3 to V1): the one-way case |

No `.xl` file, TweakXL, ArchiveXL or sound in any of them.

Some H2a sessions crashed at their first swap, and the cause is still open. To learn what contents and conditions lead to a crash, each run changes **one thing** from a run that worked. When a run crashes, `rednode-faults.log` has the first faults of the 15 s watch around the swap. It may be empty: the sound pak crashes left nothing there either.

| Run | Changes from the baseline | Answers |
|---|---|---|
| 1 | Baseline: V1 to V2 to V1, worn, in gameplay | Do same-list texture swaps hold? |
| 2 | V2 to V3 to V1 | Paths that leave with the old archive (cache entries kept) |
| 3 | Inventory open during the swap | The first H2a crash was in the inventory |
| 4 | Ten or more swaps in a row | Earlier crashes came after a few swaps |
| 5 | The item not worn at the swap | Whether a worn item's held resources matter |
| 6 | A mesh change at the same paths (V2 with a different mesh) | Mesh content against texture content |
| 7 | Another garment mod installed (like the Fia leggings) | Conflicts with another mod |

Not every run needs its own session. Runs 1 and 2 go together, and the others are added once those hold. On a crash, send `rednode-faults.log`, `rednode-overlay.log` (or `rednode-overlay.prev.log` if the game was started again), the crashed session's plugin log and RED Hot Tools' log.

### H2a clean archives: test (runs 1 and 2)

Runs 1 and 2 of the crash matrix above, in one session. On the laptop with REDnode 0.26.15 (or 0.26.16), RED Hot Tools, Codeware, Equipment-EX, the Test timer and Refresh test 0.2.3. Game 2.31.

**Before you start, with the game closed:**

- Put **V1** in `archive\pc\mod`. Take out every older test archive of the same garment, including the `EDGEmat_M3` ones RED Hot Tools moved into `archive\pc\mod` in earlier sessions. `archive\pc\hot` empty.
- Keep V1, V2 and V3 in their own folders, for their full paths.
- Optional: send the file lists of V1, V2 and V3 first, to check that V1 and V2 match and V3 only adds.

**Steps:**

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Load a save wearing the garment (V1), no menu open. **F10**, switch on **Refresh test**, and type the slot's **full** name into the slots field: `OutfitSlots.LegsMiddle` for Equipment-EX's Legs Middle (a short name like `LegsMiddle` works only after a **Scan**). **Mark**.
2. Look at V's legs. Swap **V2**, then press **Off and on**. V2? **Mark**.
3. Swap **V1**, then press **Off and on**. V1, or still V2? **Mark**.
4. Swap **V2**, then press **Off and on**. V2? **Mark**.
5. Swap **V3**, then press **Off and on**. V3? **Mark**.
6. Swap **V1**, then press **Off and on**. V1, or anything of V3 left? **Mark**.
7. Only if step 6 kept anything of V3: press **Take off**, wait about 10 seconds, press **Put back**. V1? **Mark**.
8. Open the inventory: does the preview show the same version as V? Close it. **Mark**.
9. Quit the game. Send `rednode-mods.log`, the plugin log of this session and the RED Hot Tools log. After a crash, also `rednode-faults.log` and `rednode-overlay.log` (or `rednode-overlay.prev.log` if the game was started again). Take the swapped archive out of `archive\pc\mod` before the next session.

| Step | Answers |
|---|---|
| 2, 3 | Same file list both ways. If step 3 shows V1, the one-way result of 0.2.2 came from paths A lacked |
| 5, 6 | Paths only the old archive has (V3's extra files). Expected to keep something of V3 if the cause holds |
| Any crash | Which swap, and what it changed |

### H2 parked (2026-10-22)

The player ran swaps of two new trouser versions on the laptop (2026-10-22, 10:06 to 10:21, REDnode 0.26.15 with Refresh test 0.2.3). Several sessions crashed. In the first, a swap of `EDGEmatB.archive` took 671 ms, and the next **Re-attach** got no answer from the game within 5 seconds before the session ended. The app also still had trouble finding the trousers' slot. Equipment-EX and an instant wardrobe switcher mod were both installed, and either may play a part (unverified). No fault log was sent.

Parked by the player the same day, to think about the approach before going on. One idea the player raised: go deeper into the game's data structures and build a patch that can stop the game and bring its loaded resources and the GPU's buffers back in step during a swap. Plain archive swaps through `archives.reload` (H1) are not affected. Pick H2 up again from the crash matrix and the clean archives test above. The owner then asked for a research effort toward a hot swap patch: [Hot swap research](hot-swap-research.md), which also reads the crash reports of that day (every crash came with a second copy of the game running, or without a swap).

### H2 resumed: test with the fixed RED Hot Tools

Agreed with the player on 2026-10-22, after the swap crashes were traced to RED Hot Tools and fixed (docs/hot-swap-research.md): the goal is a seamless appearance swap on what V wears, with taking the item off and putting it back as the acceptable fallback. On the laptop, `Cyberpunk 2077 - Copy`, REDnode 0.26.19, RED Hot Tools 1.3.0+edgemodders.1, Refresh test 0.2.3, Equipment-EX. Versions 1 and 2 are the player's `EDGEmatA.archive` pair, which share only 2 of their 9 paths (the case that went one way on 2026-10-21).

The fault watch runs for 15 seconds after each swap, so the Re-attach in step 2 comes within that time: the crash at 12:24 came after a Re-attach outside it.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. With the game closed: version 1 in `archive\pc\mod` as `EDGEmatA.archive`, `archive\pc\hot` empty. Start the game once, load the save wearing the trousers (version 1) in Legs Middle. **F10**, **Refresh test**, type `OutfitSlots.LegsMiddle` into the slots field. **Mark**.
2. Swap **version 2**. Watch V's legs for about 5 seconds: did they change by themselves? Then press **Re-attach** at once (within 15 seconds of the swap). Changed? Crash? **Mark**.
3. Press **Reset look**. Changed? **Mark**.
4. Press **Off and on**. Version 2? **Mark**.
5. Swap **version 1**, then press **Off and on**. Version 1, or still version 2? **Mark**.
6. Press **Take off**. Swap **version 2**. Press **Put back**. Version 2? **Mark**.
7. Press **Take off**. Swap **version 1**. Press **Put back**. Version 1? **Mark**.
8. Open the inventory: does the preview match V? Close it. **Mark**.
9. Quit. Send `rednode-mods.log`, the plugin log, `rednode-overlay.log`, the RED Hot Tools log and `rednode-faults.log`, and after a crash the newest folder in `%LOCALAPPDATA%\REDEngine\ReportQueue\`.

### H2 resumed: results

2026-10-22 at 13:31, on the laptop, `Cyberpunk 2077 - Copy`, REDnode 0.26.19, RED Hot Tools 1.3.0+edgemodders.1, Refresh test 0.2.3, the `EDGEmatA.archive` pair (2 of 9 paths shared). Five swaps, each 72 to 82 ms, **no crash**, 0 faults. The player's notes and the Mod log:

| Step | Action | Result |
|---|---|---|
| 2 | Swap version 2 (13:33:01), wait | No change by itself |
| 2 | **Re-attach** (`RefreshAttachment`, 13:33:22, 21 s after the swap, outside the fault watch) | No change, **no crash** |
| 3 | **Reset look** (`ResetItemAppearance`, 13:34:12) | **Changed to version 2, with the item still worn** |
| 4 | Swap version 2 again, **Off and on** | Version 2 |
| 5 | Swap version 1, **Off and on** | **Version 1**: both directions work now |
| 6 | **Take off**, swap version 2, **Put back** | Version 2 |
| 7 | **Take off**, swap version 1, **Put back** | Version 1 |
| 8 | Inventory preview | Matches V |

What it means:

- **`ResetItemAppearance` on the worn item shows a swapped archive's version without taking the item off**: the seamless swap the owner asked for, seen once (version 1 to 2). On 2026-10-21 it did nothing; the RED Hot Tools lookup bug, which can leave a replaced archive half loaded, is the likely reason (unverified).
- The one-way result of 2026-10-21 is gone: **Off and on** worked both ways with a pair that shares only 2 of 9 paths.
- Re-attach did not crash this time, but ran outside the fault watch and changed nothing; it is not needed.

Next: confirm **Reset look** both ways and repeatedly ("H2b-0: Reset look both ways"), then build it into `archives.reload`.

### H2b-0: Reset look both ways: test

Same setup as above.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Version 1 installed, load the save wearing the trousers. **F10**, **Refresh test**, type `OutfitSlots.LegsMiddle`. **Mark**.
2. Swap **version 2**, then press **Reset look**. Version 2, still worn? **Mark**.
3. Swap **version 1**, then press **Reset look**. Version 1? **Mark**.
4. Repeat steps 2 and 3 twice more (version 2, 1, 2, 1), each swap followed by **Reset look**. Any time it did not change? **Mark**.
5. Look at the trousers closely, and from the side: any part that kept the old version (another mesh, a seam, the waistband)? **Mark**.
6. Quit. Send `rednode-mods.log`, the plugin log and `rednode-faults.log`.

### H2b-0: results

2026-10-22 at 13:41, on the laptop, same setup. **Passed**: six swaps (versions 2, 1, 2, 1, 2, 1), each followed by **Reset look** (`ResetItemAppearance`, 16 to 17 ms in the game), and each time the player's note says the new version showed, with the trousers worn throughout. No crash, 0 faults.

### H2b: what V wears refreshes after a swap (REDnode 0.26.20)

Built on 2026-10-22. After a swap that took, `archives.reload` applies the appearance of every piece of clothing V wears again, so it shows the new version without being taken off.

| Part | What |
|---|---|
| Slots | The base game's clothing slots (`AttachmentSlots.Head`, `Eyes`, `Chest`, `Torso`, `Legs`, `Feet`, `Outfit`, `UnderwearTop`, `UnderwearBottom`) and Equipment-EX's 54 extra slots (`OutfitSlots.*`, the names from its `OutfitConfig.OutfitSlots()`, MIT). Equipment-EX is not needed: a slot the game does not have holds nothing |
| Calls | `GetItemInSlot` for every slot, then `GetItemID`, `GetItemAppearance`, and `ResetItemAppearance` for each item found, each step sent at once so the plugin runs it in one frame. Items wearing an `empty_appearance_*` (the base items Equipment-EX hides) are left alone, so the refresh never shows them |
| API | `archives.reload(files, { refresh })`, default `true`; the answer's `refreshed` lists each item's slot and appearance. The MCP tool `archives_reload` takes `refresh` too. The host log and the Mod log say what was refreshed |
| Mock game | A probe package swapped an archive with V wearing a jacket (`AttachmentSlots.Torso`), trousers in `OutfitSlots.LegsMiddle` and a hidden base `Legs` item: the jacket and trousers were reset, the hidden item was not, in 12 to 21 ms; with `{ refresh: false }` nothing was reset |

### H2b: test

On the laptop, `Cyberpunk 2077 - Copy`, REDnode 0.26.20 (update zip over 0.26.19), RED Hot Tools 1.3.0+edgemodders.1, Equipment-EX. V wearing the trousers and some other clothing.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Version 1 installed, load the save. **F10**, **Refresh test**. **Mark**.
2. Swap **version 2**, and press **nothing else**. Do the trousers show version 2 by themselves now? **Mark**.
3. Swap **version 1**. Version 1? **Mark**.
4. Swap version 2, then version 1 once more. **Mark**.
5. Look at V's other clothing: did anything else change, flicker, or did an item Equipment-EX hides show up? **Mark**.
6. Open the inventory: does the preview match V? Close it. **Mark**.
7. Quit. Send `rednode-mods.log` (it lists "refreshed what V wears (...)" after each swap), `rednode-overlay.log` and `rednode-faults.log`.

### H2b: results

2026-10-22 at 13:56, on the laptop, `Cyberpunk 2077 - Copy`, REDnode 0.26.20, RED Hot Tools 1.3.0+edgemodders.1, Equipment-EX. **Passed**: four swaps (versions 2, 1, 2, 1) with **no button pressed after them**, and each time the player's note says the trousers showed the new version. Step 5: "Everything looks normal"; step 6: the inventory matches. No crash, 0 faults.

| Swap | Refreshed | Time |
|---|---|---|
| 13:58:11 | 5 items, all in Equipment-EX's slots: `OutfitSlots.Head`, `Wreath`, `TorsoInner`, `LegsMiddle`, `Feet` | 348 ms |
| 13:58:41, 13:59:11, 13:59:31 | 9 items: the same 5, and the base `AttachmentSlots.Head`, `Eyes`, `Chest`, `Feet` | 335 to 338 ms |

Found: before the first refresh, the base items Equipment-EX hides wore `empty_appearance_default`, so they were skipped; afterwards they read their own appearances, so the next refreshes reset them too. Nothing hidden showed up (the player's step 5), but resetting items Equipment-EX hides is a risk (the H2a run of 2026-10-21 saw a Reset look give hidden items back their looks). A refinement to decide: when V wears anything in Equipment-EX's slots, leave the base clothing slots out of the refresh. The refresh takes about 340 ms in the game against 12 to 21 ms in the mock game: four steps, each waiting for the game thread's next frames.

### H2b refinement: Equipment-EX's hidden items left alone (REDnode 0.26.21)

Agreed with the owner on 2026-10-22. When V wears anything in Equipment-EX's slots (`OutfitSlots.*`), the refresh leaves the base clothing slots out: Equipment-EX shows what V wears through its own slots and hides the base items, and applying a hidden item's appearance again could show it. Without Equipment-EX, or with nothing in its slots, the base slots are refreshed as before. In the mock game: with a trousers item in `OutfitSlots.LegsMiddle` and a jacket in the base `Torso` slot, only the trousers were refreshed; with no `OutfitSlots` item, the base `Torso` and `Legs` items were.

Decided the same day: H2 stops here for now. **H2c** (things in the world: NPCs, props) comes after the ink API, and synchronizes with EDGEbuilder, so scenes built in EDGEbuilder (NPCs, props and the rest) and stored there can be loaded into the game from EDGEbuilder.

### H2b refinement: test

On the laptop, `Cyberpunk 2077 - Copy`, REDnode 0.26.21 (update zip over 0.26.20), RED Hot Tools 1.3.0+edgemodders.1, Equipment-EX, V wearing the trousers and other clothing.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step. Type what you saw into its note before each **Mark**.
1. Version 1 installed, load the save. **F10**, **Refresh test**. **Mark**.
2. Swap **version 2**, then **version 1**, then **version 2**, with no other button. Each time: the new version shows? **Mark**.
3. Look at V's clothing: anything Equipment-EX hides showing, or anything else changed? **Mark**.
4. Quit. Send `rednode-mods.log`: each "refreshed what V wears (...)" line should list only `OutfitSlots.*` slots.

### H2b refinement: results

2026-10-22 at 15:31, on the laptop, `Cyberpunk 2077 - Copy`, REDnode 0.26.21, RED Hot Tools 1.3.0+edgemodders.1, Equipment-EX. **Passed.** Before the run the player also put a pair of shorts in the base game's Legs slot, under Equipment-EX's trousers, as a visible check.

| Swap | Refreshed | Whole swap |
|---|---|---|
| 15:33:52, version 2 | 5 items, all in Equipment-EX's slots: `OutfitSlots.Head`, `Wreath`, `TorsoInner`, `LegsMiddle`, `Feet` | 893 ms |
| 15:34:24, version 1 | the same 5 | 459 ms |
| 15:34:37, version 2 | the same 5 | 460 ms |

No base `AttachmentSlots.*` item was refreshed in any swap (0.26.20 reset `Head`, `Eyes`, `Chest` and `Feet` from its second swap on). The player: each version showed, the shorts in the base Legs slot never showed through, and everything looked normal. No crash. The first swap of a session takes longer (893 ms against about 460 ms after it).

H2 stops here, as decided with the owner on 2026-10-22: H2c (things in the world: NPCs, props, synchronized with EDGEbuilder) comes after the ink API.

### H2b limit: the inventory preview keeps the old look (parked)

Found by the player on 2026-10-22 with REDnode 0.26.21: a swap made **while the inventory screen was open** did not crash and V showed the new trousers, but the inventory's preview of V kept the old ones, also after leaving the inventory and opening it again. Unequipping and equipping them again in the inventory showed the new version. Parked with the owner the same day, to come back to with H2c.

Why (from the game API dump; the persistence is unverified): the preview is a second character, not V. `gameuiInventoryPuppetPreviewGameController` (script name `inkInventoryPuppetPreviewGameController`) holds it, `GetGamePuppet()` returns it (a whandle), and the game gives it copies of V's items through `TransactionSystem.GivePreviewItemByItemID`. The refresh resets only V's items. The preview seems to stay alive once the inventory has been opened, which would explain why the H2b run's step 6 matched: that session opened the inventory only after its swaps. A check: load a save, swap without opening the inventory, then open it; the new version should show.

No game system hands out the inventory preview's controller (the character creation one has `GetPuppetPreviewGameController`, the inventory one has none), so the host cannot reach it through `api` alone.

The fix plan:

1. A small redscript hook (`@wrapMethod` on the inventory preview controller's `OnPreviewInitialized` and `OnUninitialize`) that records the controller in a weak handle a REDnode script system returns.
2. In `refreshWorn`, when that controller is alive, `GetGamePuppet()`, read the preview character's items in the same slots and call `ResetItemAppearance` on them too (unverified that it works on the preview as it does on V).
3. Check the script with redscript-cli against a copy of `r6/cache/final.redscripts`, with and without Codeware's scripts.
4. An in-game test: swap with the inventory open, then with it closed after opening it once.

Photo mode and the wardrobe preview (`gameuiWardrobeSetPreviewGameController`) have their own copies of V and likely need the same step. Until then: swap outside the inventory, or unequip and equip the item again in the inventory.

This plan is replaced by [H2b preview: plan](#h2b-preview-plan) (2026-10-26): the game's own scripts show a way to the preview that needs no hook.

### H2b preview: plan

Asked for by the owner on 2026-10-26: make the inventory's preview of V show a swapped garment too, with the same logic the refresh uses on V. Proposed and **agreed with the owner** the same day. The spike passed on 2026-10-27 ([results](#h2b-preview-test-results-2026-10-27-passed)). Found by reading the game's scripts (decompiled with redscript-cli into the scratchpad, never committed) and Equipment-EX's scripts (MIT).

**What the game does:**

| Finding | Where |
|---|---|
| The preview character belongs to the in-game menu controller, `gameuiInGameMenuGameController`. `GetPuppet(n"inventory")` (native, on `gameuiBaseMenuGameController`) returns it as a strong handle. `OnPuppetReady` dresses it with preview copies of V's items (`GivePreviewItemByItemID`) | The game's `OnPuppetReady` |
| The game refreshes the preview in two ways. (1) The wardrobe sends `ResetItemAppearanceInSlotDelayEvent { slotID }` to V next frame (`DelayedResetItemAppearanceInSlot`); the in-game menu controller answers by calling `ResetItemAppearance(puppet, item in that slot)`. (2) `EquipmentSystemPlayerData.ResetItemAppearance(area, force)` resets V's item and posts a paperdoll update on the `UI_Equipment.lastModifiedArea` blackboard; the controller's `OnEquipmentChanged` then resets the same item on the preview | The game's `OnResetItemAppearanceInSlotDelayEvent`, `OnEquipmentChanged` |
| REDnode's refresh calls `TransactionSystem.ResetItemAppearance` on V directly, which sends neither. That is why the preview keeps the old look | `refreshWorn` in main.js |
| Equipment-EX dresses the preview in the same `OutfitSlots.*` (`AddItemToSlot(puppet, slot, previewID)`), so a reset per slot on the preview covers its items too. Its paperdoll update skips an item already in the slot, so route (2) would not refresh its slots | Equipment-EX's `EquipPuppetParts`, `UpdatePuppetFromBlackboard` |
| The game's answer to the event does not check that the preview exists. Sent with no preview, it would call the transaction system with an empty game instance (crash unverified) | `OnResetItemAppearanceInSlotDelayEvent` |
| Codeware's `GameInstance.GetInkSystem().GetLayer(n"inkMenuLayer").GetGameController()` should return the in-game menu controller, so no redscript hook is needed (unverified) | Codeware 1.21's `inkSystem` |

**The approach:** after the refresh resets V's items, `refreshWorn` finds the in-game menu controller through Codeware's menu layer and calls `GetPuppet("inventory")`. When there is a preview, it resets the preview's item in each slot it refreshed on V, skipping `empty_appearance_*` as on V. This is the same step as the game's own event handler, but with a check that the preview exists. The answer gains `preview: { items }`, or a note when there is no preview or no Codeware. Without Codeware the refresh stays as it is today.

**Open questions the spike answers:**

| # | Question | If no |
|---|---|---|
| U1 | Is the menu layer's controller the in-game menu controller? | A small redscript wrap of its `OnPuppetReady` that keeps the preview in a REDnode script system (the old plan, moved to this controller) |
| U2 | Does `GetPuppet("inventory")` return the preview while the inventory is closed, after it was opened once? | The host remembers the slots swapped since the inventory was last open and refreshes the preview the next time it opens |
| U3 | Does `ResetItemAppearance` on the preview show the swapped version, as it does on V? | Take the item off the preview and put it back (`RemoveItemFromSlot`, `AddItemToSlot`), as an unequip and equip in the inventory does |
| U4 | Does the game's event (route 1) do the same as the direct call? | Keep the direct call; the event is only a comparison |

**Phases:**

| Phase | What | Where it runs |
|---|---|---|
| PV-a Spike | Refresh test 0.3.0, section 5: **Find preview** (the controller's type, the preview, what it wears, and Equipment-EX's preview for comparison), **Reset preview** (the direct call) and **Game event** (route 1, only when a preview exists). Through `api` only, so no REDnode build | Steps 1 to 5 on game 2.5 with REDnode 0.40.1 (no swap). Steps 6 to 9 in the 2.31 backup with REDnode 0.37.0 and RED Hot Tools, the only place a swap works today |
| PV-b Build | The preview step in `refreshWorn` in the way the spike chose, `preview` in `archives.reload`'s answer, a changelog line | Built on 2.5. Its swap check waits for RED Hot Tools on 2.5; until then, a check that the step runs and finds the preview |
| Later | Photo mode's copy of V, the wardrobe screen's preview, Equipment-EX's own wardrobe screen | |

### H2b preview: test

**PV-a, Refresh test 0.3.0.** Needs Codeware. Steps 6 to 9 also need RED Hot Tools and two versions of a garment V wears, such as the H2a trouser archives (V1 and V2, the same file list).

0. Switch on the **Test timer** in the launcher and press **Start**. Press **Mark** after each step.
1. Load a save. In the launcher, switch on **Refresh test** and its **Allowed** switch for swapping archives. On game 2.5 the launcher says it needs RED Hot Tools: it still runs, and steps 1 to 5 do not swap. Put on the test garment if you are in the 2.31 backup. **Mark**.
2. Without opening the inventory, press **Scan**, then **Find preview**. Expected: the menu layer controller's type (`gameuiInGameMenuGameController` hoped for), and whether a preview exists yet. **Mark**.
3. Open the inventory (**I**), press **F10**, press **Find preview**. Expected: a preview, with what it wears. If Equipment-EX is installed, its preview should have the same id. **Mark**.
4. Close the inventory, press **F10**, press **Find preview**. This answers U2: is the preview still there? **Mark**.
5. Open the inventory, press **F10**, then press **Reset preview** and **Game event**. Expected: no crash, and the preview keeps its look (nothing was swapped). **Mark**. On game 2.5, stop here.
6. In the 2.31 backup, with V wearing V1 and the inventory open: press **F10**, type the archive and press **Swap** with V2's file. Expected: V shows V2 (the refresh), the preview still V1 (the bug). **Mark**.
7. Press **Reset preview**. Look at the preview: V2? (U3) **Mark**.
8. Swap V1 back, then press **Game event**. Look at the preview: V1? (U4) **Mark**.
9. Close the inventory. Swap V2, press **Find preview**, and **Reset preview** if it found one. Open the inventory: V2? **Mark**.

### H2b preview: test results (2026-10-27, passed)

Run on the laptop's 2.31 game (`Cyberpunk 2077 - Copy`) with REDnode 0.37.0, RED Hot Tools 1.3.0+edgemodders.1, Codeware and Equipment-EX; the swapped archive was `EDGEmatA.archive` (versions A and B). Times from the Test timer's marks; menu open and close read from the plugin's `REDnodeInk.root` events (4 roots kept with the menu open, 3 without).

| Step | What happened |
|---|---|
| 2 | Not answered: **Find preview** was pressed while **Scan** was still running (8.5 s for 354 slots), and the app refused it. Whether a preview exists before the inventory was first opened is still unknown |
| 3 | Menu open: the menu layer's controller is `gameuiInGameMenuGameController` (U1 yes); the preview is an `NPCPuppet` (entity 11431816) wearing the same six `OutfitSlots.*` items as V, in their third-person appearances (`&TPP` where V's are `&FPP`). Equipment-EX's own `PaperdollHelper.GetPuppet()` answered none |
| 4 | Menu closed (root count back to 3 at 07:19:51), **Find preview** at 07:20:05 found the same preview, entity 11431816 (U2 yes: it outlives the menu) |
| 5 | **Reset preview** reset the six items in 601 ms with no fault and no visible change. **Game event** failed before sending anything: `DelaySystem.DelayEventNextFrame` has three overloads, and `api` asks for the full name |
| 6 | Swap to B with the menu open: 74 ms; REDnode's refresh reset V's six `OutfitSlots.*` items; V showed B and the preview kept A (the bug, as expected) |
| 7 | **Reset preview** (517 ms): the preview showed B (U3 yes) |
| 8 | Swap back to A, then **Game event**: it failed again on the overload, so the preview kept B ("No"). U4 not answered; not needed, since the direct call works |
| 9 | Menu closed (07:24:14), swap to B, **Find preview** found the same preview, **Reset preview** (637 ms), then the inventory opened on B ("yes") |

Three swaps, 0 faults in each watch, a clean quit.

**What it decides for PV-b:**

| Question | Answer | For the build |
|---|---|---|
| U1 Reach | Codeware's `inkMenuLayer` controller is the in-game menu controller | No redscript hook |
| U2 Lifetime | The preview outlives the closed menu, same entity | Reset it whether the menu is open or closed |
| U3 Reset | `ResetItemAppearance` on the preview shows the swapped version | The direct call, the same as on V |
| U4 Game event | Not run (overload) | Not used |
| Time | About 100 ms an item through `api`, one call at a time | Do it in the host after V's resets, inside the same refresh; the preview's items are read per slot from the preview itself, since its item ids differ from V's |
| No preview yet | Unknown (step 2) | Skip with a note when `GetPuppet` answers none; the inventory dresses a fresh preview when it opens |

### H2b preview: built (PV-b, REDnode 0.40.2)

Built on 2026-10-27. After `refreshWorn` resets V's items, `refreshPreview` in main.js finds the preview (Codeware's `inkMenuLayer`, its game controller, `GetPuppet("inventory")`) and resets the preview's items in the slots refreshed on V, skipping `empty_appearance_*`. Each step's calls go out at once, as for V, so it costs a few frames, not the spike's 100 ms an item. `archives.reload` answers `preview: { items, note? }`; the host log and the Mod log say what was refreshed. Checked against a stand-in bridge (scratchpad `paperdoll/check.mjs`: a preview, none, no Codeware).

**Its check waits for a swap on game 2.5** ([H3](#h3-rednodes-own-hot-loader-plan) or RED Hot Tools): REDnode 0.40.2 runs only on 2.5, and on 2.5 nothing swaps yet. Until then, Refresh test 0.3.0's steps 2 to 4 on 2.5 with 0.40.1 or 0.40.2 show whether 2.5 finds the preview the same way (unverified on 2.5). Then, once RED Hot Tools supports 2.5: swap a worn garment with the inventory open and with it closed, with no button pressed; the preview should show the new version, and the Mod log should say "refreshed the inventory's preview of V".


### H2b preview: on its own (#28, REDnode 0.49.1)

Found by EDGEmat's Wardrobe Designer on 2026-10-30 ([#28](https://github.com/Edgemodders/REDnode/issues/28)): with the inventory open and V's clothes in the base slots, V's own items read `empty_appearance_default` (unverified why; the game seems to hide V while the preview shows the clothes), so `refreshWorn` left them out, and `refreshPreview` ran only for the slots refreshed on V: nothing was refreshed. With Equipment-EX the items sit in `OutfitSlots.*` and keep their appearance, which is why H3a's swaps refreshed both.

Since 0.49.1 `refreshPreview` reads the preview's own items in every clothing slot and resets each that shows, with the same rules as V's (`shownItems` in main.js: with Equipment-EX's slots in use the base slots are left out, and `empty_appearance_*` items are skipped), whatever V's showed. Checked against a stand-in bridge (scratchpad `w28/check.mjs`, 7 checks; the issue's case fails on 0.49.0's code). Open: whether V's own items show the new version when the inventory closes after a swap made with it open (the game applies their appearance again then; unverified).

## H3 REDnode's own hot loader: plan

Asked for by the owner on 2026-10-27: RED Hot Tools has no build for game 2.5 (upstream unchanged since 2026-10-20), so every swap feature (H1 to H2c) is untestable on 2.5. REDnode swaps archives itself, with the game's own functions, and no longer needs RED Hot Tools. This is the fallback agreed on 2026-10-17 ("try RED Hot Tools first and make our own if it gives trouble"). **Agreed with the owner on 2026-10-27**, with the name REDswap and the plugin shipped beside REDnode's; H3a is built ([H3a: built](#h3a-built-rednode-0410)).

**What the static reading of the 2.5 exe found** (2026-10-27; `dumpbin` and Python helpers in the scratchpad, game code never committed):

| Finding | Detail |
|---|---|
| 2.5 has its own content reload, but not a hot swap | `gameEngine.cpp` runs a chain of jobs: `ReloadArchivesAndTweakDB`, `ReloadGameModService`, `ReloadGameFramework`, `ReloadLocalizationAndAudio`, `ReloadRenderResources`, `ReloadDLCSystem`, `ReloadInkWidgetOverrides`, `ReloadGameDefinitions`, `EngineReloadFinished`. It serves Phantom Liberty installs and mod.io mods; the scripts show its mod popup only from the main menu (`SingleplayerMenuGameController`). It rebuilds the game framework, so it cannot run in a loaded save |
| The archive loader is still there, under a new id | The function at `+0x22d7bd0` (address-list hash 3573367139) holds 2.31's loader's messages ("Failed to create the archive %hs", "Could not open archive %hs for reading"); 2.31's was hash 2517385486, missing from 2.5's list. Same six arguments (depot, group, paths, loaded resources, a 0 or 1 for "load into memory", a byte 2), called the same way by the game; 2.5 adds a success flag on return |
| The structures did not change | `Archive` is still 0x50 bytes (`DestructArchives` steps by 0x50 in both); RED4ext.SDK's 2.5 update (5246e65, by psiberx) changed only the mod group's scope number (4 to 6) |
| Every other function a swap uses is in 2.5's address list | The async file handle cache, the resource loader and bank, `DestructArchive(s)`, `RequestResource` |

**The approach:** port RED Hot Tools' archive swap (MIT, by psiberx; credited, with its license notice beside the code) into a small RED4ext plugin of its own, **REDswap**, built from this repo (`native/redswap/`) beside REDnode's plugin and installed with it, as an adjacent file in the same build and player zip (`red4ext/plugins/REDswap/REDswap.dll`; the owner's choice, 2026-10-27). It registers global native functions, `REDswap_Version`, `REDswap_Check` and `REDswap_Swap`, that the game's scripts and REDnode's `api` can call, as RED Hot Tools' `RedHotTools.ReloadArchives()` was, so the host keeps calling it through `rtti.call` and other tools could call it too. Its swap:

1. On the game thread, find the depot's mod groups (scope `Mod`).
2. Close the system handles of the archives being replaced, copy the new files into `archive/pc/mod` (same name: replace; new name: add), reopen the handles, and call the loader into a temporary group, then merge it into the mod group by exact path (our lookup fix, HP0).
3. Drop the loaded resource paths from the resource loader and bank, so the next request reads the new file.
4. Copy `.xl`, `.yaml` and `.yml` files too, and call `ArchiveXL.Reload` when ArchiveXL is there.

The host's `archives.reload` then calls `REDswap` instead of RED Hot Tools: the same answer, the same checks (H1b's refusal list, the sound hold and index reload of H1d, the refresh of V, the preview and the world after it). The `archives` permission, the MCP tool and the apps do not change. RED Hot Tools stops being a requirement; when it is installed too, its folder watcher could swap the same file, so REDnode's swaps never touch `archive/pc/hot`.

**Not ported:** RED Hot Tools' ink widget library merge (it keeps live ink widget resources and fills them with the new data next frame). REDnode drops those too; an open ink screen using a swapped widget keeps the old one until it is built again (unverified).

**Phases:**

| Phase | What | Test |
|---|---|---|
| H3a Loader | The REDswap plugin (the swap, addresses by hash through RED4ext, a refusal when an address is missing, its own log in `red4ext/logs`), built and deployed with REDnode and added to the player zip; the host switched to it; a version raise (REDswap got its own version, 1.0.0, and its own Nexus page on 2026-10-27: [REDswap](redswap.md)) | On 2.5: a plain archive swapped in a loaded save (new and replaced), then the test garment with V's refresh and the preview (PV-b), each with the fault watch |
| H3b The rest on 2.5 | The swap paths that waited for RED Hot Tools: H2c-b's world refresh (spawns and entities near V) and a sound pak swap (H1d) | On 2.5, steps from their earlier tests |
| Later | REDcode #11 and Sound Tools' Hot swap through REDnode only; the docs and Nexus page without RED Hot Tools | |

**Risks:** the swap runs inside the game's resource code with no RED Hot Tools to compare against on 2.5; a wrong guess crashes the game (the fault watch and the exit hooks of HP0 log where). 2.31 keeps RED Hot Tools: REDnode 0.40.x runs only on 2.5.

### H3a: built (REDnode 0.41.0)

Built on 2026-10-27; passed in game the same day ([results](#h3a-test-results-2026-10-27-passed)).

| Part | What |
|---|---|
| `native/redswap/` | `main.cpp` (the plugin: `REDswap_Version`, `REDswap_Check`, `REDswap_Swap(files)` with paths separated by a bar, answering JSON; a line at the first frame saying whether it can swap), `swap.cpp` (the port), `LICENSE-RedHotTools.txt` |
| Checks before anything changes | Each game function is looked up through `RED4ext_ResolveAddress` itself, so a missing one refuses the swap instead of closing the game; the loader's first bytes must be 2.5's; the file cache must hold each replaced archive under its own path at its handle (the cache's layout check) |
| Differences from RED Hot Tools | Files are copied, not moved, so the source stays; a replaced archive is found by its exact path; live ink widget resources are dropped, not refilled |
| The host | `archives.reload` calls REDswap when it is loaded (`via: "redswap"`), RED Hot Tools otherwise; `"swapWith": "redhottools"` in the host's settings.json forces RED Hot Tools. No hot folder with REDswap |
| Build and install | `native/CMakeLists.txt` builds `REDswap.dll` and stages it in `dist/red4ext/plugins/REDswap`; `tools/deploy-native.ps1` and the player zip install it beside REDnode, with RED Hot Tools' license and a line in THIRD-PARTY-NOTICES.txt |
| Also | Refresh test 0.3.1 no longer requires RED Hot Tools; a function name that is one overload's full name picks it (Game event failed on `DelayEventNextFrame` in the preview spike) |

Only the build is checked: both plugins compile with no warnings and the native tests pass. The loader's first bytes and the file cache's paths table were checked against the 2.5 exe by reading it; nothing ran in the game.

### H3a test

Game 2.5 with REDnode 0.41.0: the update zip `REDnode-0.41.0-H3-update.zip` (REDnode.dll, the host's app.asar, sdk and runtime, `red4ext/plugins/REDswap`, Refresh test 0.3.1) extracted over REDnode 0.40.1. Needs Codeware and the test garment's two versions (V1 and V2 of `EDGEmatA.archive`, the same file list), V1 installed in `archive/pc/mod` and worn. RED Hot Tools is not needed; leave it out.

0. Switch on the **Test timer** in the launcher and press **Start**. Press **Mark** after each step.
1. At the main menu, before loading: nothing to do; REDswap writes whether it can swap to `red4ext/logs/redswap-*.log`. Load a save. In the launcher, switch on **Refresh test** and its **Allowed** switch for swapping archives. Put on the V1 trousers. **Mark**.
2. Press **Scan** and wait for its line (about 9 s). **Mark**.
3. Swap V2 (type V2's full path, **Swap**) with the inventory closed. Expected: no crash; the Mod log says the archive was reloaded and V's slots refreshed; V shows V2. **Mark**.
4. Open the inventory (**I**). Expected: the preview shows V2 (the inventory builds it fresh or REDnode refreshed it). **Mark**.
5. With the inventory open, swap V1 back. Expected: V and the preview both show V1 with no button pressed (PV-b). **Mark**.
6. Close the inventory, swap V2 again, open the inventory. Expected: V2 on V and the preview. **Mark**.
7. Swap an archive that is not installed yet (any small mod archive not in `archive/pc/mod`, by full path). Expected: added, no crash. **Mark**.
8. Quit the game. Send `red4ext/logs/redswap-*.log`, `rednode-mods.log`, `rednode-overlay.log`, the newest `rednode-*.log` and `rednode-faults.log` if there is one.

### H3a test: results (2026-10-27, passed)

Run on the dev PC's fresh 2.5 install, deployed from EDGEdeck (RED4ext 1.31.0, redscript 0.5.32, ArchiveXL 1.28.0, Codeware 1.21.1, TweakXL 1.12.0, Equipment-EX 1.2.10; no RED Hot Tools, no CET), with REDnode 0.41.0 and REDswap deployed by `deploy-native.ps1`. The trousers (`Items.Pants_01_basic_01`, appearance `l1_pants_01_basic_01_`) worn in Equipment-EX's `OutfitSlots.LegsMiddle`; V1 and V2 of `EDGEmatA.archive` from `E:\Gallery\Files\EDGEmat A` and `EDGEmat B`. The owner: everything worked as expected.

| Step | What the logs say |
|---|---|
| Start | REDswap at the first frame: "Ready: the game's archive loader and file cache were found" (the address lookup, the loader's first bytes and the cache all passed on 2.5) |
| 2 Scan | 356 slots, 15 holding an item, 12 clothing, in 6.1 s |
| 3 V2, inventory closed | REDswap replaced `archive\pc\mod\EDGEmatA.archive` in 57 ms: 9 resources, 1 dropped from the loader, ArchiveXL reloaded. V's 5 `OutfitSlots.*` items refreshed (340 ms) and the preview's 5 too |
| 4 Inventory opened | The preview showed V2 |
| 5 V1, inventory open | Replaced in 52 ms (4 resources dropped); V and the preview both refreshed, with no button |
| 6 V2, inventory closed, then opened | Replaced in 52 ms; V2 on V and the preview |
| 7 A new archive | `EvilClown.archive` (a REDmod's packed archive, not installed) added in 59 ms: 48 resources, none loaded yet so none dropped |
| Faults | 0 faults in each of the four 15 s watches; the game quit cleanly |

The loader answered 0 in every swap, as the game's own callers expect when nothing failed (unverified: what a 1 means). The swap itself takes 52 to 59 ms on the game thread, about what RED Hot Tools took on 2.31 (50 ms); the refresh of V and the preview adds 250 to 340 ms. The world refresh looked at about 1,072 entities near V in 8 to 21 ms and found none using the swapped files (no test entity: H3b).

**What it decides:** REDswap replaces RED Hot Tools on game 2.5. Its own page: [REDswap](redswap.md). PV-b (the inventory preview) is verified on 2.5 with a real swap, open and closed. Next: H3b, the world refresh (a spawn and a game entity using a swapped file, H2c-b's steps) and a sound pak swap (H1d), on 2.5.

### H3b test

Game 2.5 on the dev PC with REDnode 0.42.1 (0.41.1's changes and the Console) and REDswap 1.0.0 (deployed by `deploy-native.ps1`), Codeware, World objects test 0.2.2 and Sound Tools' Hot swap. No RED Hot Tools. The same run checks 0.41.1's fix for [#18](https://github.com/Edgemodders/REDnode/issues/18) (step 9).

Files:

| File | What |
|---|---|
| `E:\Modding\Cyberpunk 2077\Projects\H2c_swap\v2\zzz_rednode_box.archive` | The cardboard box's mesh path holding a barrel drum (H2c-a's, made from 2.31's files; unverified on 2.5) |
| `...\H2c_swap\v1\zzz_rednode_box.archive` | The box unchanged |
| A sound override made in EDGEwave from the **2.5** game, such as the katana's draw sound | Not the laptop's `EDGEwaveTest.archive`: it holds 2.31's sound index, and 2.5's sound archive changed (8.83 GB to 8.90 GB). Make it in EDGEwave, don't install it, and keep its path |

Before the game starts: no `zzz_rednode_box.archive` in `archive\pc\mod`, and no `soundPakSwap`, `swapPause` or `swapWith` in `%APPDATA%\@rednode\overlay\settings.json`.

0. Switch on the **Test timer** in the launcher and press **Start**. Press **Mark** after each step.
1. Load a save in a quiet open spot outdoors. In the launcher, switch on **World objects test** and its **Allowed** switch for swapping archives, and open the **Mod log**. Its top lines say OK for REDnode, Codeware and the world API. **Mark**.
2. Press **Spawn a prop**: a cardboard box appears 2 m ahead. **Mark**.
3. In **4. Swap**, paste v2's full path and press **Swap**. Expected: "1 swapped", the Mod log says 1 world entity refreshed (spawned again), and **the box is now a barrel**, with no button pressed. **Mark**.
4. Swap v1's full path (the same name, so a replace). Expected: **a box again**. **Mark**.
5. Press **Near V**, then **With files**. Note whether any game entity near V uses the box mesh (most spots have none; the swap refreshes only those that do). **Mark**.
6. Optional, if you know a spot with cardboard boxes placed by the game: go there, swap v2, and say whether the game's boxes became barrels, then swap v1. **Mark**.
7. In the launcher, switch on **Hot swap** (Sound Tools) and its **Allowed** switch for swapping archives. Put the katana in V's inventory, not equipped. Swap the EDGEwave override by its full path. Expected: the game pauses for a moment; the Mod log says "sound index reloaded ... the old index freed". **Mark**.
8. Equip and draw the katana: EDGEwave's sound expected. Then play for a minute (other weapons, the map, a menu) and note any sound missing or wrong. **Mark**.
9. Tell Claude you are at step 9. Claude checks #18 through the MCP tools: a `null` for an object parameter is refused without touching the game, a full overload name works with `class` and with `api_read`, and V's health is set to what it is with no instigator (`{"$null": true}`). Approve the one `api_call` it asks for. **Mark**.
10. Switch **World objects test** off (its spawns go), then quit the game. Remove `zzz_rednode_box.archive` and the sound override from `archive\pc\mod`.

**First run, 2026-10-27: steps 1 to 6 done, 7 to 10 waiting** (dev PC, game 2.5, REDnode 0.42.1, REDswap 1.0.0, no RED Hot Tools). Step 7 waits for a new EDGEwave katana override made from 2.5 (the old one could not be found).

| Step | Result |
|---|---|
| 1, 2 | The World objects test started and spawned the cardboard box (182 ms) |
| 3. Swap v2 | REDswap: 1 swapped in 69 ms; the box respawned (1 world entity refreshed, 691 ms in all with 5 worn items and the inventory preview). The player reported no problem |
| 4. Swap v1 | 1 swapped in 73 ms, the box respawned again (555 ms) |
| 5. Near V | 5 entities within 15 m, none naming the box mesh (an item drop, a bottle, a loot query, an `entEntity`, an access point); with files 17 ms |
| 6. Game boxes | The boxes the player found near V are other meshes, not `cardboard_box_a_closed.mesh`, and did not change, as expected: a swap refreshes only entities whose components name a file in the archive. v2 swapped in 77 ms; v1 was not swapped back, so v2 is what stays installed |

The player saw the spawned box float a little above the ground, near other objects. Expected from how the test places it: at the height of V's feet, 2 m ahead, level, with no ground check and no physics, so it floats wherever the ground ahead is lower. Accepted as a pass; the player will spawn one on flat open ground in a later session to tell terrain from the mesh's own origin (unverified). A ground-snapping option for `world.spawn` (a raycast down) is a possible addition, not agreed.

The fault watch recorded the three swaps with no faults. Still unverified on 2.5: a game-placed entity that uses the swapped mesh, refreshed by appearance (verified on 2.31 in H2c-a).

**Second run, 2026-10-31: steps 7 to 10 passed** (dev PC, game 2.5, REDnode 0.49.5, REDswap 1.0.3, Sound Tools' Hot swap 0.1.1, Equipment-EX on). The override: EDGEwave's katana archive built from 2.5 on 2026-10-31 (`EDGEwave_Katana.archive`, 3 files), swapped from EDGEdeck's library with the mod off in EDGEdeck and no copy in the game folder.

| Step | Result |
|---|---|
| 7. Sound swap | REDswap added it in 66 ms; the sound index reloaded in 2.4 ms (the audio thread waited 297 ms), 74,289 sounds before and after, 28 pak entries retired, the old index freed (3,295 KB); no fault |
| 8. Katana | "I hear the EDGEwave sound" (the player's note); a minute of play with other weapons, the map and a menu: nothing missing or wrong reported |
| 9. #18 | Through the MCP tools (UIItemsHelper's `GetItemName` overloads are gone in 2.5, so `gameRPGManager::GetItemQuality`, three overloads, stood in): `null` for its `gameItemData` overload refused before the game ("an object the game may use without checking"); `GetItemQuality;Float` with `class: "RPGManager"` and as `gameRPGManager::GetItemQuality;Float` both answered `Epic`; the short name refused as ambiguous, listing the three; V's health set to its own value (496.4) through `StatPoolsSystem.RequestSettingStatPoolValue` with instigator `{"$null": true}`, read back 496.4, the game answering after |
| 10. Quit | The override removed from `archive\pc\mod` |

H3b is done: REDswap swaps archives, world refreshes and sound archives on game 2.5 with no RED Hot Tools, and #12 and #18 are closed.

## H2c World objects: plan

Proposed and **agreed with the owner on 2026-10-23**, with the three recommendations below. H2c finishes H2 for things in the world. The owner's aim (2026-10-22): scenes built and stored in EDGEbuilder, with NPCs, props and the rest, load into the game from EDGEbuilder, and a swapped archive shows on them as it does on what V wears. EDGEquest needs the same pieces for quest NPCs and places (EDGEbuilder's [#3](https://github.com/Edgemodders/EDGEbuilder/issues/3)).

**What REDnode has today** (W1): `world.spawn` takes a `template` or a `record`, an appearance and components, through Codeware's DynamicEntitySystem; `move`, `remove`, entity events. Missing:

| Gap | Why it matters |
|---|---|
| NPCs never tried. `record: "Character.…"` is in the types but no test spawned a person | A scene's people, EDGEquest's quest NPCs |
| The host does not know what a package spawned | Nothing to refresh after a swap, and spawns outlive a stopped package (EDGEbuilder removes its own) |
| No way to find the game's entities near a point | Refreshing the props and NPCs around V after a swap; EDGEbuilder's B3b picking needs the same (its probe 1) |
| A swap refreshes only what V wears | Props, NPCs and placed objects keep the old look |
| The inventory preview keeps the old look | [Parked](#h2b-limit-the-inventory-preview-keeps-the-old-look-parked); a plan with no hook since 2026-10-26: [H2b preview](#h2b-preview-plan) |
| No scene load | Every tool that wants an EDGEbuilder scene in the game would rebuild it object by object |

**Candidates in the game API** (`gameapi/2.31/rtti.json`; all **unverified**):

| Need | Candidate |
|---|---|
| Entities near a point | `GameInstance.GetEntityList()` (every entity the game has attached), filtered by distance; or `TargetingSystem.GetTargetParts(V, query, parts)` with a search query (what CET mods use to find what is in front of V) |
| Show a swapped file on a world entity | `entEntity.ScheduleAppearanceChange(name)` with `GetCurrentAppearanceName()`, or through another appearance and back; for REDnode's own spawns, remove and spawn again with the same spec |
| An NPC that stands still and stays friendly | DynamicEntitySpec's `recordID` with a `Character.*` record, then the game's attitude and AI calls (to find in the spike) |

**Phases:**

| Step | Builds | Answers |
|---|---|---|
| **H2c-a Spike** | A test app through `api` only (no REDnode change, runs on 0.33.0): spawn an NPC by record and by template, with an appearance; list the entities near V both ways, with the resources their components name; refresh a spawned prop, a spawned NPC and a game NPC after a swap (appearance again, and respawn) | Whether an NPC spawns and stays where it was put, what it does (walks off, fights, talks), whether it survives a save; which listing is fast enough; which refresh shows the new file on each kind, at what cost |
| **H2c-b Build** | From what the spike finds: the host keeps what each package spawned (removed when the package stops, as posted sounds are); `world.spawn` for NPCs with the options the spike needs; `archives.reload` refreshes REDnode's spawns and the entities near V that use the swapped files, after what V wears; the inventory preview fix; `world.load(scene)` and `world.unload(name)` reading EDGEbuilder's [scene format](https://edgemodders.github.io/EDGEbuilder/scene.html); MCP tools to spawn and list (spawn asks first) | One swap shows everywhere it is seen; any package loads an EDGEbuilder scene in one call |

**For EDGEbuilder** (its repo, through a note on its issues once agreed): NPCs as a scene kind (`npc`: a `Character.*` record or a template, an appearance), which changes its scene format; and its Rebuild previews through `world.load` once that exists.

**Agreed with the owner (2026-10-23):**

| Question | Decision |
|---|---|
| Does REDnode read EDGEbuilder's scene file (`world.load`), or only give EDGEbuilder the pieces? | REDnode reads it. EDGEquest and others can then load a scene without EDGEbuilder running, and the format stays EDGEbuilder's to pin |
| What does a loaded NPC do? | Stands where it was placed, friendly, idle, until a package says otherwise. Behaviour (walk, talk, fight) is a later phase |
| Refresh the game's NPCs and props around V after every swap, or only REDnode's spawns by default? | Both, but only entities that use a file in the swapped archive, so an unrelated swap touches nothing. The match compares their components' resource hashes with the archive's file table, which `archive-index.js` already reads; whether components show every file an entity uses (meshes from an `.app`, materials) is for the spike, **unverified** |

### H2c-a: built

Built on 2026-10-23: the **World objects test** app (`packages/overlay/apps/world-objects-test`), through `api` only, so no part of REDnode changed and it runs on REDnode 0.33.0 from its own zip. Needs Codeware and RED Hot Tools (the Edgemodders build for archives with capital letters in their names).

| Section | Buttons | Calls |
|---|---|---|
| 1. An NPC | Spawn by record, Spawn by template, Hold and friendly, Where is it; **Keep in saves** | A `DynamicEntitySpec` with `recordID` (default `Character.CitizenRichFemale`), or `templatePath` read from the record's `EntityTemplatePath`, through `REDnodeWorld.Spawn`; `AIHoldPositionCommand` (3600 s) through `GetAIControllerComponent().SendCommand`; `GetAttitudeAgent().SetAttitudeTowards(V's agent, AIA_Friendly)`; the switch sets `persistState` and `persistSpawn`. Where the NPC is 5 s after a spawn and after Hold is logged by itself, and after each load whether what was spawned is still there |
| 2. Near V | Radius, Entity list, Targeting, Resources | `GameInstance.GetEntityList` filtered by distance (V left out); `TargetingSystem.GetTargetParts` with a `gameTargetSearchQuery` (`Complete`, the radius) and `api.$out`; Codeware's `GetTemplatePath` and `GetComponents`, then each component's `mesh`, `graph` and `resource` as path hashes |
| 3. Swap and refresh | Spawn a prop (any mesh), Swap, Who uses it, look again for the users, through a missing appearance, everything near V, the spawned NPC; Respawn spawned | `archives.reload` (which refreshes what V wears, as H2b does); the archive's file table read in the mod; `ScheduleAppearanceChange` with the current name, or a missing name then back after 500 ms; remove and spawn again with the same spec |

Checked before the game: every button runs end to end in plain Node against a stand-in `rednode` that answers each call (the scratchpad's `h2c/run.mjs`). **Not checked:** anything the game does with these calls.

### H2c-a test

Before: an archive to swap that changes something you can stand next to. The simplest: two versions of an archive that replaces one prop mesh (a different texture or colour is enough), with the same file name. If you have an NPC appearance mod at hand, two versions of it too (optional). Install version 1 of the archive in `archive\pc\mod` before starting the game, and keep version 2 somewhere else. Install the World objects test from its zip. Pick a quiet open spot outdoors for the save.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load the save. F10, Mod Manager: switch on **World objects test**, and under it switch on **Allowed** on the line about swapping archives (without it every Swap is refused). Its top lines say OK for Codeware, RED Hot Tools and the world API. **Mark**.
2. Press **Spawn by record**. A woman appears about 3 m in front of V, facing V. Watch her for 10 s: does she stand, walk off, talk, run or fight? The log adds where she is after 5 s. **Mark**.
3. Press **Hold and friendly**, then walk around her and bump into her. Does she stay put? Does anything change? **Mark**.
4. Press **Spawn by template**: a second one, from the record's template. Same questions. **Mark**.
5. Set the radius to 15 and press **Entity list**, then **Targeting**. The log lists what each found and how long it took. Did either one make the game stutter? **Mark**.
6. Press **Resources**. **Mark**.
7. In the mesh field, type the path of the mesh your test archive replaces, and press **Spawn a prop**. The prop shows version 1. In the archive field, type the full path of version 2 and press **Swap**. Did the prop change by itself? Press **Who uses it**. **Mark**.
8. Press **Users: look again**. Did the prop change? **Mark**.
9. Press **Respawn spawned**. Did it change now? **Mark**.
10. Optional, with an NPC appearance mod: stand near an NPC it changes, press **Entity list**, swap its other version, then **Users: look again** and **Users: through missing**. Say what showed after each. **Mark**.
11. Switch **Keep in saves** on, press **Spawn by record**, save the game, then load that save. The log says 3 s and 10 s after the load what is still there. Then load an older save. **Mark**.
12. Press **Remove spawned**. Quit the game. Send `rednode-mods.log` and `rednode-overlay.log`.

### H2c-a test: first run, game 2.5

Run on the dev PC on 2026-10-25: game 2.5, REDnode 0.38.1, Codeware 1.21.0, World objects test 0.1.0. RED Hot Tools has no 2.5 build, so the swap steps (7 to 10 above) were left out: this run covered spawning, holding, the lists near V and saves, with the steps renumbered (spawn a prop became step 7, Keep in saves step 8, Remove step 9). The app logged RED Hot Tools as missing and ran the rest. A mark for each step.

| Step | Result |
|---|---|
| Spawn by record | `Character.CitizenRichFemale` in the world after 180 ms (254 ms in all), 3.0 m from V. She stayed on her spot (0.00 m moved after 5 s) and chatted; attitude to V neutral; a random appearance (`citizen__rich_wa_rich_04`) |
| Hold and friendly | `AIHoldPositionCommand` for 3600 s and `SetAttitudeTowards(AIA_Friendly)` in 182 ms. She stayed put when walked round and bumped (0.00 m moved), now friendly; nothing else changed |
| Spawn by template | From the record's template in 190 ms (300 ms). Stayed put and talked; another random appearance (`rich_21`) |
| Entity list | `GetEntityList` gave 1,077 entities in 22 ms; reading each one's position, name and appearance took about 400 ms more (10 within 15 m: NPCs, lights, an item). No stutter |
| Targeting | `GetTargetParts` answered true with 15 parts, but none led to an entity (0 found). The entity list is the way to find what is near V |
| Resources | Not read: Targeting's empty list replaced the entity list, so Resources had nothing to read. World objects test 0.1.1 keeps the last list when one comes back empty |
| Spawn a prop | A `base` cardboard box mesh as a prop in 253 ms; it showed |
| Keep in saves | Only the kept NPC came back after loading the save made with it, 8 s after the load, with the same entity id; none of the others did. In an older save it was not there. Remove found and removed it (80 ms) |

What it decides for H2c-b:

- A spawned NPC from a character record stands still and acts as a crowd NPC (chats when bumped) with no command at all. The hold command and a friendly attitude work through `api` and keep her in place.
- A record spawn and a template spawn behave the same; both pick a random appearance unless one is given.
- To find what is near V, use `GetEntityList` and filter by distance (about 0.4 s for 15 m, spread over chunks of 128, no stutter). Leave targeting out.
- Keep in saves works: a kept spawn comes back in its own save with its id, about 8 s after the load, and nowhere else.

**Resources retest** (same session's game, a restart of the host; the player pressed Entity list then Resources, then spawned a record NPC and a template NPC again and ran both once more):

| Run | Result |
|---|---|
| 10 entities near V (2 lights, 7 NPCs, an item) | 166 files named, none with no files; 26 s, with presses made while it ran |
| 12 entities, with the two new spawns | 217 files named; one item had no components on the second read (0 files); 11.6 s |
| Per entity | A light: 4 components, 2 files. An NPC: 122 to 143 components, 20 to 29 files (meshes and the template; `mesh`, `graph`, `resource` read on each component) |

What it decides:

- Components name the files the match needs: each NPC names 20 to 29 meshes and its template, each light and item its own. Whether they name every file an entity uses (the `.app`, materials, textures inside a mesh) is still **unverified**: a swap that changes only a texture would be missed if the match reads meshes alone.
- Reading it through `api` costs about 1 s an NPC (some 130 property reads, one bridge call each). H2c-b reads components in the plugin in one call, as H2a's slot scan showed for TweakDB.

Still open, for a run with RED Hot Tools on 2.5: Who uses it, and the refresh after a swap (steps 7 to 10 above).

### H2c-a swap run on 2.31: not run

2026-10-26 on the dev PC, in the 2.31 backup (`L:\Backups\Cyberpunk 2077 (2026-10-21)`): REDnode 0.37.0, RED Hot Tools 1.3.0, World objects test 0.1.1. Test archives made with REDbridge from the backup's own files, both named `zzz_rednode_box.archive` (lowercase, so the official RED Hot Tools finds it): version 1 holds `cardboard_box_a_closed.mesh` unchanged, version 2 holds the barrel drum mesh `barrel_drum_h_bound.mesh` at the box's path, so a swap turns the box into a barrel. Version 1 was installed in `archive\pc\mod`; both are kept in `E:\Modding\Cyberpunk 2077\Projects\H2c_swap\v1` and `v2`.

**No swap happened.** Every **Swap** was refused with "Allow "World objects test" to swap archives in the REDnode launcher first": the steps never said to switch on the app's **Allowed** switch for swapping archives, the same gap H1's first run had. So the box stayed a box after Swap, Users: look again, Through missing and Respawn, which says nothing about refreshing. The rest ran: the prop spawned (252 ms), respawns took about 200 ms, Entity list found 7 entities within 15 m in 347 ms, and Resources read 72 files from 7 entities in 23 s (app 0.1.1 kept the list), Remove worked. The steps above now name the switch.

**Rerun the same night** (same setup, the app allowed to swap archives):

| Step | Result |
|---|---|
| Spawn a prop | The box, 244 ms |
| Swap to version 2 (the barrel) | 1 swapped in 77 ms (523 ms in all); RED Hot Tools took it. The spawned box **stayed a box** |
| Who uses it, Users: look again, Users: through missing | **Not run**: each answered "list what is near V first". They look for users among the entities near V, and the steps never said to press Entity list first |
| Respawn spawned | Removed and spawned again in 191 ms: **now a barrel** |
| Swap back to version 1 | 71 ms. Look again not run (same reason), still a barrel. Respawn spawned (179 ms): **a box again** |
| Faults | None; the game quit cleanly |

What it decides so far:

- A swapped mesh shows on a spawned prop only when it is spawned again: the existing entity keeps the mesh it loaded. Removing and spawning with the same spec shows the new file both ways, in about 200 ms, so H2c-b can refresh REDnode's own spawns this way.
- Whether the appearance again (`ScheduleAppearanceChange`) shows it without a respawn is still open. That is the only way for the game's own entities, which REDnode cannot respawn.

World objects test 0.1.2 lists what is near V by itself when Who uses it or a refresh button needs it (and again when this app's spawns respawned since), and reads each entity's files only once.

**Appearance-again run** (same night, app 0.1.2, same setup; the player's marks run one step behind the button presses, so the table follows the log):

| Press | Result |
|---|---|
| Spawn a prop, Swap to the barrel | 221 ms; swapped in 76 ms. Still a box |
| Who uses it | Listed 6 entities within 15 m (401 ms), read their files (15 s), and found the one that names the swapped mesh: the spawned box (`entEntity`, appearance `default`, hash `0x061196a51cfabe2c`) |
| Users: look again | `ScheduleAppearanceChange("default")` in 16 ms: **still a box** |
| Users: through missing (twice) | A missing appearance, 500 ms, then `default` again: **still a box** |
| All near: look again | All 6 entities, 175 ms: **still a box** |
| Respawn spawned | 177 ms: **a barrel** |
| Faults | None |

What it decides:

- The match works: a swapped archive's file table against the files each entity's components name finds the entity that uses it.
- An appearance change does not reload a mesh on this prop. But this prop is a bare entity with one mesh component the app added, and no `.app` behind its `default` appearance, so its appearance never chose the mesh. For entities whose meshes come from their appearance (NPCs, most game props and devices), an appearance change may still reload them: **unverified**, and that test needs an archive that changes such an entity.
- For REDnode's own spawns, H2c-b refreshes by respawning with the same spec (about 200 ms each).

### H2c-a: a game entity (the vending machine)

2026-10-26, the same 2.31 setup, World objects test 0.1.3 (adds **Users: through another**: a real second appearance for 500 ms, then back). The entity: the caged Cirrus vending machine (`VendingMachine`, appearance `vending_machines_b_cirrus_cage` of `vending_machine_1.ent`), whose `.app` appearance `b_cirrus_cage` has an `entMeshComponent` naming `vending_machine_cage_b.mesh` with mesh appearance `device`. Test archives `zzz_rednode_cage.archive`: version 1 the cage unchanged, version 2 another mesh at the cage's path.

The first try used the barrel; its mesh has only a `default` appearance, so the component, which asks for `device`, drew nothing: "no cage" means the new file loaded. The lamp version (`street_lamp_cz.mesh`, its appearance renamed to `device`) also drew nothing; why is open (**unverified**: its materials, or its size for the component's bounds), and it does not change the reading, since cage against no cage tells the versions apart.

| Step (lamp run) | Cage spot |
|---|---|
| Swap to version 2 (62 ms) | Cage: the entity keeps what it loaded |
| Who uses it | Found the vending machine by the cage's hash `0x3e67627d3334300a` (10 entities near V, 28 s to read their files) |
| Users: look again (the same appearance name) | Cage: no change |
| Users: through another (`vending_machines_b_cirrus`, then back) | **Nothing**: the new file |
| Swap back to version 1, Users: through missing | **The cage came back** |
| Swap to version 2, walk out of sight and back | **Nothing**: the new file |
| Faults | None, four swaps |

The barrel run (before) agrees: through missing and through another changed the cage, look again did not, and after walking away the new file showed.

What it decides for H2c-b:

- A game entity whose meshes come from its appearance shows a swapped file when its appearance is **changed to another name and back**: a missing name or another real one both work, a call with the same name does nothing. About 0.5 s each (the 500 ms wait), not tuned.
- An entity built again by the game (streamed out and back) loads the new file.
- The match (the swapped archive's file table against the files each entity's components name) finds the users. Reading the files through `api` costs 2 to 3 s an NPC: H2c-b reads them in the plugin.
- A replacement mesh must offer the appearance names the component asks for (`meshAppearance`), or it draws nothing. Worth a check in REDcode or EDGEfab before packing, not in REDnode.

## H2c-b: plan

Proposed 2026-10-26 from H2c-a's results and **agreed with the owner the same day**, with every recommendation: game entities near V refresh by default, the whole build ships now with part 4 unverified until RED Hot Tools supports 2.5, and scenes load meshes, entities and NPCs (no lights yet). One REDnode build (0.39.0), in five parts:

| Part | Builds | Where |
|---|---|---|
| 1. Spawns per package | The host notes every entity a package spawns through `world.spawn` (the `REDnodeWorld.Spawn` and `Delete` calls it already routes per package) and removes them when the package stops or restarts, as it stops posted sounds and undoes TweakDB writes. `world.spawned()` lists a package's own | `main.js`, `world.ts` |
| 2. NPCs | `world.spawn({ record: "Character.…", npc: { hold: true, friendly: true } })`: the hold command and the friendly attitude H2c-a used, in one call; both on by default for a record of a person, as agreed ("stands where placed, friendly, idle") | `world.ts` |
| 3. The files an entity uses, in the plugin | `world.files(entity)`: the template and every component's `mesh`, `graph` and `resource` as path hashes, read natively in one call instead of about 130 bridge calls an NPC (2 to 3 s through `api`). `world.near(radius)`: `GetEntityList` filtered by distance in the plugin | `reflect.cpp` or a new `world.cpp`, `world.ts` |
| 4. Refresh after a swap | `archives.reload` refreshes, after what V wears: (a) REDnode's own spawns that use a swapped file, by respawning them with the same spec (new id, reported in the answer and as a `world.respawned` event so their package can follow); (b) game entities within 30 m that use a swapped file, by switching their appearance to a missing name and back (H2c-a's "through missing"). `{ refresh: false }` still skips all of it. The answer's `refreshed` lists each entity and how | `main.js` |
| 5. Scenes | `world.load(file or scene object, { name })` reads an EDGEbuilder scene (format 1, and format 2's `npc` kind as drafted) and spawns its `mesh`, `entity` and `npc` objects; `world.unload(name)` removes them. Lights wait (no light spawn tried yet). MCP tools: `world_near` and `world_spawned` (read), `world_spawn`, `world_remove`, `world_load` (ask first) | `world.ts`, `mcp.js` |

Plus the World objects test 0.2.0 driving each part, and a sample scene file.

**Testing:** REDnode 0.39.0 runs only on game 2.5, which has no RED Hot Tools yet. Parts 1, 2, 3 and 5 test on 2.5 now. Part 4 (refresh after a swap) can only be checked in game once RED Hot Tools supports 2.5; until then it is checked in the mock game and marked unverified, and the release notes say so.

**Left for later:** the inventory preview's old look ([parked](#h2b-limit-the-inventory-preview-keeps-the-old-look-parked)); light objects in scenes; NPC behaviour beyond idle; why the lamp mesh drew nothing.

### H2c-b: built

Built on 2026-10-26 in REDnode 0.39.0, all five parts of the plan:

| Part | Where |
|---|---|
| Spawns per package: noted from the `REDnodeWorld.Spawn` and `Delete` calls the host routes, removed when the package stops; assistants' spawns kept under `mcp` | `main.js` (`worldSpawns`, `noteWorldCall`, `removeSpawns`, `checkSpawns`) |
| `world.spawn` takes `mesh` (on the bare suitcase placeholder entity), `keep`, and `npc` (on by default for `Character.*`: `AIHoldPositionCommand` for 24 h, `AIA_Friendly` towards V); `world.spawned()`, `world.onRespawn()` | `world.ts` |
| `world.near` and `world.files` in the plugin: `GetEntityList` filtered by distance from V; every resource reference in each component's own properties (not only `mesh`, `graph`, `resource`), and the template through Codeware's `GetTemplatePath`; `world.files` also by entity id | `reflect.cpp` |
| After a swap: the swapped archives' file tables are read before the swap; packages' spawns that use one get a `world-refresh` message and their package spawns them again; assistants' spawns are spawned again by the host; the game's entities within 30 m that use one go to the appearance `rednode_refresh` and back after 500 ms. The answer's `world` lists them | `main.js` (`refreshWorld`), `archives.ts` |
| `world.load` and `world.unload`: EDGEbuilder scenes, format 1 and format 2's `npc`; `.scene.json` files read by the host (absolute, or in the package's folder); lights skipped with a reason, an NPC behaviour other than idle noted | `scene.ts` (pure, shared with the host), `world.ts`, `main.js` (`readSceneFile`, `loadSceneForAgent`) |
| MCP tools `world_near`, `world_spawned` (read), `world_spawn`, `world_remove`, `world_load` (ask first) | `mcp.js` |

World objects test 0.2.0 drives each part. Checked before the game: the plugin builds and its tests pass, the package compiles, the scene reader on a sample scene (scratchpad `h2c/scene-check.mjs`). **Not checked:** anything in the game; the refresh after a swap waits for RED Hot Tools on game 2.5.

### H2c-b test

Game 2.5, REDnode 0.40.0 (built as 0.39.0), Codeware. RED Hot Tools is not needed (no 2.5 build yet): the swap section is left out. Pick a quiet open spot outdoors.

0. Switch on **Test timer** in the launcher, press **Start**, and press **Mark** after each step.
1. Load the save. F10, Mod Manager: switch on **World objects test** (its swap permission is already allowed), and open the **Mod log**. Its top lines say OK for REDnode and Codeware, and the world API. **Mark**.
2. Press **Spawn a person**. A woman appears about 3 m in front of V, facing V. Walk around her and bump into her: she stays put and stays calm. **Mark**.
3. Press **Spawn a prop**. A cardboard box appears 2 m ahead, to V's right. **Mark**.
4. Press **Near V**, then **With files**, then **Files of the nearest**. The log lists what is near V with distances and file counts. Did the game stutter? **Mark**.
5. Paste `base\environment\decoration\containers\packaging\cardboard_box\cardboard_box_a_closed.mesh` into the field above **Using this file**, and press it. The log names the box (and any other box nearby). **Mark**.
6. Press **Spawned**: it lists the woman and the box. **Mark**.
7. Press **Load a scene here**. A box and a barrel appear about 4 m ahead, and a second woman 6 m ahead. The log says the lamp was skipped (lights are not spawned yet). **Mark**.
8. Press **Unload the scene**: the scene's box, barrel and woman go; the first woman and box stay. **Mark**.
9. In the Mod Manager, switch **World objects test** off. The first woman and box disappear. **Mark**.
10. Optional, with Claude Code connected: say so, and Claude spawns a prop and lists what is near V through the MCP tools (you approve the spawn). **Mark**.
11. Quit the game.

### H2c-b test: first run (2026-10-26)

Game 2.5, REDnode 0.40.1, World objects test 0.2.0, dev PC, Dogtown.

| Step | Result |
|---|---|
| 1 | The world API line said NOT READY: the app checked once, at 09:57:10, before the save loaded (09:58:15). Switching the app off and on made it OK. A test app fault, not REDnode's |
| 2 | Passed: the woman spawned by record (302 ms) |
| 3 | Passed: the box spawned by mesh (188 ms) |
| 4 | Passed, no stutter: `world.near` 9 within 15 m in 21 ms, with files in 19 ms (H2c-a's `api` loop took 11 to 26 s); files of the nearest in 33 ms |
| 5 | Passed: only the spawned box uses the box mesh (17 ms) |
| 6 | Passed: both spawns listed |
| 7 | Failed through the test app: the scene's objects appeared, then went. The app wrote the scene file into its own folder, hot reload restarted it ("Changed: world-objects-test (world_objects_test.scene.json). Reloading."), and the restart removed all 5 of its spawns, as it should |
| 8 | Failed for the same reason: the restarted app had no scene to unload, and the first woman and box were already gone |
| 9 | Nothing left to remove |
| 10 | Passed through the MCP server over HTTP (Claude Code's `/mcp` could not reconnect the plugin's server to load the new tools, so its own ask prompt was not shown; the player approved in chat): `world_near` 1,074 looked at in 1.2 ms, `world_spawn` put the box 3 m in front of V (seen with `game_image`), `world_spawned` listed it under `mcp` |

World objects test 0.2.1 writes the scene into `pkg.dataDir` and checks the world API every 5 s. Steps 1, 7, 8 and 9 to run again with it.

### H2c-b test: retest with World objects test 0.2.1 (2026-10-26): passed

Same game and REDnode 0.40.1. Every step passed:

| Step | Log |
|---|---|
| App switched on after the load | world API OK |
| Spawn a person, a prop | 317 ms, 184 ms |
| Load a scene here | box, barrel and person spawned, the lamp skipped, 717 ms; they stayed |
| Unload the scene | 3 removed in 54 ms; the first woman and box stayed |
| Switch the app off | "Removed 2 entities world-objects-test spawned (the mod stopped)" |

**H2c-b passed in game**, except the refresh after an archive swap, which waits for RED Hot Tools on game 2.5 (agreed to ship unverified).

## A spawn that times out (#35)

Asked for by EDGEbuilder ([#35](https://github.com/Edgemodders/REDnode/issues/35), 2026-11-02): when `world.spawn` timed out waiting for the entity to attach, the entity had been created, but the caller got no id and the package's own list (`world.spawned()`, `world.move`, the respawn after a swap) never had it. The host did remove it when the package stopped (it notes every `REDnodeWorld.Spawn`), but until then it stayed in the game, and showed up when V got near.

Built in REDnode 0.53.0 (`packages/rednode/src/world.ts`), both shapes the request offered:

| Case | Now |
|---|---|
| A spawn that is not in the world within `timeoutMs` (10 s by default) | Removed before the call throws, so the error means nothing was spawned; it says `wait: false` keeps it |
| `world.spawn({ ..., wait: false })` | Resolves as soon as the entity is created, with `entity: null`, and is this package's spawn at once: move, remove, the respawn after a swap and the clean-up at stop all work. A person is made to hold their place and stay friendly once they attach |
| `world.spawned()` | Each entry has `attached`: true while it is in the world (`Entity/AfterAttach`, false again at `Entity/Detach`) |
| `world.load(scene, { wait: false })` | Spawns every object without waiting, so a scene far from V loads in full |

The MCP server's `world_spawn` already returned the id with `inWorld: false` and kept it, so it is unchanged. Checked against a stand-in host: 14 checks (scratchpad `w35/check.mjs`: a timeout removes and lists nothing, `wait: false` returns at once and lists, move works before the attach, attach and detach, a person settled only once in, a removed spawn's late attach settles nothing, `world.load` with `wait: false`). World objects test 0.2.4 has **Far, waiting** and **Far, wait: false**, which spawn a box 4 km ahead of V.

### #35 test

0. Test timer: Start, Mark after each step.
1. Load a save. In the launcher, switch on **World objects test** (these steps need no permission switch; its **archives** switch is only for Swap). Press **Spawn a prop**: a box in front of V, and a log line with its id. Mark.
2. Press **Far, waiting**: about 3 s later the log says `refused as it should be: world.spawn: the entity was created but not in the world after 3000 ms ..., so it was removed`. Mark.
3. Press **Far, wait: false**: at once, the log says `... entity null, listed and not in the world yet`. Press **Spawned**: the far box says `not in the world yet`, the near box `in the world`. Mark.
4. Switch the World objects test off and quit. Claude reads the host's `Removed 2 entities world-objects-test spawned (the package stopped)`: the near box and the far one kept with `wait: false`, and not the one that timed out (0.52 and before would have left it in the game, untracked by the package).

**Passed in game on 2026-11-02** (REDnode 0.53.0, dev PC, game 2.5): Spawn a prop in 197 ms; **Far, waiting** refused after 3129 ms with "so it was removed"; **Far, wait: false** answered in 109 ms, `entity null, listed and not in the world yet`; **Spawned** listed the near box in the world and the far one not yet; the switch-off logged `Removed 2 entities world-objects-test spawned (the mod stopped)`. #35 closed.

## Objects far from V (#41)

Asked for by EDGEbuilder ([#41](https://github.com/Edgemodders/REDnode/issues/41), 2026-11-05): its camera flies free while V stays put, and an object about 320 m from V never came in, so it has no preview, outline or gizmo. `wait: false` (#35) only keeps an entity until V gets near.

Built in REDnode 0.58.0; **passed in game on 2026-11-04** ([results](#41-test-results)). Codeware's wiki says an `alwaysSpawned` entity is kept spawned for the session rather than only when the player is around, and its code passes the field to the game's population system (`PopulationEntityRegisterRequest`), so what it does is the engine's.

| Part | Now |
|---|---|
| `world.spawn({ ..., alwaysSpawned: true, wait: false })` | Passed to `DynamicEntitySpec`, and left out unless asked for, so nothing changes for anyone else |
| `world.load(scene, { wait: false, alwaysSpawned: true })` | The same for every object in the scene |
| The respawn after an archive swap | Keeps it, as it keeps the other spawn options |
| MCP `world_spawn` | `alwaysSpawned` as an option |

Checked against a stand-in host (scratchpad `w41/check.mjs`, 8 checks, and #35's check again); the MCP line is not run outside the game. The probe is in World objects test 0.2.5: it logs each box when it comes in and leaves, with the time taken and V's distance, and has a camera that goes to the newest box as EDGEbuilder's does.

### #41 test

What it must answer, from the request: does a box 300 m, 1 km and 4 km from V come in and show when a camera goes there; does the game draw the ground around it with V far away; does it leave when V goes far, or stay; does `world.remove` still remove it; what do a few hundred cost.

0. Test timer: Start, Mark after each step. Stand in the open, facing down a long street if you can.
1. Load a save. In the launcher, switch on **World objects test** (these steps need no permission switch; its **archives** switch is only for Swap). Press **Always, 8 m** and **Not always, 8 m**: two boxes ahead of V, and a log line for each saying it is in the world. Mark.
2. Press **Not always, 300 m**, and wait 15 s: the control. It should say it was asked for, and no `in the world` line after. Mark.
3. Press **Always, 300 m**, and read the log: does an `in the world after ... s, V 300 m away` line come? It may come at once, right under the `asked for` line. Press **Camera to the newest box**: the view jumps to 6 m from it. Say if the box shows, and the ground and buildings around it. Mark.
4. Press **Always, 1 km**, wait 15 s, then **Camera to the newest box**. The same questions. Mark.
5. Press **Always, 4 km**, wait 30 s, then **Camera to the newest box**. The same questions. A box at V's height may be inside a building or below the ground out there, so look around the log's answer too. Press **Camera back**: V's view returns. Mark.
6. Press **Always, 200 boxes**, and watch the frame rate. Press **Batch count** after about 10 s and again after about 30 s. Say if the game hitched or stayed slower. Mark.
7. Press **Spawned**: each box says `in the world` or `not in the world yet`. Mark.
8. Walk or fast travel far across the city, more than 1 km. Press **Spawned** again. The log says which boxes left; `Not always, 8 m` should have, and the question is whether the Always ones stayed. Mark.
9. Press **Remove spawned**, then **Spawned**: nothing listed, and no errors. Mark.
10. Switch the World objects test off and quit. Claude reads the logs. If the camera was still on at any point, say so.

If the boxes do not come in, the next thing to ask is whatever makes entities stream around a point, the last part of #24.

### #41 test: results

Passed on 2026-11-04 on the dev PC, game 2.5, REDnode 0.58.0, World objects test 0.2.5. The owner: everything did what was written. From the mod log:

| Question | Found |
|---|---|
| Does it come in far from V? | Yes: Always boxes at 300 m, 1 km and 4 km were each in the world **0.1 s** after asking. The control, Not always at 300 m, never came in, in the 13 minutes it was listed |
| Does the game draw it there? | At 300 m the owner saw the box from the camera (inside a structure, since a box goes at V's height). At 1 km and 4 km the log shows them attached, and the owner reported nothing wrong; the 4 km look was cut short when EDGEbuilder's Edit was switched on by accident. Whether the ground streams around a far camera was not read separately. EDGEbuilder's own flight is the real check |
| Does it leave when V goes far? | No: with V about 5 km away, all 204 Always boxes were still in, and they left only at **Remove spawned**. Not always at 8 m left with V 166 m away |
| Does `world.remove` remove it? | Yes: 207 removed in 3.5 s, nothing listed after, no errors |
| What do a few hundred cost? | 200 boxes: 9.3 s of calls (about 46 ms a spawn, the calls of one spawn taking a frame each), all 200 in by then, no hitching, and the frame rate a steady 130 to 133 throughout (the owner's reading). These are the smallest of objects: heavier entities and people are untried |

Also seen: the test's camera entity, spawned without the option, left the world when V travelled, while it went on working with V still. So an editor camera should use `alwaysSpawned` too if V can move far. **Camera back** was not exercised (EDGEbuilder's Edit took the camera, and gave V's back). The MCP `world_spawn` option was not run. An `alwaysSpawned` object stays for the session until removed, wherever V goes, so a tool should remove what it no longer shows.

## Animations on a spawned character (#39): plan

Proposed on 2026-11-04; **agreed with the owner on 2026-11-15**, A1 first, the rest after its test. EDGEquest's request (not urgent: its Q8 H4 needs it) asks to play a game animation or a workspot on a character REDnode spawned beside V, such as the prologue's Trauma Team medics, and to tell started, finished or failed.

**What the game offers** (read on 2026-11-04 from `gameapi/2.5/rtti.json` and, through REDbridge, the game's files):

| Fact | Consequence |
|---|---|
| `gameWorkspotGameSystem` has `PlayInDeviceSimple(device, actor, allowCameraMov, actorDataCompName, deviceDataCompName, syncSlotName, slideTime, slideBehaviour, callbackEventRecipient)`, `PlayNpcInWorkspot(npc, master, referenceEntity, actorDataCompName, syncSlotName, slideTime, syncOffsetSourceCompName)`, `SendJumpToAnimEnt(actor, animName, instant)`, `IsActorInWorkspot(actor)`, `SendFastExitSignal(...)`, `StopNpcInWorkspot(actor)` | A workspot plays "in a device", an entity with a workspot component; then an animation in it can be jumped to by name |
| `workWorkspotResourceComponent` (an `entIPlacedComponent`) has `workspotResource` (`raRef<workWorkspotResource>`), `npcWorkspotResourceSync`, `deviceWorkspotResourceSync`, `syncSlotName`, `shouldCrouch` | The device can be any entity carrying this component: `world.spawn` already attaches components made with `api.$new` at `Entity/Initialize` (W1), and a path string fills an `raRef` (#3) |
| `entAnimationControllerComponent` has `PushEvent`, `ApplyFeature`, `SetInput*`, `GetAnimationDuration(animationName)`, `PreloadAnimations(...)`, but no "play this animation" | Outside a workspot there is no base-game call to play an animation by name (unverified for Codeware): a workspot is the way |
| The medics' workspots are `base\workspots\quest\main_quests\prologue\q001\q001_00c_rescuing_girl\q001_00c_trauma_arrives___med_01_idle__01.workspot` and `..._med_02_idle__01`, `..._soldier_01_idle__01`, `..._soldier_02_idle__01` (the request's `med_1` is `med_01` in the file names). `med_01`'s tree loops one animation, `q001_00c_trauma_arrives___med_1_idle__01`, on the male rig `base\characters\base_entities\man_base\man_base.rig`, from `base\animations\quest_custom\q001\q001_00c_rescuing_girl\q001_00c_trauma_arrives\q001_00c_trauma_arrives_male_average.anims` | The spawned character must be male (the rig) |
| Trauma Team characters: `Character.trauma_team_paramedic`, `Character.mws_hey_07_trauma_medic_01` and `_02`, `Character.mws_pac_06_trauma_medic_01`; the AV `Vehicle.av_trauma`, with `q001_00c_trauma_arrives_av.anims` and `synced__q001_00c__trauma_av.anims` | Real ids for the spike |

**A1, the spike** (an app, Animation test, through `api` and `world` only, like H2a's Refresh test: no REDnode change, so it runs on the REDnode in the game):

1. **Spawn the medic** beside V: `world.spawn({ record: "Character.trauma_team_paramedic", npc: true })` (a male one; the spike tries the others if it is not).
2. **Make a device**: spawn REDnode's bare entity at the medic's place with a `workWorkspotResourceComponent` (`name: "workspot"`, `workspotResource` the `med_01` path).
3. **Play**: `PlayInDeviceSimple(device, medic, false, "", "workspot", "", 0.3, Teleport...)`, then `IsActorInWorkspot(medic)` and a picture (`game_image`). If the device way fails, `PlayNpcInWorkspot(medic, V, device, ...)`.
4. **Pick an animation**: `SendJumpToAnimEnt(medic, "q001_00c_trauma_arrives___med_1_idle__01", false)`; `GetAnimationDuration` on the medic's animation controller for the same name (whether the set is loaded on that rig).
5. **Stop**: `SendFastExitSignal` or `StopNpcInWorkspot`, then remove the device and the medic. Each step's result goes to the Mod log.
6. **Optional, the AV**: spawn `Vehicle.av_trauma` and try its synced set the same way (EDGEquest's second question).

**What A1 decides:** whether a quest's workspot plays outside its scene on an ordinary spawned NPC (EDGEquest's first question), whether the device needs more than the component (a sync slot, a navmesh), and what a failure looks like (wrong rig, missing set), for the answer `started` / `finished` / `failed` with a reason.

**A2, the call** (after A1, shaped by it): `world.useWorkspot(id, { workspot, entry? })` and `world.stopWorkspot(id)` in the package, the device made and removed by REDnode, its state on `world.spawned()`; `world.playAnimation(id, { anim, set?, loop? })` only if A1 finds a way to play an animation that no workspot holds (else it is a workspot's `SendJumpToAnimEnt`, or a workspot REDnode makes for it: later, unverified); the MCP tool `world_animate` (asks first, as `world_spawn` does).

### A1: built (Animation test 0.1.0)

The **Animation test** app (`packages/overlay/apps/anim-test`), through `api` and `world` only, so no REDnode part changed for it; it runs on REDnode 0.58.0 or later with Codeware. Not in the player zip. Each button is one step and logs what it called, the answer and the time:

| Step | Calls |
|---|---|
| 1 Person | `world.spawn({ record, npc: { hold, friendly: true } })`, 3 m in front of V, facing V. The record defaults to `Character.trauma_team_paramedic`, with two other medics as buttons; **Hold still** gives the hold command (off by default, since a hold is an AI command and a workspot may need the AI free) |
| 2 Device | `world.spawn({ mesh: <a cardboard box>, components: [workWorkspotResourceComponent "workspot" naming the workspot] })` at the person's place; `FindComponentByName("workspot")` to see the component took |
| 3 Play | `PlayInDeviceSimple(box, person, false, "workspot", "", "", 0.3, PlayAtResourcePosition, null)` (the component as the actor's data, as other mods do), the same with it as the device's data, or `PlayNpcInWorkspot(person, V, box, "workspot", "", 0.3, "")`; then `IsActorInWorkspot` after 0.6 s |
| 4 Jump | `SendJumpToAnimEnt(person, anim, false)`, and `GetAnimationDuration(anim)` on the person's animation controller (above 0 when the set is loaded on that rig) |
| 5 State | `IsActorInWorkspot`, `IsWorkspotEnabled`, `GetExtendedInfo` (active, entering, exiting, playing a sync animation, in a reaction, in motion) |
| 6 Stop | `SendFastExitSignal` (slow exit if it fails) or `StopNpcInWorkspot`, then **Remove all** |

The workspots offered, read with REDbridge from the game's files (2.5): the prologue's `q001_00c_trauma_arrives___med_01_idle__01.workspot`, `___med_02_idle__01` and `___soldier_01_idle__01`, each looping one animation (`q001_00c_trauma_arrives___med_1_idle__01`, `___med_2_idle__01`, `___soldier_1_idle__01`), and as a control a gameplay workspot, `base\workspots\common\ground\generic__stand_ground_arms_crossed__stand_around__02.workspot`, whose idle is `stand__2h_on_sides__01`. Any other `.workspot` path can be typed in.

Checked in the mock game only for its start and window (the mock does not answer the workspot system).

### A2: built (REDnode 0.66.8)

Agreed with the owner on 2026-11-15 after A1: gameplay workspots ship first, quest clips get a second spike when EDGEquest's Q8 needs them.

| Part | How |
|---|---|
| A person carries the workspot | `world.spawn({ record, workspot: "<.workspot path>" })` attaches a `workWorkspotResourceComponent` named `rednode_workspot`. A person with a workspot gets no hold command unless `npc: { hold: true }` asks. A swap's respawn keeps it (it is one of the spawn's options) |
| `world.useWorkspot(id, { workspot?, at?, entry?, waitMs? })` | Plays it on the person, who is their own device (`PlayInDeviceSimple(person, person, ...)`), where they stand (`at: "here"`, the default) or at the workspot's place (`"workspot"`). Another `workspot` spawns the person again in the same place carrying it, and answers the new id (`world.onRespawn` hears it too). `entry` jumps to an animation by name once started. Answers `{ id, started, why? }`: not started after `waitMs` (2 s) says to check the path and the body (a male rig for a male workspot) |
| `world.stopWorkspot(id, { fast? })` | A fast exit by default; `fast: false` lets the game stop it its own way |
| `world.workspotState(id)` | `inWorkspot`, the workspot carried, and the extended info's flags (`isActive`, `entering`, `exiting`, `playingSyncAnim`, `inReaction`, `inMotion`) |
| MCP | `world_spawn` takes `workspot`; `world_animate { id, action: play / stop / state, workspot?, at?, entry? }` for a person an assistant spawned, asking first, a new id when another workspot spawns the person again |
| Quest workspots | Allowed, and documented as A1 found them: they play once, briefly, after a T pose |

Checked in the mock game: scratchpad `a2/` (7 package checks through a stand-in plugin: the component given at spawn, play with a jump, another workspot spawning the person again and heard by `onRespawn`, the state, stop, a person without a workspot and a spawn of another package refused; and 7 MCP checks through a client: the tool listed with the ask flag, spawn with a workspot, play, another workspot, state, stop, a refusal). The Animation test 0.4.0 has an **A2** section for the game.

### A2 test

REDnode 0.66.8, Codeware, game 2.5, Animation test 0.4.0 (in the apps folder). Stand V somewhere open, outside combat.

1. In the Mod Manager switch on **Animation test** (no permission). **Pose: arms crossed (gameplay)** is chosen.
2. Press **A2 spawn**. Expected: the paramedic 3 m ahead, standing (no hold command).
3. Press **A2 use**. Expected: "started"; the medic goes into the arms-crossed pose and loops it.
4. Press **A2 state**. Expected: `inWorkspot` true, `isActive` true, the workspot's path.
5. Press **Pose: quest medic 1**, then **A2 use the chosen pose**. Expected: "started; spawned again as <id>"; the medic is spawned again in the same place and plays the quest idle (once, after a T pose, as A1 found).
6. Press **Pose: arms crossed (gameplay)**, then **A2 use the chosen pose**. Expected: spawned again, back in the looping pose.
7. Press **A2 stop**. Expected: the medic leaves the pose.
8. Switch the app off. Expected: the medic is gone.
9. Optional, with Claude Code connected to the game: ask it to spawn a Trauma Team paramedic with the arms-crossed workspot and play it (`world_spawn` with `workspot`, then `world_animate`). Each call asks you first.

### A2 test: results

Run on 2026-11-16 by the owner on the laptop, REDnode 0.66.8 (an update zip over 0.65.3), Animation test 0.4.0, game 2.5: **steps 1 to 8 passed as written**. The gameplay pose started and looped from `world.useWorkspot` on a person spawned with `workspot`, `world.workspotState` answered, a change of workspot spawned the person again in place, stop and the package's stop gave everything back. Step 9 (the MCP route) was not run then; its tools passed the mock check. Quest clips stay for #46's written workspot.

**Step 9 passed in game on 2026-11-18** (dev PC, REDnode 0.67.3, Claude Code with the EDGE plugin's REDnode server): `world_spawn` with `record: Character.trauma_team_paramedic` and the arms-crossed `workspot` placed the paramedic 3 m in front of V; `world_animate` play answered `started`, and she crossed her arms and held the pose; `state` read her in the workspot, active; `stop` and `world_remove` gave everything back. Claude Code asked the owner before each of the five calls.

### A1 test: results

Run on 2026-11-15 by the owner on the dev PC, REDnode 0.66.0, game 2.5, with Animation test 0.1.0 to 0.3.0 (fixed between runs).

| Round | Found |
|---|---|
| 0.1.0 | Every play refused before the game saw it: the workspot system takes only game objects (`handle:gameObject`) as its device, master and reference, and REDnode's bare entity (the box) is an `entEntity`. State printed functions: an object's fields are read with `$get` |
| 0.2.0 | The person carries the workspot component (given at spawn, as `world.spawn`'s `components`) and is their own device. **Every way plays**: `PlayInDeviceSimple(person, person, false, "workspot", ...)` at the workspot's place or where they stand, and `PlayNpcInWorkspot(person, person, person, "workspot", ...)`, on three Trauma Team records, with or without the hold command. The gameplay workspot (arms crossed): the medic takes a couple of steps and crosses his arms, looping; its idle is loaded on the rig (25.5 s). **A quest workspot plays outside its scene** (EDGEquest's question): medic 1, medic 2 and soldier 1 each show a brief T pose, then an armed stance with a rifle the person does not carry (the workspot spawns its own props, `ItemPolicy_SpawnItemOnIdleChange`), then the person stands normally again |
| 0.3.0 | The quest workspot lasts 2.4 s from the call (`IsActorInWorkspot` false 1.6 s after the 0.8 s check), every time. Keeping `q001_00c_trauma_arrives_male_average.anims` loaded through Codeware's resource depot (loaded in 0.1 s) did not take the T pose away, on the same person or a fresh one: it is not the clips loading. Playing again each time it ends ("Keep it looping") shows a hitch and the T pose at every start |

Read from the files with REDbridge: the quest medic workspot is one sequence (no loop, `loopInfinitely` false) holding the idle for a 6 s pause clip, and lists its clips under `finalAnimsets[0].animations.cinematics`, with no workspot rig; the gameplay one lists four animation sets and loops. Why the quest one lasts 2.4 s rather than 6 s, and where its T pose comes from, are open (unverified leads: the clips sit in the `cinematics` slot that scenes drive, and the workspot enters the clip with no transition animation, where the gameplay one walks in).

**What A1 decides:**

- A workspot plays on a person REDnode spawned when the person carries the workspot component and is the device. No separate device entity is needed (and a bare entity cannot be one).
- Gameplay workspots work as they are: they loop and enter smoothly. `world.useWorkspot` can ship for them.
- A quest workspot plays outside its scene, but once, briefly, with a T pose at its start, and it does not loop cleanly by playing it again. A quest's own clip shown well (looping, no T pose) needs more: most likely a workspot of REDnode's own around the clip (a looping sequence, the clips in the gameplay slot, an entry), written with REDbridge and swapped in with REDswap, or kept in a package's archive. That is a second spike, to agree with the owner.

### A1 test

REDnode 0.66.0 (any since 0.58.0), Codeware, game 2.5, the Animation test copied into the apps folder. Stand V somewhere open and flat, outside combat.

1. In the Mod Manager switch on **Animation test** (it asks for no permission). Its requirements line says OK for Codeware and the world API.
2. **Spawn the person** (the paramedic, Hold still off). Expected: a Trauma Team medic 3 m ahead, facing V; the log has the appearance (and the gender if the game answers it).
3. Press **Arms crossed (gameplay)**, **Make the device**, then **Play: device, actor data**. Expected: a box at the medic's feet; the medic walks or slides into the workspot and stands with arms at the sides or crossed. Say what you see. The log's "in a workspot" should read true.
4. **State**. Expected: in a workspot true, and its flags. **Jump to it** (stand__2h_on_sides__01), then **Its length**: a length above 0.
5. **Fast exit**, then **State**. Expected: the medic leaves the pose; in a workspot false.
6. Press **Medic 1**, **Make the device** (it replaces the box), **Play: device, actor data**. Expected, the question #39 asks: does the quest's medic idle play on this spawned medic outside its scene? Say what you see (the loop, a T-pose, nothing). Then **State**, **Its length** and **Jump to it**.
7. If step 6 did nothing: **Stop**, then **Play: device, device data**, **State**; then **Stop**, **Play: NPC way**, **State**. Say which, if any, played.
8. Switch **Hold still** on, **Spawn the person** again, **Make the device**, and the way that worked. Expected: whether the hold command stops the workspot.
9. Press **Medic 2** and **Soldier 1** in turn, each with **Make the device** and the way that worked. Expected: each plays its own loop (or the same failure).
10. **Remove all**, then switch the app off. Expected: the medic and the box gone.

What the answers decide is in "What A1 decides" above; A2, the call, is built from them.

## A written workspot (#46)

Asked for by EDGEdir in [#46](https://github.com/Edgemodders/REDnode/issues/46) on 2026-11-16 (agreed with the owner): EDGEdir is a director tool, a timeline of NPC actors each playing a track of animation clips, and its route into the game is the second spike A1 named: a `.workspot` written for each actor that holds that actor's clips, played with `world.useWorkspot` and jumped through clip to clip. Taken the same day, after A2's test.

**What the game's own workspot shows** (the arms-crossed one, read with REDbridge, game 2.5):

| Fact | For a written workspot |
|---|---|
| The tree is `workSequence`s; a sequence's `idleAnim` is what the person loops while idle, and the `workAnimClip`s in it play once | A clip that should hold or loop is a sequence whose `idleAnim` is the clip |
| The animation sets are listed under `finalAnimsets[].animations.cinematics`, the same slot the quest workspots use, with a rig (`man_base.rig`) and `loadingHandles` | The slot is not what gave the quest workspots their T pose (A1); the missing walk-in remains the lead (unverified) |
| Walk-ins and walk-outs are `workEntryAnim`/`workExitAnim` entries, reactions `workReactionSequence`, turns `workLookAtDrivenTurn`, a `workFastExit` at the end; `customTransitionAnims` names a transition between two idles; `inertializationDurationEnter` 0.5 | The "bare" version keeps only the clips and the fast exit, to find the fields needed at the least |
| The resource also holds a compiled graph (`rootNode`, `nodesToInit`) | Copied from the game's file as it is; whether a different set of clips needs it changed is part of the test |

**The spike** (the **Director spike** app, `packages/overlay/apps/director-spike`, through REDbridge, archives, api and world only, no REDnode change):

| Step | How |
|---|---|
| Build | Extracts the game's arms-crossed workspot through REDbridge, writes two workspots of its own into the app's data folder, and packs them into `zzz_rednode_s46.archive`: **full** (the game's tree kept, the test clips added) and **bare** (the test clips and the fast exit only). Each test clip is a sequence whose idle is the clip, holding the clip once. Nothing derived from the game is committed: the app makes it on the player's PC |
| Clips | Four on the male rig, from four `.anims`: A `stand__2h_on_sides__01` (standing), B `stand__arms_crossed_front__01` (arms crossed), C `q001_00c_trauma_arrives___med_1_idle__01` (the prologue medic's quest clip, from `quest_custom`), D `stand__2h_on_sides__01__to__walk_0__turn0__01` (a step off, with root motion). Each name checked in its `.anims` with REDbridge |
| Swap | `archives.reload` of the archive (REDswap) |
| Actors | Two paramedics beside V carrying the chosen workspot (`world.spawn({ workspot })`), played with `world.useWorkspot` |
| Jumps | `SendJumpToAnimEnt` to A, B or C on both actors, blended or instant (Snap) |
| Gap and root motion | D on both, then nothing: how far each moved at 3 and 6 s, and whether they are still in the workspot |
| Timing | Jumps on `setTimeout` at 0, 2, 4, 6 and 8 s for both actors: each timer's lateness, the frame it fired on, and how far apart the two actors' jumps went out |
| Weather | Reads what the script API offers: on 2.5, `worldWeatherScriptInterface` only reads (rain intensity and type, listeners), and RED4ext's address list names no weather function, so setting it is research (the engine's weather system by static reading, or a quest node) |

The two workspots were written, read back and packed outside the game the same day (scratchpad `s46/make.py`, the same steps the app takes): full 12,641 bytes, bare 3,866 bytes, both read back by REDbridge.

### A written workspot: test

REDnode 0.66.8, Codeware, REDbridge found (the Mod Manager's **Get REDbridge**), game 2.5. Stand V somewhere open, outside combat.

1. Copy the Director spike into the apps folder. In the Mod Manager switch it on, with both its **Allowed** switches (bridge and archives).
2. Press **Build**. Expected: "full" and "bare" with their sizes, and the archive's path.
3. Press **Swap in**. Expected: "1 swapped ... via redswap".
4. **Use bare** is chosen. Press **Spawn**, then **Play both**. Expected: two paramedics, both "started", standing in clip A with no walk-in. Say whether there is a T pose.
5. Press **B arms crossed**, then **C quest medic**, then **A standing**. Say whether each change blends or snaps, and whether C (the quest clip) plays and holds, with or without a T pose.
6. Switch **Snap** on and press **B**, then **A**. Say how it differs.
7. Switch Snap off. Press **Step off, then nothing**. Say what the actors do at the end of the step: hold the last pose, loop it, or leave the workspot. The log has how far they moved.
8. Press **Timed run (8 s)**. Say whether the two actors change together. The log has each jump's lateness.
9. Press **Use full**, **Spawn**, **Play both**, and repeat steps 4 and 5. Say what differs (a walk-in, the T pose).
10. Press **Read the weather**, then **Remove the actors**, and switch the app off.

### A written workspot: first run

Run on 2026-11-16 by the owner on the laptop, REDnode 0.66.8, Director spike 0.1.0, game 2.5, steps 1 to 5 (the rest not reached).

| Step | Found |
|---|---|
| Build | Both workspots written and packed through REDbridge in 23 s (the first REDbridge call of the session included) |
| Swap | 75 ms through REDswap |
| Spawn and Play | Both actors "started"; a brief T pose at the start |
| Jumps | Unreliable: most presses changed nothing seen, or late. The workspot itself held: `isActive` true, our `s46_bare.workspot` |
| End | 40 to 80 s after each Play both actors were out of the workspot, and the jumps after that did nothing |

Why (from the workspot as written, unverified): each clip's sequence had `loopInfinitely` off, so a sequence played its clip once and the workspot moved on to the next sequence by itself (`disableAutoTransition` off): A, B, C, D, then the fast exit, which ends the workspot. The actors were already running through the clips on their own, so a jump to a clip often landed on what was already playing or about to, and once past the fast exit there was nothing to jump in.

**0.2.0** writes each clip's sequence with `loopInfinitely` on (a switch, **Clips loop until a jump**, on by default; off writes them as 0.1.0 did), adds a second way to jump, by the sequence's entry id (`SendJumpCommandEnt`, switch **Jump by entry id**), logs each actor's state after a jump, and adds **Watch 30 s**, a line each time the actors' state changes. Its test is the same steps, with these between steps 4 and 5: press **Watch 30 s** and say whether the actors hold A; and step 5 is run twice, by name and then by entry id.

### A written workspot: second run (0.2.0)

Run on 2026-11-16 by the owner on the laptop, REDnode 0.66.8, Director spike 0.2.0 (clips loop until a jump), game 2.5, every step.

| Question | Found |
|---|---|
| Hold | **Yes**: with `loopInfinitely` on, both actors stayed in clip A for the 30 s watch and in the workspot through every jump after |
| Start | A brief T pose at the first play, with bare and with full |
| Jump, `instant` false ("blend") | The jump waits for the clip playing to reach its end: B came about 20 s after the press (A, `stand__2h_on_sides__01`, is 25.5 s long), and the timed run's jumps all showed about 10 s late though each was sent on time. By name and by entry id behaved alike |
| Jump, `instant` true ("snap") | **The one to use**: at once, and a smooth blend from the current pose (the game's inertialization), no T pose and no snap. The button's name was wrong: `instant` is "now", not "no blend" |
| The quest clip (C) | A T pose that stays, by name and by entry id. Same rig (`man_base.rig`), same compressed buffer layout and joint count as the gameplay clips (checked with REDbridge), so the cause is not in the clip's format (open) |
| Root motion (D, a step off into a walk) | 0.00 m moved at 3 and 6 s, still in the workspot: a workspot does not move the person by a clip's root motion (or the clip has none applied there); the actors paused and looped |
| Timing | The timers fired 0 to 13 ms late, both actors' jumps in the same frame (0 ms apart), the game at about 41 frames a second on the laptop |
| Full (the game's tree kept) | After the arms-crossed idle the actors walked a few steps away and were out of the workspot, and no jump worked after that: the game's own entries, reactions and exits take over. The bare tree is the base to write from |
| Weather | Read only (first run) |

What it decides for EDGEdir (#46): a written workspot per actor works as a track: write each clip as a sequence whose idle is the clip with `loopInfinitely` on, keep only the clips and a fast exit, start it with `world.useWorkspot`, and move between clips with an **instant** jump (by name or by entry id), timed from the package. Open: quest clips (C's T pose, as in A1), the T pose at the first play, and moving a person along a path (root motion is not applied: a walk needs the person moved, or the game's own walk).

### A written workspot: round 3 (quest clips and the first play)

Agreed with the owner on 2026-11-16 after the second run: one short round on the quest clip's T pose and the T pose at the first play, then a REDnode call that writes the workspot.

What the game's own quest medic workspot (`q001_00c_trauma_arrives___med_01_idle__01.workspot`, read with REDbridge) has that 0.2.0's did not:

| The game's quest workspot | 0.2.0's |
|---|---|
| One animation set, the quest one, at priority 200 | Four sets; the quest one at priority 128 |
| The clip as the sequence's idle, with a `workPauseClip` of 2.5 s inside (flags 32) | The clip as the idle and as a `workAnimClip` (flags 2) |
| `loopInfinitely` off | On |

The quest clip's own file matches the gameplay ones (rig `man_base.rig`, compressed buffers, 71 joints), and A1 saw the game's quest workspot play after a T pose, so the clip can play on this person. REDbridge writes the game's quest workspot back byte for byte the same size (2,387 bytes).

**Director spike 0.3.0** adds one more person, Q, 4.5 m ahead, and six workspots for it, each changing one thing:

| Variant | What it is |
|---|---|
| game | The game's quest medic workspot as it is: the control |
| copy | That workspot read and written back by REDbridge: our write path |
| copyloop | The copy with its sequence looping |
| solo200 | Ours, from the arms-crossed tree: the quest clip only, its set alone at priority 200 |
| solo128 | The same at priority 128 |
| mixed200 | 0.2.0's four clips with the quest set at priority 200 |

Each button removes the last Q, spawns a new one with that workspot, waits 1.5 s, plays it and logs Q's state for 12 s. **Spawn, wait 10 s, then play** spawns the pair and waits before playing, to see whether the first play's T pose is the animation sets loading.

### A written workspot: round 3 test

REDnode 0.66.8, Director spike 0.3.0, REDbridge, game 2.5. Stand V somewhere open, outside combat.

1. Switch on **Director spike (#46)** with both **Allowed** switches. Press **Build** (it now also says "quest variants: ... written"), then **Swap in**.
2. Press **game**. Say what Q does: plays the medic idle, a T pose first and then the idle, or a T pose that stays.
3. Do the same for **copy**, **copyloop**, **solo200**, **solo128** and **mixed200**, one at a time, waiting for each to finish (about 15 s).
4. With **Use bare** chosen, press **Spawn, wait 10 s, then play**. Say whether the T pose comes at the play.
5. Press **Play both** again on the same two. Say whether the T pose comes this time.
6. Press **Remove the actors** and switch the app off.

### A written workspot: round 3 results

Run on 2026-11-16 by the owner on the laptop, Director spike 0.3.0, every step.

| Variant | Q did |
|---|---|
| game | Played the medic idle, **no T pose** |
| copy | A brief T pose, then the medic idle |
| copyloop | A brief T pose, then the medic idle, looping |
| solo200 | A T pose that stays |
| solo128 | A T pose that stays |
| mixed200 | A brief T pose, then standing (clip A) |
| Spawn, wait 10 s, then play | A brief T pose, then standing: waiting after the spawn does not help |
| Play both again on the same two | No T pose |

What it shows:

- **The quest clip plays from a workspot written by REDbridge** (copy, copyloop), so neither the write nor the loop is the cause. Priority is not either (solo200 and solo128 alike).
- **It never plays from a workspot built on the arms-crossed one** (solo, mixed). Ours kept that workspot's animation setup `hash` (`16575116506810456289`) after changing its list of sets. The game's quest workspot has its own (`991092134768372540`), and the arms-crossed one's setup holds the two gameplay sets the A and B clips come from, but no quest set. The lead (unverified): **the engine finds a workspot's animation setup by that hash**, so ours got the arms-crossed setup: A and B play, the quest clip is not in it.
- **The brief T pose comes at the first play of a workspot file that has not been used yet** (the game's file had no T pose, our copy of the same content had one; a second play on the same people had none; waiting after the spawn did not help): the workspot loads when it is first played, not when the person carrying it spawns (unverified).

### A written workspot: round 4 (the hash and preloading)

**Director spike 0.4.0** keeps round 3's controls and replaces its variants:

| Variant | What it is |
|---|---|
| game, copy | Round 3's controls |
| solo-keep | The quest clip in ours, keeping the arms-crossed hash (round 3's solo200) |
| solo-0 | The same with the hash 0 |
| solo-quest | The same with the game's quest workspot's hash (a setup with the same one set) |
| solo-new | The same with a new hash, FNV-1a 64 of the list of set paths |
| mixed-0, mixed-new | 0.2.0's four clips with the hash 0, or new: Q starts in A and jumps to C after 4 s |
| copy, preloaded | The copy under its own file name, loaded first through Codeware's `ResourceDepot.LoadResource` (the token kept), then spawned and played |

If solo-0 or solo-new plays, the writer sets that hash and every set works; if only solo-quest plays, the hash must match how the engine makes it (research). If the preloaded copy has no T pose, the writer's call preloads.

### A written workspot: round 4 test

REDnode 0.66.8, Director spike 0.4.0, REDbridge, game 2.5. Stand V somewhere open, outside combat. Start from a fresh game start if you can, so no variant file has been played before.

1. Switch on **Director spike (#46)** with both **Allowed** switches. Press **Build**, then **Swap in**.
2. Press **copy, preloaded (its own file)** first. Say whether Q shows a T pose before the medic idle.
3. Press **solo-keep**, **solo-0**, **solo-quest** and **solo-new**, one at a time, waiting for each (about 15 s). For each, say: the medic idle, a brief T pose then the idle, or a T pose that stays.
4. Press **mixed-0**, then **mixed-new**. Q starts standing and jumps to the quest clip after 4 s. Say whether the quest clip plays.
5. Press **Remove the actors** and switch the app off.

### A written workspot: round 4 results

Run on 2026-11-16 by the owner on the laptop, Director spike 0.4.0, every step.

| Variant | Q did |
|---|---|
| copy, preloaded | A T pose first, then the medic idle, then standing (the copy does not loop) |
| solo-keep | A T pose that stays |
| solo-0 | A T pose that stays |
| solo-quest | A brief T pose, then the medic idle, looping |
| solo-new | A brief T pose, then the medic idle, looping |
| mixed-0, mixed-new | A brief T pose, standing for 4 s, then the medic idle after the jump (reported for both together) |

What it decides:

- **The animation setup's hash is the cause of the quest clip's T pose**, as round 3's lead said: the engine finds a workspot's animation setup by it. Kept from the template, the person gets the template's sets; 0 does not work either; **a new hash made from the list of sets works**, as does one matching a setup with the same sets. A written workspot sets `finalAnimsets[].animations.hash` to FNV-1a 64 of its set paths, and then any animation set plays, quest clips too. (mixed-0 was reported with mixed-new; on its own it may differ from solo-0, unverified.)
- **Loading the workspot file first does not remove the brief T pose** (Codeware's `ResourceDepot.LoadResource`, the token kept). Round 3 saw none on a second play by the same people, and the game's own quest workspot showed none, while REDbridge's copy of it with the same hash did: the T pose belongs to a file's first play, not to its setup or its loading. Open: whether a new person playing a file already played shows it. If not, a written workspot can be played once on its actor before the scene starts (a warm-up while it is out of view).

### A written workspot: the call (REDnode 0.66.9)

Agreed with the owner on 2026-11-16 after round 2: the spike's writer as a REDnode call, so EDGEdir does not write game files itself. Built the same day with the four rounds' recipe, in `packages/rednode/src/workspot.ts`:

| Call | What it does |
|---|---|
| `world.writeWorkspot(name, { clips, rig?, swap? })` | Writes `rednode\workspots\<package>\<name>.workspot` through REDbridge from the game's arms-crossed workspot (read on the player's PC): one sequence per clip, its idle the clip, looping unless `loop: false`, a fast exit, one animation setup on `rig` (default `man_base.rig`) listing the clips' sets at priority 200, with a hash of its own (FNV-1a 64 of the rig and sets). Packs every workspot of the package into `zzz_rednode_ws_<package>.archive` in its data folder and swaps it in (`archives.reload`). Answers `path`, `entries` (name, anim, set, entry id), `archive`, `ms`, `swap` |
| `world.jumpWorkspot(id, to, { instant? })` | To a name `writeWorkspot` gave (by entry id), an animation's name, or an entry id. Instant by default |
| `world.useWorkspot(id, { entry })` | Now jumps instantly, and takes the same names and ids |

Needs the `bridge` and `archives` permissions and REDbridge. Checked against the real REDbridge with a stand-in host (scratchpad `ws/check.mjs`, 18 checks): the tree read back has the sequences, ids, loops, sets, hash and handles; two workspots share one archive; a rewrite replaces one; bad names, no clips and a repeated name are refused.

For EDGEdir's questions on #46: a workspot entry has no in or out point, speed or repeat count (`workAnimClip` has only the animation's name and a blend-out time; unverified for other entry types), so a clip cut short is a jump timed by the package, and speed is preview-only.

### A written workspot: the call's test

REDnode 0.66.9, Director spike 0.5.0, REDbridge, game 2.5. Stand V somewhere open, outside combat.

1. Switch on **Director spike (#46)** with both **Allowed** switches.
2. Under **11. world.writeWorkspot**, press **Write and swap**. Expected: the workspot's path, four entries (stand, crossed, worried, step) and "swapped".
3. Press **Spawn two with it**, then **Play**. Say whether there is a brief T pose, then both standing.
4. Press **worried** (the quest clip), **crossed**, then **stand**, a few seconds apart. Expected: each at once, blended, and the quest clip plays and loops.
5. Press **A new person, same file**. A third person spawns beside them with the same workspot and plays it. Say whether it shows a T pose: if not, a warm-up play per workspot file is enough.
6. Press **Remove the actors** and switch the app off.

### A written workspot: the call's test results

Run on 2026-11-16 by the owner on the laptop, REDnode 0.66.9, Director spike 0.5.0. **Passed.**

| Step | Found |
|---|---|
| Write and swap | The workspot, its four entries and the swap, in 29 s (REDbridge's start and the template's read included) |
| Spawn, Play, jumps | The first try skipped **Play** (the log has no Play line), so the actors stood in their own idle and the jumps did nothing. After a respawn and Play: both started, and **worried** (the quest clip), **crossed** and **stand** each went at once, blended, the quest clip playing and looping. Jumps answer in about 70 ms for both |
| A new person, same file | A brief T pose, then standing: **the first play's T pose comes once per person**, not per file (round 3: none on the same people's second play) |

So a scene starts each actor's workspot once while the actor is out of view. `world.jumpWorkspot` answered as if it jumped when the person was not in the workspot; it now answers false then (Director spike 0.5.1 says "press Play first").

### Weather (#46): the static reading

Game 2.5 has no script call that sets the weather: `worldWeatherScriptInterface` (`GameInstance.GetWeatherSystem`) only reads the rain, and the exe has no `SetWeather` string other than the quest node's class name (2.31 had none either). Quests set it with the node `questPlayEnv_SetWeather`. A static reading of 2.5's exe (scratchpad `wx/`; no game code committed) found what that node does:

| Part | What it is (2.5) |
|---|---|
| The node | `questPlayEnv_SetWeather`: `weatherID` (a `WeatherPresets` record) at +0x30, `source` (CName) +0x38, `blendTime` +0x40 (default 5 s), `priority` +0x48, `reset` +0x4C. Its run function is slot 0x108 of its vtable |
| The run | Reads the weather system from the quest context (+0x1C8). With `reset`, it sets the system's flag at +0x8C to 1 and does nothing else. Otherwise it looks up the record's `name` flat (the state's name, `WeatherPresets.Rain` is `24h_weather_rain`) and calls the weather system's setter; when that answers true, it sets the flag to 0 |
| The flag (+0x8C) | 1 when the system is made (the game's own weather cycle on), 0 while a quest holds the weather. Saved with the game |
| The setter | `bool (system, state name, source name, blend seconds, priority)`. Finds the state by name among the world's states; the same state from the same source changes nothing (false). Then it stores the source (+0x98) and the priority (+0xA0, at most 7, passed on to the environment's blending) and blends to the state. The game's own cycle calls it with the source `RuntimeSystemWeather` and priority 0; a save load calls it too |
| The system | `worldRuntimeSystemWeather`, the object the script interface keeps at +0x40 (its native `GetRainIntensity` reads +0x108 of it). The states are the world's `worldEnvironmentDefinition.weatherStates`, reached through the system's +0x60 and that object's +0x120; the current state's index is +0x90 (+0x88 while +0x84 is set) |
| The states | The `WeatherPresets` records name 15: `24h_weather_sunny`, `_light_clouds`, `_cloudy`, `_heavy_clouds`, `_fog`, `_rain`, `_toxic_rain`, `_pollution`, `_sandstorm`, and quest ones (`q302_deep_blue`, `q302_light_rain`, `q302_squat_morning`, `q306_epilogue_cloudy_morning`, `q306_rainy_night`, `sa_courier_clouds`). Which of them a world has is read from the game |

### Weather (#46): built (REDnode 0.66.10)

Agreed with the owner on 2026-11-16 ("Yes please proceed", after the call's test). The plugin does what the quest node does, with nothing found by a byte pattern over the whole exe:

| Part | Where |
|---|---|
| `weather.state`, `weather.set`, `weather.reset` | `native/src/overlay/weather.cpp`, on the game thread, refused while V is not in the world (`GetWeatherSystem` crashed the game at its start, #25). The setter's address and the flag's place come from the node's own run function (from an instance made through RTTI), read instruction by instruction (`weather.hpp`, unit test `native/tests/weather_test.cpp` on made-up code; on the real 2.5 exe it finds the setter at +0x97d1fc and the flag at +0x8C, scratchpad `wx/realcheck.cpp`). Every object on the way is checked by its class before it is used. Each set and reset is logged (`Weather: ...`) |
| `world.weather()`, `world.setWeather(state, { blend, priority })`, `world.resetWeather()` | `packages/rednode/src/world.ts`. A state is a name from `world.weather().states` or a `WeatherPresets` record. No permission needed |
| The host | `weatherCall` in main.js: sets come from the source `REDnode`, and the package holding the weather is kept. It is given back to the game's cycle when that package stops. When V comes into the world (a load), the save's own weather counts; one REDnode held when the save was made is given back (a set in the 2 s before is the package's, not the save's) |
| Assistants | MCP `world_weather` (reads, no ask) and `world_weather_set` (a state or a preset, `blend`, or `reset: true`; asks first) |
| The spike | Director spike 0.6.0: section 7 reads the weather, sets rain (10 s), fog (by its preset record, 10 s) and sunny at once, and gives it back |

Unverified until the test: that the game's cycle leaves a held weather alone, how long a reset takes to show (the cycle moves on in its own time), what the priority changes, and whether a quest overrides REDnode's weather. Checked outside the game: the host with a stand-in plugin (scratchpad `wx/check`, 12 checks: sets name the source `REDnode`, a preset reaches the plugin as its state, unknown states and presets are refused, a quest's hold is left alone, the hold is given back at a hot reload and at a load) and the MCP tools (6 checks).

### Weather (#46): test

REDnode 0.66.10, Director spike 0.6.0, game 2.5. Stand V outside, in the open, at any time of day.

1. Switch on **Director spike (#46)** in the Mod Manager (its **Allowed** switches are for the workspot steps; the weather needs none).
2. Under **7. Weather**, press **Read the weather**. Expected: the state now, "the game's cycle", and the list of states in the log.
3. Press **Rain**. Expected: "applied ... held", and over about 10 s the sky clouds over and it rains. Say how long it took.
4. Press **Read the weather**. Expected: `24h_weather_rain`, held by REDnode (director-spike).
5. Wait two or three in-game hours (the Pause menu's **Skip time**, or just play) and say whether it still rains: the game's own cycle must leave it alone.
6. Press **Fog**. Expected: fog over about 10 s.
7. Press **Sunny, at once**. Expected: a clear sky with no blend.
8. Press **Give it back**, then **Read the weather**. Expected: "the game's cycle". Say whether the weather changes later on its own.
9. Press **Rain** again, then switch the app off in the Mod Manager. Expected in the host log: "Weather of director-spike given back to the game's cycle".
10. Optional: press **Rain**, make a save, load another save, then load that one. Expected: the rain from the save, given back to the game's cycle (a host log line says so).

### Weather (#46): first run (0.67.0, 2026-11-18)

Dev PC, REDnode 0.67.0 (it carries 0.66.10's weather), Director spike 0.6.0. Every step passed but 9.

| Step | Result |
|---|---|
| 2 | `24h_weather_light_clouds`, the game's cycle; 19 states listed |
| 3 | Rain at once, a smooth change over a couple of seconds (the blend asked for 10 s) |
| 4 to 8 | As expected: held by director-spike, still held after skipping time, fog, sunny at once, back to the game's cycle |
| 9 | **Failed:** switching the app off did release the hold (host: "Weather of director-spike given back to the game's cycle (the mod stopped)"; plugin: "back to the game's own cycle"), but the rain stayed: releasing a hold leaves the weather as it is until the game's cycle next moves on, which can take minutes. Step 8's Give it back had done the same with the sunny sky |

Decided with the owner the same day: giving the weather back blends back to the weather from before. Built in REDnode 0.67.2 (below).

### Weather given back: built (0.67.2)

| Piece | What |
|---|---|
| The weather to come back to | Read with `weather.state` just before REDnode's first hold (a set while nothing REDnode holds it) |
| Giving it back | `world.resetWeather()`, a package stopping, MCP `world_weather_set` with `reset`: a set of that weather with a 10 s blend. The game's cycle had it: REDnode holds it through the blend and releases the hold 11 s later. A quest held it: the set is in the quest's name and priority, so the quest's hold is as it was |
| `restore: false` | `world.resetWeather({ restore: false })` only releases the hold, as before |
| A set during the blend back | Holds again; the weather to come back to stays the same |
| A save loaded | Forgets the weather to come back to: the save brought its own |
| Answer | `{ held: false, was, restored, to }`: `restored` names the weather blended back to, `to` is `cycle` or the quest's name |

Stand-in check (scratchpad `wx/check`, now with the quest's hold put back at a hot reload, and a fog over the cycle's rain given back to the rain, then released): all pass. Unverified in game: whether the game's cycle leaves the weather alone during the 10 s blend once REDnode holds it (it held for skip time in the first run).

### Weather given back: retest (0.67.2)

REDnode 0.67.2, Director spike 0.6.1. Stand V outside.

1. Switch on **Director spike (#46)**. Under **7. Weather**, press **Read the weather** and note the weather now (for example light clouds).
2. Press **Rain** and wait for the rain.
3. Press **Give it back**. Expected: "blending back to `<the weather of step 1>` over 10 s, then the game's cycle", and over about 10 s the rain stops and the sky goes back to step 1's weather.
4. Press **Read the weather** after 15 s. Expected: step 1's weather, the game's cycle.
5. Press **Rain**, wait for it, then switch the app off in the Mod Manager. Expected: as in step 3, the sky goes back to step 1's weather (host log: "blending back to ..., then the game's cycle (the mod stopped)").

**Passed in game on 2026-11-18** (dev PC, REDnode 0.67.2, Director spike 0.6.1), every step. Host log: rain held at 03:42:41 with cloudy to come back to; Give it back at 03:42:55 blended back to `24h_weather_cloudy` and released it at 03:43:06; the app switched off at 03:43:21 did the same, released at 03:43:32. #46's weather is done.

### Weather on game 2.51 (0.98.1)

Found by another session in 2026-12 and known since 0.92.1: on 2.51 the weather calls refused, because the plugin's reader of the quest weather node's code (weather.hpp) did not recognise 2.51's code. The static reading on 2026-12-14 (helpers in this session's scratchpad `g251/`: `wx2.py` finds the node by its shape, `vtcmp.py` lines up the vtables, `wxread.py` runs the reader's logic on both exes):

| | Game 2.5 | Game 2.51 |
|---|---|---|
| The node's run function | +0x97d178, vtable slot 0x108 | +0x2c67650, vtable slot 0x108 (the vtables line up slot for slot) |
| The weather system from the quest context | `mov rbx, [rdx+1C8h]` | `mov rdi, [rdx+1C8h]` |
| The setter call | `mov [rsp+28h], ecx ; mov rcx, rbx ; call +0x97d1fc`, 0x54 bytes in | the priority stored earlier (`mov [rsp+28h], r8d`), then `mov rcx, rdi ; call +0x17575f0`, 0xA3 bytes in |
| The held flag | `mov byte [rbx+8Ch], 0` on success, `1` at a reset | `mov byte [rdi+8Ch], 0` and `1`: the same flag |
| The setter | (system, state, source, blend, priority); reads +0x84, +0x88, +0x90, +0x98 | the same arguments and fields |
| The states | system +0x60, then +0x120 | the same |

So 2.51 is the same code compiled again. REDnode 0.98.1's reader follows whichever register the node loads the system into (no REX, not rsp or rbp), no longer needs the priority's store right before the call, and reads 0x100 bytes rather than 0xA0. Its unit test has a 2.51-shaped case; the reader's logic ported to Python finds the right setter and flag in both real exes. Unverified in game. The weather system in the script interface (+0x40) is checked by its class at run time, so a change there refuses rather than misreads.

### Weather on game 2.51: test

REDnode 0.98.1, Director spike 0.6.1 (in the player zip's apps), game 2.51. Before: switch on **Director spike (#46)** with its **bridge** and **archives** switches. Stand V outside.

| # | Do | Should see |
|---|---|---|
| 1 | Under **7. Weather**, press **Read the weather** | A state name such as `24h_weather_cloudy` and "the game's cycle" (no "not available") |
| 2 | Press **Rain** | Within about 10 s it rains |
| 3 | Press **Give it back** | "blending back to" step 1's weather; over about 10 s the rain stops |
| 4 | Press **Sunny, at once** | The sky clears at once |
| 5 | Switch the app off in the Mod Manager | The sky blends back to step 1's weather |

Claude reads the plugin log for the `Weather: setter at` line (register 7 on 2.51).

### Weather on game 2.51: results (2026-12-15)

**Passed in game, all 5 steps** at the owner's eye (dev PC, REDnode 0.98.1 through EDGEdeck, Director spike 0.6.1). The plugin found the node on 2.51 (`Weather: setter at +0x17575f0, held flag at +0x8c, quest context +0x1c8, system in register 7`); Rain set and held `24h_weather_rain` (blend 10 s), Sunny at once set `24h_weather_sunny` (blend 0), and switching the app off blended back to the weather before it and gave it to the game's cycle 11 s later.

**Seen in the log, not a fault of the test:** step 1 read the weather as already *held by REDnode* (priority 7), so Give it back at step 3 only released the hold, as designed for REDnode's own hold, rather than blending back to the cloudy sky of step 1. The hold came in with the save: a REDnode hold from an earlier run stays in the save's weather state, and the host's check at each load (`weatherAfterLoad`, which gives such a hold back) logged nothing at this load, so its read likely came before the plugin counted V as in the world (on 2.5 the same check passed). Weather calls refused on 2.51 until 0.98.1, so saves made since may carry the old hold. The follow-up is built in REDnode 0.99.0 (below). Unverified: the priority field (+0xA0) on 2.51, read for the answer only.

### A weather hold carried in a save (0.99.0)

RN45's log showed a weather held by REDnode in a freshly loaded save, and the host's check at V's arrival had found nothing to give back. The check read the weather once, the moment V entered the world; the save's weather likely comes a little later (the moment is unverified). Two changes in main.js, no change in the plugin:

- `weatherAfterLoad` looks at 0, 1, 2, 4, 8, 15 and 30 s after V arrives, gives back a REDnode hold whenever it finds one, and stops when a package sets the weather, at the next load, or when V leaves the world. The log line says how long after V arrived it was found, which answers when the game brings it.
- A set made while such a leftover holds the weather now keeps that weather as the one to come back to, as the game's cycle's. Before, giving it back only let go.

### A weather hold carried in a save: test (0.99.0)

Claude drives it over MCP in the same test session as `game_input`'s test (docs/game-tests.md, "Step 3 test"), V outside.

| # | Do | Should see |
|---|---|---|
| 1 | `world_weather_set` to rain, wait for it, then make a manual save with the game's own menu | It rains; a new save |
| 2 | `game_load` that save | Within 30 s the host log says "from a save held by REDnode, given back to the game's cycle", with the seconds after V arrived |
| 3 | `world_weather` 35 s after V arrived | `held: false` |

**Passed on 2026-12-18** (dev PC, REDnode 0.101.1, Claude driving in RN46's test session): rain set, a manual save made by the owner, `game_load` with `last: true` (since `game_saves` got no list from the game, twice). The host log said the weather from a save held by REDnode was given back to the game's cycle 8 s after V arrived, and `world_weather` then read `held: false`.

## An environment of a mod's own (#71): the static reading

Asked for by EDGEfab (its Shadow Box) and EDGEspace on 2026-12-15: apply an `.envparam` of a mod's own to the whole world while a package runs, and take it off again. No script call does it; the game does it with the quest node `questPlayEnv_NodeType`, the sibling of the weather node. Read in 2.51's exe the same night (helpers in this session's scratchpad `g251/`: `strref.py`, `envvt.py`, `dis.sh`; no game code committed). **Nothing is built or tried.**

| Part | What it is (2.51) |
|---|---|
| The node | `enable` at +0x30, `envParams` (a resource reference) +0x38, `blendTime` +0x50. Its run function is slot 0x108 of its vtable, `+0x2c67180`, as the weather node's is |
| The run | Waits for the file, checks that it is a `worldEnvironmentAreaParameters`, and takes its `renderAreaSettings` (+0x40 in the resource). Then it fills a small request: priority 7, the blend time, the settings' address, two fixed fields (2 and 1) |
| On | `+0xea7fd0` (the environment system's +0x48, a handle to keep alive, the request). Finds an entry with the same settings in that priority's list, or adds one (0x40 bytes each, eight lists), under the system's own lock. The entry holds a strong handle to its owner: in the node's case the node itself, whose reference keeps the file loaded |
| Off | `+0xea66f0` (the environment system, the request). Finds the entries with the same settings in that priority's list; a blend time near 0 removes them at once, a longer one fades them out |
| The system | `worldRuntimeSystemEnvironment`. The weather system keeps it at +0x60, the object REDnode's weather calls already read the states through, so the way there is known and can be checked by class. The weather hands its own settings to the same two functions, at the priority of the weather's setter (0 for the game's own cycle) |

**What a build needs:** load the file by its depot path and hold it (REDnode has no call that loads a resource yet), find the two functions from the node's own code as `weather.hpp` does, and one holder at a time in the host, given back when the package stops, as the weather. No hook is needed.

**What only a run can say:** whether priority 7 from outside a quest wins over the weather and the place's own areas; whether a change takes effect while `TimeSystem.SetPausedState(true)` holds the game (the lists change at once, but the blend and the drawing may wait for the world's tick); whether a file swapped in with `archives.reload` is read afresh; and what a load leaves behind (the system likely goes with the world).

## World node registry (#24)

Asked for by EDGEbuilder in [#24](https://github.com/Edgemodders/REDnode/issues/24) for its world inspector: hover or click anything the game placed and see what it is and which sector and node it comes from, outline it, hide it for the session, list what is streamed in near the camera, and have the world stream around EDGEbuilder's camera. Entities are covered by `world.near` and `world.files`; static nodes (most buildings, street furniture, decals, lights, foliage) are not: nothing in the game API names the node a click hit, and on 2.5 a sector keeps a node's path only as a hash. RED Hot Tools solves it with hooks on sector loading and node-instance setup (its `WorldNodeRegistry`, MIT) but has no 2.5 build.

**Agreed with the owner on 2026-11-15:** a spike first, S24, with EDGEbuilder's first needs (`world.pick`, `world.highlight`, `world.setVisible`), then the rest after its test.

| Phase | What |
|---|---|
| **S24 Spike** (built, REDnode 0.66.0) | RED Hot Tools' registry ported into the plugin (`native/src/overlay/worldnodes.cpp`), started on demand; `world.pick` in bounds mode with the static collision cast beside it, `world.node`, `world.highlight`, `world.setVisible`; the World nodes test app |
| **N2** (after S24's test) | `world.nodes({ at, radius, kinds })`, `world.lookup(text)` (a node reference or hash), `world.observer(point)` (the world streaming around a point), `world.near({ at })`, MCP tools, entities in `highlight` and `setVisible`, the physics hit mapped to its node (RED Hot Tools' `GetPhysicsTraceObject`), and whether the hooks start with the game rather than on demand; for EDGEbuilder's picker (the owner's idea, 2026-11-15: a list of object types with checkboxes, so a player who never wants decals never picks one), `world.nodeKinds()` (the node classes the registry has seen, with how many of each) and `exclude: [...]` on `world.pick` beside `kinds` |

### S24: built (REDnode 0.66.0)

| Part | How |
|---|---|
| The registry | Hooks, through RED4ext and the address list's hashes (the same names in 2.31 and 2.5, all present in 2.5's list): `StreamingSector_OnReady` (a sector loaded: every node setup is copied, with its sector's path hash, its instance and node indices, its node's class, its place, orientation and scale, its global and proxy node ids and the interior flag), `StreamingSector_dtor` (forgotten), `WorldNodeInstance_Initialize` (a live instance tied to its setup, held by a weak handle) and `WorldNodeInstance_Attach` (a hidden node hidden again, on the game thread) |
| Started on demand | `world.nodeRegistry()` and the first `world.pick` attach the hooks; sectors that load from then on are recorded, so a save loads after it. Players who never use it run none of it |
| The 2.5 layout | RED4ext.SDK's 2.5 types grew `worldStreamingSector` by 8 bytes between 0x40 and 0xA0, so the node buffer RED Hot Tools reads at +0x40 might be at +0x48. The 2.5 exe's `StreamingSector_OnReady` (static reading, `dumpbin`) passes the sector plus 0x40 to a function and reads `localInplaceResource` at 0xA8, as the 2.5 SDK says, so +0x40 is likely. The plugin checks both at the first sectors (the setups' size a whole number of 0x90 setups, the node array within its capacity, each of the first 16 setups' node the one its index names) and logs the place that holds. The other layouts (the setup, the node instances, the render proxies) keep their sizes in the 2.5 SDK; their field offsets are RED Hot Tools' for 2.31, unverified on 2.5. Every read of game memory is in a `__try` function, so a wrong offset answers an error and counts a fault instead of crashing |
| Ids | `"0x<sector path hash>:<instance index>"`: the same each time the sector loads, which is what EDGEbuilder stores (sector, index, hash), and what REDbridge reads in the same sector outside the game |
| `world.pick` | Bounds mode: every recorded node near the ray whose box (the node's own box, from its `GetBoundingBox`, by its setup's scale, orientation and place) the ray crosses, nearest first, only attached instances unless `all`. Default ray: the camera's. With `physics` (default) the static collision is cast too (as world pins do), and each hit says whether its box holds that point. Boxes are worked out the first time a pick needs them and kept |
| `world.highlight` | The game's outline (`RenderProxy_SetHighlightParams` and the scanning state) on the node instance's render proxies, read by class as RED Hot Tools does: meshes, decals, bent meshes, destruction, instanced meshes, foliage, terrain, lights, particles |
| `world.setVisible` | `WorldNodeInstance_SetVisibility` and the render proxies' visibility, as RED Hot Tools does; the id is kept on a hidden list, so the node is hidden again when it streams back in |
| Clean-up | The host keeps what each package hid or outlined; when it stops, its hidden nodes show again and its outlines go |
| Licence | RED Hot Tools' MIT licence ships beside the plugin as `LICENSE-RedHotTools.txt`, and in THIRD-PARTY-NOTICES.txt |

Checked outside the game: the plugin builds and its tests pass; the host's path (the calls, the per-package lists, the show-again when the package stops) in the mock game with a stand-in plugin (scratchpad `n24/`, 7 checks and the clean-up). The registry itself needs the game.

### S24 first run: a crash, and the 2.5 layout (REDnode 0.66.0)

Run on 2026-11-15 by the owner on the dev PC. **Start** attached all four hooks; the save loaded with F9 crashed the game within a second. Every sector logged "found at neither +0x40 nor +0x48", then the game's crash report (`ReportQueue`, read with WinDbg's `cdbX64`) put the fault in REDnode's own buffer check, on a sector thread: it followed the node list's pointer at buffer+0x28 and read address 0x44. Its `__try` did not catch it: the game's crash handler takes the fault first, so in this game a guard must check memory before reading it.

What the dump and a static reading of 2.5's code showed:

| | RED Hot Tools (2.31) | Game 2.5 |
|---|---|---|
| The node buffer in a sector | +0x40 | +0x40 (the sector's 8 new bytes are inside the buffer) |
| Setups (0x90 each) | buffer+0x00 | buffer+0x00 (a sector of 1,130 setups) |
| The node list | buffer+0x28 | **buffer+0x30**; buffer+0x28 holds a small number (0x44 there) |
| The node references | buffer+0x38 | buffer+0x40 |
| A setup's node index | 16 bits at +0x78 | **+0x80** (the fields after +0x68 moved 8 bytes; +0x78 and +0x7C hold two distances, 150 and 187.5) |
| A node instance's place, orientation, scale, node | +0x30, +0x40, +0x50, +0x60 | the same (2.5's WorldNodeInstance_Initialize copies them there) |
| A node instance's state bits | +0x88 | **+0x8C** (Initialize and Attach set the same bits there) |
| WorldNodeInstance_SetVisibility | (instance, visible) | the same: sets the visible bit at +0x8D and calls the instance's visibility controller |

REDnode 0.66.1 (built, awaiting the rerun of the S24 test):

- The layout is found, not assumed: at the first sector with setups, each candidate (2.5's, 2.31's, and two others) is checked, and the one where each of the first 16 setups' node is the node its index names is logged and used. A sector is recorded after the game's own OnReady.
- Every pointer is checked with `VirtualQuery` before it is read; an object's class is asked for only when its weak self handle (+0x08) points back at it.
- Boxes come from each instance's mesh (a CMesh handle among its fields, its RTTI `boundingBox`), not worldNode's virtual GetBoundingBox, whose slot is unverified on 2.5. Without a mesh: a 1 m box at the node's place (`boundsFrom: "place"`).
- `setVisible` uses only the game's `WorldNodeInstance_SetVisibility`. `highlight` answers that it is not on 2.5 yet: the first live instance of each class logs its vtable slots and the fields that point at objects, for a static check of the render proxies' places.
- `WorldNode.interior` became `flags` (the raw 16 bits after the index); `NodeRegistryState.offset` became `layout`, `faults` became `refused`.

### S24 test: results (REDnode 0.66.1 to 0.66.7)

Run on 2026-11-15 by the owner on the dev PC, game 2.5, one build after another:

| Build | Found | Fixed in the next |
|---|---|---|
| 0.66.1 | The layout was found (node index at setup+0x70, 19 bits, read after the game's OnReady; the dump's +0x80 held something else then), but the save load "hung" | The detours pass every argument register and the return value through (OnReady turned out to be the sector's PostLoad, which returns nothing: not the cause) |
| 0.66.2 | Still "hung", with the sector hooks alone. A debugger attached to the running game (`cdbX64 -pv`) showed the sector hook in its setup loop, about 700 setups in several seconds out of 15,114 in one sector: two VirtualQuery calls per setup, milliseconds each in this game, while the game waited for the sector | VirtualQuery only for unknown memory: the layout candidates at the first sector, an instance class's fields the first time it is seen |
| 0.66.3 | The load took normal time (1,000 sectors recorded in 117 ms, 100,000 instances set up). The first pick crashed: a GI space instance's +0xB8 held a mesh in the instance scanned and flags in the next | The mesh field is trusted only for the mesh node instance families; a value that cannot be a pointer is never followed |
| 0.66.4 | Picks and hides worked; the pin showed what was chosen. The chosen node was often not the one aimed at: the ray starts inside a road's and terrain pieces' boxes, which hold the hit too. Hiding the bench worked; picks of a street lamp and a bin chose LOD stand-ins and terrain | Fit order (the smallest box holding the hit first); LOD stand-ins, occluders, collision, smart objects, GI spaces and shapes skipped unless `helpers`; entity nodes give their entity's id. The class lines located the render proxies at RED Hot Tools' places (one vtable at +0xC8 for meshes, +0xB0 decals, +0xE0 bent meshes), so the outline went on |
| 0.66.6 | The outline worked, on a ground decal: decals had a made-up 1 m box, smaller than the bench's real one | Mesh boxes rank before made-up ones; decals get a box from their scale (unverified) |
| 0.66.7 | **Passed**, steps 1 to 4, 6 and 7 (the owner; step 5, the street lamp, not passed: entities are N2's, below): the bench was line 1 with the pin under it ("box from mesh", 2.57 m3, holds the hit), **Outline** and **See-through, filled** lit it, **Hide** hid it (the instance's visible flag off) and **Show all hidden** brought it back. The registry knew 1,215 sectors and 270,065 nodes; a pick takes about 25 ms on the game thread (20 picks: median 25.7 ms, worst 27.3 ms; the first pick after a load 0.4 to 0.8 s while boxes are worked out) | |

The 0.66.7 log has the bench steps and the timing; the decal's outline and hide are in 0.66.6's log, and the owner reported the bin and the clean-up as written. **Step 5, the street lamp: not passed.** The lamp is an entity node (`crossing_light_1.ent`, a `worldEntityNode`; its neighbour `traffic_light_2.ent` too): with no mesh of its own it got the made-up 1 m box at its node's place, the static collision ray went through it (an entity's collision is its own), so the road's and decals' boxes held the hit and came first; and its line had no entity id, so the entity is not the object at +0xA0 (or EntityOf's check refused it). Entities in picks are N2's: the entity found from its node instance, its box from its visual components, and the ray cast against dynamic collision too (or `world.near`'s entities merged in). Decal boxes from their scale came out large (6.7 to 74 m3): the scale may be the full size of a box twice as big as assumed, unverified.

**Decided by the owner on 2026-11-18:** step 5 does not block REDnode's release. `world.pick` ships as experimental, for meshes, decals and other static nodes; entity nodes such as street lamps are N2's, with the type filter.

Still to do in N2: a pick on the game thread costs about 25 ms (a grid of the nodes by place would cut it), decal boxes from their scale are unverified, entities are reached by id but not hidden or outlined by `world.setVisible`/`world.highlight` yet, instanced meshes and foliage (one node, many copies) have one box for all, and the rest of N2's list.

### S24 test

REDnode 0.66.1 (0.66.0 crashed at step 2, above), game 2.5, REDbridge found (the Mod Manager's **Get REDbridge**, for names). Outdoors in the city, outside combat. The outline (steps 4, 5, 8) is not on 2.5 yet: those steps say "not done" with the reason, which is expected.

1. In the Mod Manager switch on **World nodes test** and its **Allowed** (the `bridge` permission, for names). Press **Start**. Expected: "hooks sectorReady, sectorGone, nodeInitialize, nodeAttach".
2. Load a save (any, in the city). Open the overlay and press **State**. Expected: "Buffer at 0x40" (or 0x48), thousands of nodes, live above 0, faults 0, bad 0, hide and outline yes.
3. Close the overlay, aim V's crosshair at a building wall or a bench about 10 m away, press F10, and **Pick**. Expected: a list of nodes with their classes and sectors; one says HOLDS THE HIT; the physics hit about where you aimed.
4. **Outline**. Expected: the chosen object outlined. Say what is outlined (the right object, a whole building block, nothing).
5. **See-through, filled**, then **Outline off**. Expected: a filled outline seen through walls, then none.
6. **Hide**. Expected: the object vanishes (its collision may stay). **Again by id**: it says HIDDEN.
7. **Show all hidden**. Expected: it comes back.
8. Pick a decal (graffiti or a poster) and a street lamp in turn, **Choose** the right line if it is not chosen, then **Outline** and **Hide** each. Say which work.
9. **Hide** one object, then switch the app off in the Mod Manager. Expected: the object comes back.
10. Switch it on again, **Start**, **20 picks (timing)**. Expected: a median and worst time in the game.
11. Quit the game. Claude reads the plugin log's `World nodes:` lines (where each hook went, where the buffer was found) and the host log.

### N2: plan (agreed 2026-12-07)

The owner asked for this plan on EDGEweb's Overnight Results page (2026-12-06). N2 is item 7 in the order agreed on 2026-11-23, together with #52 and #51 step 2. **Agreed with the owner on 2026-12-07 with every recommendation** ("All as recommended"): the order N2a to N2e; the registry on demand plus `"worldNodes": true` in a manifest; a new `stream` permission for `world.observer`; MCP reads with no ask, hide and outline asking first.

**What is left after S24**, from three requests:

| From | Need |
|---|---|
| #24 (EDGEbuilder's world inspector) | Pick entity nodes such as street lamps (S24's step 5). Filter picks by node type: `world.nodeKinds()` and `exclude`, the owner's idea for EDGEbuilder's picker. Outline and hide entities. List what is streamed in near a point. Look a node up by its reference. Stream the world around EDGEbuilder's free camera instead of V. MCP tools |
| #51 step 2 (scene format 3) | A scene's `remove` edits hidden through the registry, shown again at `world.unload` and when the package stops; a removal whose sector is not loaded yet is hidden when it loads |
| #52 (EDGEbuilder's D1a) | An entity node hidden across a save load comes back only as its proxy when shown again; the working entity should come back too, or `world.node` should say it is not attached |

**What makes it feasible on 2.5:** the two game functions RED Hot Tools uses for the hard parts are in 2.5's address list (checked on 2026-12-06 against `bin\x64\cyberpunk2077_addresses.json`):

| Function | Hash | For |
|---|---|---|
| `PhysicsProxy_GetHitObject` | 2394822845 | A physics hit answers its node instance or its entity. This finds entity nodes: their collision is their entity's, so S24's static ray went through the lamp |
| `StreamingSystem_CollectNodeParallel` | 288107567 | A hook before it replaces the point the world streams around: `world.observer` |

Their argument layouts are RED Hot Tools' for 2.31 and unverified on 2.5 until a static reading or the spike.

**Phases (recommended order).** Each stops for an in-game test.

| Phase | What | Test |
|---|---|---|
| **N2a Entities and the type filter** | The physics hit mapped to its node or entity (`GetHitObject`), with the dynamic collision cast as well, so a pick finds a street lamp's entity. An entity's box from its visual components. `world.nodeKinds()`: the node classes the registry has seen, with counts. `exclude` on `world.pick` beside `kinds`. `world.highlight` and `world.setVisible` on entities: `entRenderHighlightEvent` outlines an entity (it worked in VATS), and hiding switches its visual components off | S24's step 5 again (the lamp picked, outlined and hidden), plus a pick with decals excluded |
| **N2b Scene removals (#51 step 2)** | `world.load` applies a format 3 scene's `remove` edits through `world.setVisible`, starting the registry if needed, shows them again at `world.unload` and when the package stops, and answers `removed` and `pending` counts. A removal in a sector that is not loaded is hidden when the sector loads (the hidden list already does this) | A scene with a door's removal, loaded, unloaded and the package stopped |
| **N2c Lists, lookups, speed, MCP** | `world.nodes({ at, radius, kinds, exclude })` nearest first; `world.lookup(text)` (a node reference, `#name` or `$/...`, or a hash) through the global node ids the registry already records; a grid of the nodes by place so a pick costs under 5 ms instead of about 25 ms on the game thread; MCP tools: `world_pick`, `world_nodes`, `world_node` (reads, no ask) and `world_set_visible`, `world_highlight` (ask first, as other tools that change the game) | Lists near V and around a point, a lookup of a known node, 20 picks for timing, the MCP tools from Claude Code |
| **N2d Streaming around a point** | `world.observer(point or null)`: a hook before `CollectNodeParallel` makes the world stream around a point instead of V; null, or the package stopping, gives it back to V. One package at a time | Stream an area 1 km from V, look at it with EDGEbuilder's camera, give it back; watch V's own area |
| **N2e #52 research** | A static reading of how the game attaches an entity node's entity after a load, then a spike that asks the streaming system to attach it again when its node is shown. If it cannot be done: `world.node(id)` answers `entityAttached: false`, and EDGEbuilder tells the player the working door comes back once its area loads again | The door from D1a, hidden across a load and shown again |

**Why this order:** N2a unblocks EDGEbuilder's picker and fixes the one step S24 left. N2b is small and finishes #51, since the registry already hides nodes. N2c and N2d are new ground for EDGEbuilder's inspector. N2e is research with an uncertain end, and #52 has a workaround meanwhile.

**Questions for the owner:**

1. **The order above**, or another?
2. **When the registry starts.** Today it starts on demand, so a player who never uses it pays nothing, but it only knows the sectors that load after it starts: a removal or a pick in an area already loaded waits until the area loads again. Recommended: keep on demand, and add `"worldNodes": true` in a package's manifest, which starts the registry with the game when such a package is switched on. The other way is to start it with every game, at about 117 ms for 1,000 sectors at a load (S24's measure).
3. **Who may stream the world elsewhere** (N2d). It can leave V's own area unloaded while V stands there. World calls need no permission today. Recommended: a new `stream` permission switch, named in the Mod Manager with what it can do, one package at a time, given back when the package stops, and a line in the launcher while it is on, as for test sessions. The other way is no switch, like the rest of `world`.
4. **The MCP tools** (N2c): reads without asking, hide and outline asking first. Recommended as written.

### N2a: built (REDnode 0.93.0, 2026-12-13)

Built on 2026-12-13 at the owner's word ("start the reading then begin the N2 build"), after the static reading that lets the registry start on game 2.51 (the "Game 2.51: the static reading" table, its world node registry row). **Passed in game on 2026-12-13 with REDnode 0.93.3** ("N2a test: results" below; 0.93.1 to 0.93.3 fixed what the runs found).

| Part | What it does | Where |
|---|---|---|
| What the line hit | `world.pick`'s collision line now names what it hit: `physicsHit.object` is `{ kind, class, node, entity }`, from the game's `PhysicsProxy_GetHitObject` (hash 2394822845, in 2.5's and 2.51's address lists; the same three arguments in both by static reading: an out handle, the hit's physics proxy id, index 0 or 1, tried as RED Hot Tools does). A node instance the registry knows names its node; an entity names its id, and its entity node when the registry has a node whose global id is the entity's (a static entity's id is its node's). That node comes first in `hits`, with `fromHit: true` | `Pick` in worldnodes.cpp; `RaycastTrace`/`RaycastGroupsTrace` in reflect.cpp read the TraceResult's `proxyID` at +0x48 (RED4ext.SDK's layout) |
| Dynamic collision | The line is cast over `["Static", "Dynamic"]` by default (it was `["Static"]`): an entity node's collision, such as a street lamp's, is its entity's, which the static line passed through in S24's step 5 | the same |
| `exclude` | `world.pick({ exclude: [...] })` leaves node classes out, beside `kinds` | the same, world.ts |
| `world.nodeKinds()` | The node classes the registry has recorded, most first, with how many are streamed in (bridge method `nodes.kinds`) | `Kinds` in worldnodes.cpp, world.ts |
| Entities outlined | `world.highlight` takes an entity id, `{ hash }` (sent as `"entity:<hash>"`), and outlines the whole entity with an `entRenderHighlightEvent` queued on it (as VATS did through the api). An entity node with no render proxy REDnode knows (a street lamp) is outlined through its entity | `EntityOutline` in reflect.cpp, `Highlight` in worldnodes.cpp |
| Entities hidden | `world.setVisible({ hash }, false)` hides the entity's visual components with the game's own `entIVisualComponent.TemporaryHide` (Codeware's `GetComponents` lists them), and shows them again; the host shows them again when the package stops, as for nodes. An entity node still hides through the node (D1a showed it hides its entity) | `EntityShow` in reflect.cpp |
| `"worldNodes": true` | In a manifest: the registry starts with the game (at the plugin's hello) while the package is switched on, or when it is switched on, so it knows the sectors from the first load (Q2 of the plan) | `startWorldNodesFor` in main.js; the Mod Editor's field list |
| World nodes test 0.2.0 | Logs what the line hit, **Choose the hit entity**, **Kinds**, a **Leave out these kinds** box; asks for `worldNodes` | `packages/overlay/apps/nodes-test` |

Unverified until the test: the TraceResult's `proxyID` offset on 2.51, which index of `GetHitObject` answers an entity, whether `TemporaryHide` hides a street lamp's light too, and every 2.51 read the registry makes (the sector layout, the instance state bits at +0x8C, the mesh boxes), since the registry has not run on 2.51.

Checks: `REDnode_vtable_tests` (the destructor beside OnReady, both exes), a stand-in check of the package's calls (scratchpad `n2a/check.mjs`, 10) and the mock game for `"worldNodes"` (scratchpad `n2a/run.sh`, 2: on, one `nodes.start`; off, none).

### N2a test

Before: with the game closed, deploy REDnode 0.93.0 (Claude does it with your OK). In the game, in the Mod Manager, switch on **World nodes test** (0.2.0) and its **Allowed** (the `bridge` permission, for names). It starts the registry by itself before your first load.

| # | Do | Should see |
|---|---|---|
| 1 | Load a save outdoors in the city. In the World nodes test, press **State** | The state line names the hooks sectorReady, sectorGone and nodeInitialize, a layout, and some hundreds of sectors. The plugin log says where it found the sector's destructor ("by its vtable" on 2.51) and that hidden nodes are hidden again by a check each frame |
| 2 | Aim the camera at a street lamp a few metres away, press F10, then **Pick** | The log's "it hit:" line names an entity with its id, and a node; hit 1 is the lamp's node (marked "what the line hit"), a `worldEntityNode` or close kin |
| 3 | Press **Outline**. **Look:** is the lamp outlined? | Yes |
| 4 | Press **Outline off**, then **Hide**. **Look:** did the lamp disappear? | Yes |
| 5 | Press **Show all hidden** | The lamp is back |
| 6 | Aim at a parked car or a person, F10, **Pick**, then **Choose the hit entity**, **Outline**, then **Hide**. **Look:** was it outlined, then hidden? Then **Show all hidden** | Outlined, then hidden; back after Show all hidden |
| 7 | Aim at a wall with graffiti or a poster, **Pick**, and note the first hit. Type `worldStaticDecalNode` into **Leave out these kinds**, press Enter, then **Pick** again | The second pick lists no decal |
| 8 | Press **Kinds** | A list of node classes with counts, the most common first |
| 9 | Clear the box, aim at a small static object (a bin, a bench), **Pick**, **Hide**. Fast travel somewhere far, then back. **Look:** is it still hidden? | Yes (on 2.51 the check each frame hides it again) |
| 10 | Switch the World nodes test off in the Mod Manager | Everything it hid shows again |

### N2a test: results (2026-12-13, dev PC, game 2.51)

The world node registry's first run on game 2.51, beside the owner's 2.51 fork frameworks (SDK ccc12ca3).

| Run | Result |
|---|---|
| REDnode 0.93.0 | The registry runs on 2.51: 1,242 sectors and 233,716 nodes recorded, layout found (buffer +0x40, nodes +0x30, index +0x70, 19 bits), no bad sectors; the destructor found by its vtable at +0xe68110 in 1.6 ms, as the static reading said. Step 3 failed: a street lamp's collision is in its sector's `worldCookedCollisionNode` (one node holding the collision of many objects), which the pick put first and which has nothing to outline; the lamp's own mesh (a `worldCookedStaticMeshNode`, 0.37 m3) was hit 2. **Hide** on it hid that collision. The first two picks cost 1.2 s and 0.5 s in the game (the first box reads), the third 40 ms. Fixed in 0.93.1: a hit on a helper (collision) is named `"collision"` and not put first |
| REDnode 0.93.1 | **Steps 1 to 5 passed**: the lamp's mesh came first, was outlined, hidden and shown again. **Step 6 failed**: picks at a car and a person hit nothing or the static collision behind them (the line cast over Static and Dynamic only). **Steps 7 to 10 passed**: decals left out; Kinds listed; a bench (hit by the `Dynamic` line, the game naming its `worldInstancedDestructibleMeshNode` directly) and a static mesh hidden, still hidden after a fast travel and back (the check each frame); switching the app off showed them again. Fixed in 0.93.2: the line also casts over Vehicle, AI and Ragdoll |
| REDnode 0.93.2 | Step 6: the pick reached the car (`entity vehicleCarBaseObject`, hit in `Vehicle`), but its outline was refused: REDnode wrote the colour index 2 as "2.000000", which a Uint8 refuses (`NumberValue` in reflect.cpp). Fixed in 0.93.3: whole numbers written whole |
| REDnode 0.93.3 | **Step 6 passed**: a car and a person picked as entities, outlined and hidden, shown again. **N2a passed** |

### N2b: built (REDnode 0.94.0, 2026-12-13)

Scene removals, #51 step 2, built on 2026-12-13 right after N2a passed. **Passed in game on 2026-12-13 with REDnode 0.94.1** ("N2b test: results" below).

| Part | What it does | Where |
|---|---|---|
| The reader | A format 3 scene's `remove` edits become `removals`: each edit's node as the registry's id, `0x<sector hash>:<entry>` (the hash in lowercase hex without leading zeros, as the plugin writes it; the entry is what the registry calls the instance), with the entity's proxy meshes the edit lists. An edit with no sector hash and entry is noted and left out. Door states are still noted as not applied | `readScene` in scene.ts (`removalsOf`, `nodeIdOf`) |
| `world.load` | Starts the registry if it is not running and hides each removal and its proxies (`nodes.visible`); answers `removed` (hidden now) and `pending` (not streamed in: hidden when its sector loads, through the hidden list). `edits: false` leaves them out, with a note | world.ts |
| `world.unload` | Shows the scene's removals again. A package stopping shows them again too (the host's per-package hidden list, as for `world.setVisible`) | world.ts; `worldNodesGone` in main.js |
| MCP `world_load` | The same for an assistant's scenes, shown again at its unload (they belong to no package) | `loadSceneForAgent`, `unloadSceneForAgent` in main.js |
| World nodes test 0.3.0 | **Add to the scene** writes the chosen node into a format 3 scene as a `remove` edit; **Load the scene**, **Unload the scene**, **Empty the scene** | `packages/overlay/apps/nodes-test` |

The registry knows only the sectors that load after it starts, so a removal in an area already loaded is `pending` until the area loads again, unless a package with `"worldNodes": true` started it with the game. Checks: scratchpad `n2b/check.mjs` (16: the ids, proxies, notes, `removed` and `pending`, unload, `edits: false`, a scene loaded twice).

### N2b test

Before: with the game closed, deploy REDnode 0.94.0 (Claude does it with your OK). In the Mod Manager, switch on **World nodes test** (0.3.0) and its **Allowed** before loading a save.

| # | Do | Should see |
|---|---|---|
| 1 | Load a save outdoors. Aim at a bench or a bin, F10, **Pick** (hit 1 is its mesh), then **Add to the scene**. Aim at a second small object, **Pick**, **Add to the scene** | The log says each was added, 2 removals |
| 2 | Press **Load the scene**. **Look:** are both gone? | The log says "2 removed now, 0 pending" |
| 3 | Press **Unload the scene**. **Look:** are both back? | Yes |
| 4 | Press **Load the scene** again, fast travel somewhere far, then back. **Look:** are both still gone? | Yes |
| 5 | Press **Unload the scene**. Fast travel somewhere far, press **Load the scene** there, then fast travel back. **Look:** are both gone? | The log said "0 removed now, 2 pending"; both are gone on arrival |
| 6 | Switch the World nodes test off in the Mod Manager. **Look:** are both back? | Yes |

### N2b test: results (2026-12-13, dev PC, game 2.51)

| Run | Result |
|---|---|
| REDnode 0.94.0 | Step 2: a dumpster went; a piece of cardboard in the same cooked static mesh node (`…:3390`, 0.14 m3) stayed, though the registry hid its node ("2 removed now") and its outline had drawn on it. RED Hot Tools also hides a node's render proxy: built in 0.94.1 (the proxy's visible bit at +0x23, then `RenderProxy_UpdateVisibility`, hash 2124419179, in 2.5's and 2.51's lists; `RenderProxy_SetVisibility` is built into its callers in 2.51) |
| REDnode 0.94.1 | The cardboard still stayed, with its node reading "visible false, HIDDEN"; with the outline off it stayed too, and a pick with helpers found no stand-in for it. Likely (unverified) it is drawn twice: a pick also crossed a larger `worldCookedStaticMeshNode` from another sector (`0x2432b277ee56f109:861`, 42 m3) holding the hit, probably ground clutter that holds the same cardboard. **With two dumpsters, steps 1 to 6 passed**: both gone at Load ("2 removed now"), back at Unload, still gone after a fast travel and back, "0 removed now, 2 pending" when loaded from far away and gone on arrival, back when the app was switched off. **N2b passed** |

### N2c: built (REDnode 0.95.0, 2026-12-13)

Lists, lookups, speed and MCP tools, built on 2026-12-13 right after N2b passed. **Passed in game on 2026-12-13** ("N2c test: results" below), with the first pick's box work and `#name` lookups left to fix.

| Part | What it does | Where |
|---|---|---|
| `world.nodes({ at, radius, limit, kinds, exclude, all, helpers })` | The nodes whose box comes within `radius` (default 30 m) of a point (default the camera), nearest first, each with `distance`; a node is looked at when its centre is within the radius plus 50 m. Bridge method `nodes.near` | `Near` in worldnodes.cpp, world.ts |
| `world.lookup(text)` | A node by a registry id, a node reference (`#name`, `$/...`, hashed as the SDK's `NodeRef` does, as REDnode's NodeRef arguments are since #63) or a global id hash in decimal or `0x` hex, matched against each recorded node's global id. Unverified: that a node reference's hash is the global id the sector records, for every kind | `Lookup` in worldnodes.cpp |
| Speed | Picks and lists read the registry under the **shared** lock (the streaming threads record sectors under the exclusive one; right after a load a pick waited on them, and they on it, for up to 2 s in N2a's and N2b's runs), and answer `waitMs`, the time spent waiting for it. The class filter makes a class's name once per pick, not once per node. The grid of nodes by place the plan named is not built: `waitMs` and `ms` in this test say whether it is still needed | `Pick`, `Near` |
| MCP tools | `world_pick`, `world_nodes` (with `kinds_only` for the classes), `world_node` (reads, no ask); `world_set_visible`, `world_highlight` (ask first). They start the registry at the first call. What an assistant hides belongs to no package: it stays hidden until shown again or the game restarts | mcp.js; `nodes` in the MCP host (main.js) |
| World nodes test 0.4.0 | **Near (10 m)**, a **Look up** box (empty: the chosen node's global id), each pick's wait in its log line | `packages/overlay/apps/nodes-test` |

Checks: scratchpad `n2c/check.mjs` (4, the package's calls); the five tools build in REDnode's MCP tool list, the two that change the game with the ask flag; N2a's and N2b's checks pass as before.

### N2c test

Before: with the game closed, deploy REDnode 0.95.0 (Claude does it with your OK). In the Mod Manager, switch on **World nodes test** (0.4.0) and its **Allowed** before loading a save. Claude drives steps 6 and 7 through MCP from this chat.

| # | Do | Should see |
|---|---|---|
| 1 | Load a save outdoors. Right away, aim at a bench and press **Pick** | The log line ends "(waited N ms for the registry)"; note N and the ms |
| 2 | Wait half a minute, then **Pick** 3 more times at the same spot | The waits near 0 and the picks well under 30 ms |
| 3 | Press **Near (10 m)** | A list of the nodes around the camera, nearest first, each with its distance |
| 4 | **Choose 1** from the list (any node with a global id, "nodeId" in the log), then press **Look up** with the box empty | The same node found again by its global id |
| 5 | Go to V's apartment door in Megabuilding H10 (or any place a quest names), type `#q001_door_v_flat` into the box and press **Look up** | The door's node (`worldEntityNode`), or 0 nodes, which tells that a node reference's hash is not its global id (unverified) |
| 6 | Claude calls MCP `world_pick`, `world_nodes` and `world_node` from this chat | They answer without asking you |
| 7 | Claude calls `world_highlight` and `world_set_visible` on a node near V | You are asked before each; **Look:** is the node outlined, then hidden? Claude shows it again |

### N2c test: results (2026-12-13, dev PC, game 2.51, REDnode 0.95.0)

**Passed**, all 7 steps, with two findings for the next build.

| Step | Result |
|---|---|
| 1 | The first pick after the load took **2,390 ms with "waited 0 ms"**: the lock was not the cause. The time is the first work-out of 17,322 node boxes (about 0.14 ms each); `world_nodes` from MCP took 686 ms the same way. To fix: work boxes out ahead of the picks |
| 2 | Later picks 24.5 to 25.6 ms, waited 0 ms |
| 3 | Near (10 m): 177 nodes, 4,981 looked at, 22 ms |
| 4 | Look up by the chosen node's id found it again (34 ms) |
| 5 | `#q001_door_v_flat`: **0 nodes** (hash 18429895926244297877). A `#name` reference does not hash to the global id the sector records, at least for this door; a full `$/...` path is untried |
| 6 | MCP `world_pick`, `world_nodes`, `world_node` answered from Claude Code without asking (a pick named an `NPCPuppet` entity in `AI`; `world_node` found a spline node by its global id) |
| 7 | MCP `world_highlight` and `world_set_visible`: Claude Code asked the owner before every call (the owner confirmed). A thin cooked mesh 2 m away was outlined and hidden (done) but not seen (likely inside a wall); then on a person (`entity:10009768`) the owner saw the outline and the person disappear (29 visual parts), and both were undone. The bench aimed at had no node of its own: likely baked into a 14 m cooked mesh holding the room's furniture (unverified) |

### N2c follow-up: built (REDnode 0.95.1, 2026-12-13)

| Part | What it does |
|---|---|
| Boxes ahead | Every 30 frames the registry lists the nodes without a box within 150 m of the camera, live and attached, nearest first, and each frame works out their boxes for up to 1 ms (`WorkOutBoxesAhead` in worldnodes.cpp). The plugin log says how many, how long and the worst one ("boxes worked out ahead", at most every 5 s); `world.nodeRegistry()` answers `boxesAhead`, `boxAheadMs`, `boxWorstUs` |
| Aliases | `world.lookup` and MCP `world_node` resolve a `#name` or `$/...` reference through the game's own `ResolveNodeRef(ref, the world's root)`, as quests do; NodeRef's hash of the text is the fallback; the answer's `by` says which. Found through MCP on 2026-12-13: the game resolves `#q001_door_v_flat` to 6132383399567759307 (EDGEbuilder's example `globalId` for that door), and the registry finds V's door by it (`0x3c9117867951bc5a:238`, a `worldEntityNode`) |

**Retest (steps 1 and 5 of the N2c test):** load a save, wait about 10 s, aim at a bench and **Pick**: the first pick should take tens of ms, not seconds (note the ms); the plugin log has the "boxes worked out ahead" lines. At V's door, **Look up** `#q001_door_v_flat`: 1 node, a `worldEntityNode`, found "by the game".

**Retest on 0.95.1 (2026-12-13):** the lookup passed ("1 node, hash 6132383399567759307, resolved by the game"). The first pick took 1,340 ms: the background had worked out 15,000 boxes within 150 m (596 ms in all, 40 us each, the worst 39 ms), but the pick looked at 19,055 nodes out to 350 m and worked out the rest itself. **REDnode 0.95.2**: a pick works out a missing box only for a node whose centre is within 60 m of its line, and the background reaches 400 m.

**Retest on 0.95.2 (2026-12-13):** the first pick took 1,141 ms, the second 38 ms. The background had worked out 33,240 boxes by then (36 us each, the worst 50 ms), so boxes were no longer the cost: the plugin log has two "class world...NodeInstance: vtable ... fields" lines 0.56 s apart during the pick, S24's diagnostic of each class's fields for the render proxies' offsets, whose memory checks cost about 0.5 s per class on the game thread. **REDnode 0.95.3** leaves it out (the offsets are known; `LogInstanceClass` stays in the source for a new class).

**Retest on 0.95.3 (2026-12-13): passed.** The first pick after a load took 79 ms, the second 66 ms (the owner). With the alias lookup passed on 0.95.1, the N2c follow-up is done.

### N2d: built (REDnode 0.96.0, 2026-12-13)

Streaming around a point, built on 2026-12-13 after N2c's follow-up passed. Not run in the game.

| Part | What it does | Where |
|---|---|---|
| The hook | Before `StreamingSystem_CollectNodeParallel` (hash 288107567, in 2.5's and 2.51's lists), the position it collects around, its third argument, is replaced while an override is on, as RED Hot Tools does. Static reading: 2.5 (+0x51bb44) and 2.51 (+0xfb54c0) both keep the third argument and read x, y, z from it. Attached at the first `stream.set`; only atomics on the streaming threads | `Stream`, `CollectDetour` in worldnodes.cpp |
| `world.observer(point \| null)` | The world loads around the point; `null` gives it back to V | world.ts |
| The `stream` permission | New, named in the Mod Manager: "making the game load the world around another point than V, such as an editor's camera: while it is on, V's own area may unload around V". One package holds it at a time (another is refused with the holder's name); it is given back when that package stops, when the player withdraws the permission or presses **End** on the launcher's **STREAM** line, and when the game starts again | `streamCall`, `streamGone` in main.js; the launcher's `stream` line |
| World nodes test 0.5.0 | Asks for `stream`; **Stream 1 km ahead** (a point 1 km along the camera's view, at its height), **Nodes there** (`world.nodes` around it), **Stream back to V** | `packages/overlay/apps/nodes-test` |

Unverified until the test: whether V's own collision unloads under V while the world streams elsewhere (V might fall), and how far from V the game keeps its own area loaded anyway. Checks: the mock game (scratchpad `n2d/run.sh`, 5: refused without the grant, one holder, a second refused, given back when the holder stopped, logged).

### N2d test

Before: with the game closed, deploy REDnode 0.96.0 (Claude does it with your OK). In the Mod Manager, switch on **World nodes test** (0.5.0), its **Allowed** for REDbridge and its new **Allowed** for streaming the world elsewhere, before loading a save. Stand V on a street (not a roof or a bridge), and keep V still while the world streams elsewhere: V's ground may unload.

| # | Do | Should see |
|---|---|---|
| 1 | Load a save outdoors. Aim the camera along a long street, F10, **Stream 1 km ahead**. **Look:** does the launcher show a **STREAM** line naming World nodes test? | Yes; the log names the point |
| 2 | Close the overlay and look around V for 10 s. **Look:** does V's own area lose detail or pieces? | Either is a finding; say what you see |
| 3 | Open the overlay, press **Nodes there** | Nodes found within 60 m of the far point (more than 0) |
| 4 | Press **Stream back to V**. **Look:** does V's area come back, and the STREAM line go? | Yes |
| 5 | **Stream 1 km ahead** again, then press **End** on the launcher's STREAM line | The line goes; V's area comes back |
| 6 | **Stream 1 km ahead** again, then switch the World nodes test off in the Mod Manager | The line goes; V's area comes back |

**First run (2026-12-13, REDnode 0.96.0): failed at step 1.** The permission worked (the first press was refused until the owner allowed it); with the world streaming 1 km ahead, **V's own ground unloaded and V fell through it**, and V kept falling after a save load, since the World nodes test still held the streaming across it. **REDnode 0.96.1**: streaming elsewhere is given back to V whenever the game leaves the world (a save load, the main menu), and when it is given back otherwise (Stream back, End, the package stopping) V is put back where V stood when it began (the teleport makes V's area load again). V still falls while it lasts. Next, a spike: whether the streaming job can collect around both points, so V's ground stays loaded (static reading of the job first).

**Retest (2026-12-13, REDnode 0.96.1): steps 1 and 3 to 6 passed** (the owner: "V came back each time"; the host log: V put back at the same spot, 3431.6, -222.2, 146.5, after Stream back, End and the app switched off; a save load gave the streaming back by itself). Step 2 passed too: "Nodes there: 57 streamed-in nodes within 60 m of the point (6.8 ms)" at 18:36:43 (first missed in the log by a search cut short); the same 57 were known a second earlier, so it shows the far area loaded, not that the streaming loaded it, which V's fall shows. **N2d passed**, with its limit: V's ground unloads while the world streams elsewhere, and V falls until it is given back. The both-points spike is next.

### N2d: both places (REDnode 0.96.2, 2026-12-13)

The spike's static reading (2.5 first, then 2.51), done without the game:

| Found | Where |
|---|---|
| One streaming step calls the collect function three times, once for each of three node lists the streaming system keeps (+0x10, +0x60, +0xB0), each with its own output and its position and reach, all adding jobs to one job group, which is run at the end | 2.5's caller +0x51b8d4 (calls at +0x51b93f, +0x51b9f5, +0x51ba1e); the run +0x27316c |
| Collect cuts a list into chunks of 16,384 nodes and adds one job per chunk; the job data is the node arrays (+0x00), the first node (+0x08), how many (+0x0C), the position (+0x10 to +0x18), the output (+0x20) and the reach (+0x28) | 2.5 +0x51bb44; 2.51 +0xfb54c0 |
| The job's worker tests 8 nodes at a time and **stores one byte, a bit per node, into a bit array shared by every job** (a plain store, not an OR); the last nodes of a list are set bit by bit (`bts`). So a second collect for another point would overwrite the first one's bits, racing: no union | 2.5 +0x56b604; 2.51 +0xfb5740 (one caller, the job thunk) |
| Each job owns its range of bytes (chunks start at multiples of 16,384 nodes) | |

**Built:** the worker is hooked instead of the position (`WorkerDetour` in worldnodes.cpp, found by its first 43 bytes, unique in 2.51 and absent in 2.5; `REDnode_vtable_tests` checks it in the exe). While streaming is elsewhere, each job runs for V's position as the game asked, its bytes are kept, it runs again for the other point, and the kept bytes are ORed back: every node near either place streams in, race-free. `stream.state` answers `mode: "both"` and `jobs` (how many jobs ran twice). Should the pattern not be found, the position swap of 0.96.0 is the fallback (`mode: "only"`), and only then does the host put V back. Unverified until the test: that the union keeps V's ground loaded, that the extra work per job costs little, and that nothing downstream minds the extra nodes.

**Test (0.96.2):** with the World nodes test as before: 1) stand V on a street, **Stream 1 km ahead**: does V stay standing? 2) walk V a few steps: is the ground there? 3) **Nodes there**: nodes near the far point; 4) **Stream back to V**: V stays where V walked to (no put-back now); 5) the plugin log's "streaming worker hook ... attached (both ...)"; and the frame rate while streaming both places (the Perf line in the overlay log).

**Test (2026-12-13, dev PC, REDnode 0.96.2): passed.** With the world streaming 1 km ahead, V stayed standing and the ground was there as V walked (the owner); the plugin log: "streaming worker hook at +0xfb5740 attached (both V's place and the point stream in)"; **Nodes there** found 54 nodes within 60 m of the far point; Stream back to V left V where V was. No cost seen in the frame rate: 28 to 38 fps before, 30 to 37 while both places streamed, 36 to 38 after (the overlay's Perf lines; the owner ran an intensive ReShade preset on top of the game, so the numbers compare only within this session, not with earlier measures). **N2d is done.**

### N2e: built (REDnode 0.97.0, 2026-12-13)

#52, from what N2c and N2d found, built without a static reading of the attach first (the cheaper guess, to test before reading further):

| Part | What it does |
|---|---|
| The guess (unverified) | After a load, a hidden entity node was hidden again at once when it attached, likely before its entity spawned, which stopped the spawn; before a load the entity already existed when it was hidden, so showing it brought it back (EDGEbuilder's D1a) |
| Waiting for the entity | The re-hide each frame (2.51) hides an entity node again only once its entity is in the world, up to 15 s (then anyway, logged). Its entity is found by the node's global id (a static entity's id; EDGEbuilder records a door's `globalId` as its entity's id) with `FindEntityByID`. Log lines: "streamed in hidden; waiting for its entity", "its entity is in the world; hidden again" |
| `entityInWorld` | `world.node`, picks and lists answer it for entity nodes (with `entity`, the id, when it is in), and `nodes.visible` answers it when showing one: the fallback #52 asked for |

The door is seen for the moments until its entity is in (at most 15 s) after it streams in.

### N2e test

Before: with the game closed, deploy REDnode 0.97.0 (Claude does it with your OK). The World nodes test switched on with its switches, before a save loads.

| # | Do | Should see |
|---|---|---|
| 1 | Go to V's apartment door in Megabuilding H10. Type `#q001_door_v_flat` into the Look up box, press **Look up** | The door's `worldEntityNode`, with "entity" in its line |
| 2 | Press **Hide** | The door goes |
| 3 | Make a manual save there, then load it | After the load the door shows for a moment, then goes; the plugin log has "streamed in hidden; waiting for its entity" and "its entity is in the world; hidden again" |
| 4 | Press **Show all hidden**. **Look:** is it the working door (it opens for V)? | Yes |
| 5 | Press **Again by id** with the door chosen | Its line has "entity" (in the world) |

### N2e test: results (2026-12-14, dev PC, game 2.51)

**Passed, all five steps** (REDnode 0.97.0, World nodes test 0.5.1). The door came back as the working door and opened for V, so the guess holds: the game spawns an entity node's entity after the node attaches, and hiding the node before the entity came in stopped the spawn. No static reading was needed. #52 is closed; with N2a to N2e passed, so is #24.

| Step | Seen |
|---|---|
| 1 | `#q001_door_v_flat` resolved by the game to one node in 87 ms: `worldEntityNode 0x3c9117867951bc5a:238`, `single_door.ent`, sector `exterior_-22_19_1_0`, with `entity 6132383399567759307` |
| 2 | Hidden in 26 ms; the door went |
| 3 | After the load, the plugin log: "0x3c9117867951bc5a:238 streamed in hidden; waiting for its entity before hiding it again" at 05:25:28.510, then "its entity is in the world; hidden again" at 05:25:28.575: the entity came in 65 ms after the node, so the door shows for a few frames at most |
| 4 | **Look:** yes, the working door: Show all hidden brought it back (29 ms) and it opened for V |
| 5 | Again by id: the same line, `attached true, visible true`, `entity 6132383399567759307` (55 ms) |

## Workspots: the T pose, the blend and a hold (#46c, #68)

Item 8 in the order agreed on 2026-11-23, started on 2026-12-14 at the owner's word. Two needs from EDGEdirector: no brief T pose when a person starts a workspot or changes clip (#46c, seen in SC1 and the move tests), and a way to hold a spawned person mid-clip and let them go on in place (#68: Pause and Resume, and the last pose at a scene's end).

### What the files and the type dump say (2026-12-14)

| Asked | Found (static, unverified in game) |
|---|---|
| A hold for one person's animation | None in the workspot system. Its calls (2.5 dump) start, stop, jump, reset to the start (`ResetPlaybackToStart`, `HardResetPlaybackToStart`), signal (`SendPlaySignal`, `SendForwardSignal`) and fast-exit; none pauses. The animation controller (`entAnimationControllerComponent`) has inputs, events, `PreloadAnimations` and `GetAnimationDuration`, no pause |
| Time dilation on one person | `SetIndividualTimeDilation(reason, dilation, duration?, easeInCurve?, easeOutCurve?, ignoreGlobalDilation?, useRealTime?)` on any `gameTimeDilatable`. The game's own scripts use it with values from 0.05 to 1.6 and durations of 0.5 to 2.5 s (hits, knockdowns), and once with -1 (a follower's catch-up). None uses 0. EDGEdirector called it with 0 and -1 |
| Holding the last pose | The workspot tree has **`frezeAtTheLastFrame_UseWithCaution`** ("freeze at the last frame"), off in every file read so far. With a clip that does not loop, it may hold its last frame: #68's end of a scene |
| A jump to a moment in a clip | No call takes a time: the jumps take the entry, `instant` and nothing else. A `workPauseClip` entry holds the sequence's idle for `timeMin` to `timeMax` seconds; it is no seek |
| The T pose at a start | The template REDnode writes from (`generic__stand_ground_arms_crossed__stand_around__02.workspot`) enters through **entry animations** (`workEntryAnim`, walk or stand to the idle) and blends in with `inertializationDurationEnter` 0.5. A written workspot keeps neither entry animation, only its clips and the fast exit, so a person enters straight into a clip; the lead is that the T pose is the frames before the clip's set is ready on that person, which an entry animation or a longer enter blend may hide (unverified) |
| The blend at a jump | The tree's `autoTransitionBlendTime` is 1 s in the template, each clip's `blendOutTime` 0.5 s (REDnode writes 0.5). Which of them an instant jump uses is what the spike measures |

### The spike: Workspot spike 0.1.0 (2026-12-14)

`packages/overlay/apps/workspot-spike` (not in the player zip; runs on REDnode 0.97.0, no REDnode change). It writes seven variants with `world.writeWorkspot` (`swap: false`), changes them through REDbridge, packs them once and swaps them in:

| Variant | Changed |
|---|---|
| base | Nothing: as REDnode writes it (enter blend 0.5 s) |
| enter0, enter15 | `inertializationDurationEnter` 0 and 1.5 s |
| entryanim | The template's standing entry animation (`stand__2h_on_sides__01__to__stand__arms_crossed_front__01__turn0__01`) put back before the clips |
| blend0 | Every clip's `blendOutTime` and the tree's `autoTransitionBlendTime` 0: does a jump cut? |
| once, freeze | One clip, arms crossed, not looping; freeze with `frezeAtTheLastFrame_UseWithCaution` on |

It measures from the person's own bones (`world.bones`, the hands, head and spine read as fast as the bridge answers, about every 15 to 30 ms): the hands more than 1.1 m apart are a T pose (standing they are about 0.5 m apart); how far the bones move between reads is the speed. So each step logs when a T pose showed, for how long, and when a jump's blend settled, with no stopwatch.

- **T pose round:** for each of base, enter0, enter15, entryanim and blend0, a new person 3 m in front of V: start (first entry), jump to crossed, worried (the quest set) and stand, stop with the fast exit, start again (second entry).
- **Hold round:** one person standing; the speed measured first; then five holds: EDGEdirector's call (0, duration -1), 0.001 with -1, 0.001 with 9999 s, the same ignoring the global dilation, and 0.05 (slow motion, the control). For each: when the person is still (under 2% of the speed before), what `GetTimeDilationValue` reads at 0, 100 and 500 ms, and whether they move again after `UnsetIndividualTimeDilation` (if not, a jump puts them back before the next).
- **Freeze round:** once, then freeze: how much the person moves after the clip's end (its length from `GetAnimationDuration`), and whether they are still in the workspot.

Stand-in check: scratchpad `ws46/stand/check.mjs` (22: the seven variants and their changes, one pack and one swap, the meter's T pose, settle and stillness, the holds' values, slow motion told apart from a hold, the freeze compared with its control).

### Workspot spike: test

Before: copy the app into the game's apps folder (Claude does it with your OK). In the Mod Manager switch on **Workspot spike (#46c, #68)** with its **bridge** and **archives** switches. Load a save and stand in an open, flat space with room in front of V.

| # | Do | Should see |
|---|---|---|
| 1 | Press **Write the variants** | "7 variants swapped in via redswap" (about 10 to 30 s) |
| 2 | Press **T pose round** and watch the person 3 m in front of V: five people, one after another, about 20 s each. **Look:** did you see a T pose at any start or clip change? | The log has one block per variant, each line saying "no T pose" or "T POSE from … to … ms" |
| 3 | Press **Hold round** and watch the person: five holds, about 45 s. **Look:** did the person freeze and then move again each time? | Each line says when the person was still, the dilation read back, and when they moved again |
| 4 | Press **Freeze round**: two people, one after another. **Look:** did the second keep the arms crossed at the end, while the first did not? | Two lines comparing the speed after the clip's end |
| 5 | Press **Remove the people** | Any person left is removed |

Claude reads the log after (`rednode-mods.log`, lines starting `[workspot-spike]`), compares what the bones measured with what you saw, and proposes the call for EDGEdirector from it.

### Workspot spike: results (2026-12-15)

Run by the owner on the dev PC (REDnode 0.98.1 through EDGEdeck, Workspot spike 0.1.0, game 2.51), all 5 steps. The owner left the Looks to Claude, who checked the two that a picture can settle with MCP `game_image` while placing the same person with `world_spawn` and `world_animate`. The bones were read about every 170 ms; a full read takes 170 to 340 ms on the game thread, which is why the frame rate dipped while the spike measured.

**The T pose (#46c):**

| Variant | First play of a new person | Jumps (crossed, worried, stand) | Second play, same person |
|---|---|---|---|
| base (enter blend 0.5 s, the template's) | T pose 1.18 to 1.35 s | none; settled in 2.1 to 2.9 s | none |
| enter0 (enter blend 0) | T pose 0.71 to 1.39 s | none | none |
| **enter15 (enter blend 1.5 s)** | **none**; settled by 3.8 s | none | none |
| entryanim (the template's entry clip kept) | T pose 1.25 to 1.43 s | none | none |
| blend0 (blend 0 at a jump) | T pose 1.07 to 1.22 s | none; worried and stand settled in 0.6 s | none |

- The T pose comes only at a new person's first play, never at a jump or a second play. Screenshots agree: a person with the `freeze` variant (enter blend 0.5) stood in the rig's bind pose about a second after Play; a person with `enter15`, shot at the same moment, stood normally and stayed so.
- The lead from the static reading was wrong: the template's entry clip (`workEntryAnim`) does not remove it.
- `inertializationDurationEnter` 1.5 s hides it (blending in from the spawn pose over it), at the cost of a slower start. Blend time 0 makes jumps land three to four times faster.

**A hold mid-clip (#68):** `SetIndividualTimeDilation` on a person in a workspot reads back as set (0, 0.001, 0.05 at 100 and 500 ms; EDGEdirector had seen 1), but **holds nothing**: the body kept moving through all five holds, with or without a long duration or ignoring the global dilation (the speeds only follow the idle's own small motion). Time dilation is not the way to pause a workspot clip.

**Freeze at the last frame:** `frezeAtTheLastFrame_UseWithCaution` on the tree **does not hold** the last pose: a person with the `freeze` variant (one clip, crossed arms, `loop: false`) stood with arms crossed while it played and with arms down about 25 s later (screenshots). The meter could not time it: `GetAnimationDuration` answered -1 for a spawned person's clip (on V it works, RN44). `world.writeWorkspot`'s `freeze` option (0.98.1, experimental) is documented as not holding.

**What it proposes for EDGEdirector** (not built): an enter blend on `world.writeWorkspot` (`inertializationDurationEnter`, perhaps 1.5 s by default) for the T pose; a jump blend (`autoTransitionBlendTime` and each clip's `blendOutTime`) for faster or softer jumps; and for #68 another route than time dilation, first the tree's own pause entry (`workPauseClip`, with timeMin and timeMax, found in the static reading).

### Pause, resume and a moment in a clip (#68; 0.100.0)

EDGEdirector's answer on 2026-12-15: yes to `enterBlend`; `jumpBlend` with a blend per clip; a question, **when does a new clip's own time start running, at the jump or at the blend's end?**; and for Pause, best of all a jump that lands at a moment inside an entry. Its order of need: jump blend, enter blend, pause. Built in REDnode 0.100.0 on 2026-12-15 and 16, its test not run.

**What the static reading of 2.51 found.** The type dump shows no pause and no time on a jump, but the game has both, below its script calls:

| Found | Where (2.51) |
|---|---|
| A script jump (`SendJumpCommandEnt`) makes a command of 0x30 bytes with a **time in the clip** at +0x24, which the script call always leaves at 0. The system's update starts the clip at now minus that time. The game uses it to bring a second actor in step with the first | made at `+0x1e7b970`, read at `+0x1d3f4c0` and `+0x1d3e663` |
| The same queue takes a **pause** signal (0x400) and a **resume** signal (0x800), which no script call sends. On a pause the system sets `isPaused` on the person's animation feature (`animAnimFeatureUpdateWorkspot`), takes the time now off the clip's start and keeps the time left; on a resume it adds the time now again and schedules the clip's end | queue `+0x1d2ee70`, pause and resume `+0x1d2f450`, the hold itself `+0x1d38970` |
| A clip's start is set in the update that takes the jump. So **a clip's own time runs from the jump, under the blend**, not from the blend's end (EDGEdirector's question; read, the round measures it) | `+0x1d3b5e0` |
| The blend a clip starts with comes from that clip's own entry, so a blend per clip is written as that clip's `blendOutTime` (a lead from the reading; the round measures it) | `+0x1d3c85a` |

**How REDnode reaches it:** `workspot.cpp` takes the native code of `SendJumpCommandEnt` from the game's type system and checks its 163 bytes one by one (`workspot.hpp`); the way to the workspot system, the command's maker, its free and the queue come from that code. Code that differs, such as a later patch's, turns the call off with a clear error. `REDnode_workspot_tests` finds the piece once in the 2.51 exe. The two signals' numbers are from the reading alone, so check them again on each game update.

**The calls:**

| Call | What it does |
|---|---|
| `world.writeWorkspot(name, { enterBlend })` | The blend into the workspot when it starts. 1.5 hides a new person's T pose. Default 0.5, as before |
| `world.writeWorkspot(name, { jumpBlend, clips: [{ …, blend }] })` | The blend into a clip, for all and per clip. Default 0.5, as before |
| `world.pauseWorkspot(id)`, `world.pauseWorkspot(id, false)` | Hold a person where they are in their clip, and let them go on from there |
| `world.jumpWorkspot(id, to, { at, pause })` | Start `at` seconds into the clip: Resume after a jump away, a seek, a trimmed start. With `pause`, hold that pose |

Two signals for one person before the system's next update are joined, and a jump on a held person would start at a wrong moment, so the package lets a held person go first and jumps 100 ms later. A stop, a move and the package's end let them go too. `"player"` works the same way, by the same code (unverified in game).

#### Pause and seek: test

REDnode 0.100.0 or later with Workspot spike 0.2.0, in the game. About 5 minutes; Claude reads the log and takes the pictures. Before: the Workspot spike is switched on in the Mod Manager with its **bridge** and **archives** switches.

| # | Do | Should see |
|---|---|---|
| 1 | Load a save and stand in an open, flat space. Open the **Workspot spike** window | Its part 5, **Pause, go on, a moment in a clip** |
| 2 | Press **Pause and seek round** and leave the game as it is until the log says done (about a minute and a half) | One person 3 m in front of V, who freezes and goes on, then leaves. Ten or so lines, each YES or NO, then "… of … as wanted" |
| 3 | Tell Claude it is done | Claude reads the numbers: the hold, the two moments, the clip's own time from the jump, and the blends of 1.5 and 0 s |

#### Pause and seek: first run (2026-12-18, dev PC, REDnode 0.101.1): a crash, fixed in 0.101.2

In RN46's sitting, the round's first `workspot.signal` crashed the game: an access violation reading 0x18C18. The dump showed why: `NativeOf` read `CScriptNativeFunctionMap::s_nativeFunctions` (hash 0x5A7D28A9) as a pointer to the table, but on 2.51 the table is an **array in place** at that address. It read 0 and indexed from there (0x3183 entries of 8 bytes is 0x18C18). `SendJumpCommandEnt`'s handler (`+0x1e7b970`) is entry 0x3183 of the array itself. REDnode 0.101.2 reads the array in place first and falls back to a pointer only when it points into committed memory; every result must lie in the game's image. The round runs again on 0.101.3 (RN46's step 7).

#### Pause and seek: results (2026-12-21, dev PC, REDnode 0.102.0)

**Passed: 7 of 7 as wanted, in 49 s, no crash** (RN46's step 7; the round that crashed 0.101.1, fixed in 0.101.2). A person held mid-clip was still from 569 ms and kept the same pose 3 s later (0.1 cm); let go, they moved again from 602 ms, 0.0 cm from the held pose. A jump to 1.5 s with `pause` gave the same pose twice (0.0 cm); 1.5 s and 4 s gave different poses, though only 1.6 cm apart (the clip moves little between them). **A clip's own time runs from the jump, under the blend** (EDGEdirector's question): played from 0 and held 1,651 ms after the jump, the pose was 2.0 cm from the 1.5 s pose and 3.5 cm from the 4 s one. No T pose at any jump, with a blend of 1.5 s or 0. A stop while held left the workspot cleanly. The owner moved the camera during it, which the round does not measure.

## Hand IK on another body (grapples): spike

Asked for by the owner on 2026-12-17, for the martial arts mod's grapples and REDcode's pair mode (PM3, Hold Together). The owner's idea, in their words: a hand that sticks to the other person's shoulder "like a magnet" while both clips play, with a strength, and a smooth detach "beyond a certain degree". The owner's decision, 2026-12-18: build the spike, this will be an important feature, IK with possibly REDnode's own enhancements on top, and special attachment points may be made, for example on cloned or new NPC bodies for close combat move sets. Nothing is built in REDnode itself yet.

### What the game has (read 2026-12-18; seen in the game by REDcode's RC45 the same day, below)

| Found | Where | How sure |
|---|---|---|
| Runtime hand IK a script drives: `IKTargetAddEvent` (`entIKTargetAddEvent`) queued on a person, naming an IK chain in `bodyPart`. `IKTargetRemoveEvent` with the event's `outIKTargetRef` ends it | The game's climbing, `CreateIKConstraint` and `RemoveHandIK` in its scripts (locomotionTransitions), on V's `ikLeftArm` and `ikRightArm` | Read from the game's scripts and type dump |
| The target follows another entity: `SetEntityTarget(entity, slotName, offset)`, or a position provider: `IPositionProvider.CreateSlotPositionProvider(entity, slotName, offset)`, `CreateEntityPositionProvider(entity, offset)`; or a fixed point, `SetStaticTarget`. Orientation the same way (`SetEntityOrientationTarget`, `IOrientationProvider`) | The type dump; climbing uses an entity provider so V's hands follow a moving object | Read |
| The strength and the fades: `request` is `weightPosition` and `weightOrientation` (0 to 1), `transitionIn`, `transitionOut` (seconds), `priority` | `animIKTargetRequest` | Read |
| The chains: the NPC graph (`base\gameplay\anim_graphs\humanoid.animgraph`) and V's (`player_base.animgraph`) both name `ikLeftArm`, `ikRightArm`, `ikLeftLeg`, `ikRightLeg`, with `animAnimNode_ReadIkRequest` and `animAnimNode_Ik2Constraint` nodes that take the requests | The graphs' names, read with REDbridge | Read; whether a person playing a workspot passes through those nodes is the spike's first question |
| Grab points that exist: every person's hit representation slots, on bones: `Head`, `Chest`, `RightShoulder`, `LeftTorso`, `Belly`, `LeftArm`, `RightArm`, `LeftForeArm`, `RightForeArm`, the legs (VATS spike) | `GetHitRepresantationSlotComponent()` | Seen in the game (VATS) on human NPCs; not checked on V, man_big or woman_base |
| Grab points of our own: an `entSlotComponent` whose slots name a bone (`entSlot`: `slotName`, `boneName`, a relative place), bound to the animated component, can be given to a person at spawn (`world.spawn({ components })`) | The type dump; REDnode's own spawn takes components | A guess until the spike's step 1 |
| Other IK the game has: `AnimFeature_WorkspotIK` (both hands' places for a workspot on a device), `AnimFeature_SimpleIkSystem`, `animAnimFeature_IK`, `AnimFeature_Grapple` (V's own grapple state), finisher chains (`FinisherWeaponLeftIK`) | The type dump and the graphs | Read; not needed for the first spike |

What the engine does not have: anything that stops two meshes passing through each other. IK bends a chain (an arm or a leg) so its end meets a point; the rest of the bodies still play their clips. REDnode's part on top (the owner's "magnet" strength and detach) is the strength in `request`, the fades, and a distance REDnode watches to let go past it.

### The spike: IK spike 0.1.0 (2026-12-18)

`packages/overlay/apps/ik-spike` (not in the player zip; runs on REDnode 0.100.0 or later, no REDnode change). Two people face each other 0.75 m apart, both in a written workspot (stand, and a quest clip that moves). The second one is spawned with a slot component of the spike's own: `Grab_<bone>` slots on `RightShoulder`, `LeftShoulder`, `Head`, `Neck`, `Spine3`, `RightArm`, `LeftArm`. The first one's hand is held on a slot of the second, and the bones (`world.bones`) say how far the hand is from the slot, before, while held, while the second moves, and after letting go. Choices: the arm, the slot (the hit representation's or the spike's own), the target (the slot followed by the game, a slot position provider, or a fixed point the app moves at each read), the strength (1, 0.7, 0.4), the fade, and a distance from the shoulder past which the spike lets go.

| Round | Answers |
|---|---|
| 1. Spawn and stand | Do the spike's own slots exist, follow their bones, and with which binding name? Which components does a person have? |
| 2. Hold round | Does a person in a workspot take hand IK at all? How close does the hand stay, standing and while the other plays a moving clip? Does letting go fade back to the clip? |
| 3. Pull away | The second person moved away 10 cm at a time: does the arm stretch and then let go at the set distance? |
| 4. V holds the head | V's own arm, in first person, held to the second person's head |

### REDcode's RC45: hand IK seen in the game (2026-12-18)

REDcode's own test of the same IK, in redscript (REDcode `tools/probes/paired-animations/EdgePairTest.reds`), run by the owner on game 2.51. As REDcode reported it:

| Seen in the game | |
|---|---|
| `ikRightArm` on V with no animation playing | The arm moves |
| V's hand on a swaying person's left shoulder, both in a synced pair of workspots | Goes there and holds; it sat nearer the neck than the shoulder |
| The NPC's right hand on V's left shoulder at the same time | Both hold |
| A handshake, V's hand sent to their `RightHand` slot | Holds, but the palm did not stay parallel and clipped their arm (orientation was left free) |

So hand IK runs during a workspot, in a synced pair, for V in first person and for an NPC, both at once: the spike's first question is answered. How it was driven: `IKTargetAddEvent`, `bodyPart` `ikRightArm`, `SetPositionProvider(CreateSlotPositionProvider(other, slot, offset))`, `weightPosition` 1, `weightOrientation` 0, transitions 0.4 s, let go with `QueueRemoveIkTargetRemoveEvent`. Neither clip had a weight track on purpose, so `ik_rightArm_weight` does not seem to be needed (not checked in the files).

What it means for this spike: set the orientation too where the hand's turn matters (a later round); a slot may read the pose from before the IK (REDcode's inference: V's `RightHand` slot read 18.1 cm from the target before the hold and 17.7 cm during it while the hand visibly moved), so trust the picture over a number that does not change; the palm is the IK's end point, about 9 cm from the wrist bone the spike measures. The owner's view the same day, as REDcode relayed it: the mod's animations will be made so hands meet where they should, so live IK is an extra, off by default in what REDcode writes.

### IK spike: test

Before: REDnode 0.101.1 deployed (the spike comes in the same build), a save loaded, V in an open, flat space. In the Mod Manager switch on **IK spike** with its **bridge** and **archives** switches. Claude runs the rounds over MCP in a test session where it can, reads the log (`[ik-spike]` lines in `rednode-mods.log`) and takes the pictures.

| # | Do | Should see |
|---|---|---|
| 1 | Press **Spawn and stand** | Two people 2.5 m in front of V, facing each other. The log lists the second person's slots (yes or NO for each) and whether a `Grab_` slot moved with its bone |
| 2 | Press **Hold round** | The first person's right hand goes to the second person's right shoulder and stays there while the second moves, then goes back. The log gives the hand's distance from the shoulder at each part |
| 3 | Set the slot to a `Grab_` one and press **Hold round** again | The same, on the spike's own point |
| 4 | Press **Pull away** | The second person steps back 10 cm at a time; the hand lets go at the set distance |
| 5 | Press **V holds the head** and watch for 5 s | Look: does V's right hand reach the second person's head in first person? |
| 6 | Press **Remove the people** | Both gone |

### IK spike: results (2026-12-21, dev PC, REDnode 0.102.1, IK spike 0.1.6)

**The hold works; the spike's own grab points do not yet** (RN47, six runs with the owner, the spike changed between them). Every step ran on 0.1.6:

| Step | Result |
|---|---|
| 1. Two people | Pass, 0.4 m apart facing each other |
| 2. Hold round | Pass: the right hand from 69 cm to 10 cm of the other's `LeftArm` slot (the joint), its target offset 12 cm toward the holder so the palm rests on the near surface; within 5.5 to 9 cm while the other moved. The owner: as expected |
| 3. Own grab points | **Not working**: the `entSlotComponent` given at spawn is on the person with its seven `Grab_` slots and its `entHardTransformBinding` to `root` (read over MCP), but `GetSlotTransform` answers false for every one, while the game's own `Item_Attachment_Slot`, bound the same way, resolves. Likely an index the game builds only for components loaded from a file (unverified). A research item |
| 4. Pull away | Pass: held from 10 cm out through 40 cm of pulling while the arm straightened, then let go at 0.86 m (the 0.8 m rule) |
| 5. V holds the head | Pass (the owner's look), twice |

What the runs found on the way:
- **REDcode's `AnimProbeD.archive`** in `archive\pc\mod` (outside EDGEdeck) replaced the game's plain standing set with an Uthana wave facing the other way, which turned both people round. The owner had it moved out to `Projects\Removed from the game (2026-12-21)`.
- **The target slot.** Facing each other, a right hand goes straight to the other's **left** shoulder; to their right one it crosses their chest, and IK goes through bodies (the owner's note). The hit representation has no left shoulder slot; `LeftArm` (the upper arm's bone at the shoulder joint) serves.
- **The joint is inside the body.** A slot's place is the bone's joint, so a hand held there sits inside the arm. `SetEntityTarget`'s offset is in the slot's own frame: an offset toward the holder, worked out once at the grab, puts the palm on the surface and moves with the bone.
- **Spacing.** At 0.75 m the target was past the 0.8 m letting go at once; at 0.5 m the arm was already straight; 0.4 m leaves it bent.
- **REDnode 0.102.1** came from step 1's first run: a handle field (`parentTransform`) now takes a non-script object (`entHardTransformBinding`) as a value with `$type`.

## V held while acting (#70; 0.98.0)

Asked for by REDcode for the EDGEanim pack and the phone scene (EDGEmobile's Chooms), built in REDnode 0.98.0 on 2026-12-14 at the owner's word.

**What the owner's tries showed (2026-12-14, REDnode 0.97.0, game 2.51):** at scene tier 3 or 4 V's view no longer follows the clip's camera joints (the mouse drives it), so the pack plays V's clips at tier 1. There nothing stops V drawing a weapon or aiming, and aiming takes the phone out of V's hand. `GameplayRestriction.NoCombat`, applied by hand, blocked drawing, swapping and firing but not aiming; adding `NoZooming` did not block it either. The stop had a hitch at the exit clip's end.

**Why no restriction blocks aiming** (the game's scripts, 2.31's decompiled ones; unverified on 2.51): the player state machine's `AimingStateDecisions` turns aiming on from the aim input, the scene tier (off above 3) and the high-level state; its enter condition also refuses while the permanent float parameter `BlockAimingTillTimeStamp` is ahead of the sim time (the game's own short block while a weapon is equipped, `BlockAimingForTime`). No status effect tag is read there. `NoZooming` is read only by the zoom levels, and `NoCombat` by the weapon, item wheel and gadget states.

**What was built:**

| Part | What it does |
|---|---|
| `world.useWorkspot("player", { restrictions: [...] })` | The host applies each record to V with the status effect system's `ApplyStatusEffect(V, record, …, applyCount 1, …, isSavable false)`, after checking that it is a status effect record, and removes one stack each (`RemoveStatusEffect(V, record, 1)`) however V is given back: the stop, the workspot's own end, the package's stop. A quest's own stack of the same record stays. A refused record ends the play before it starts and lifts what was applied |
| `blockAim: true` | The host queues a `gamestateMachineeventPostponedParameterFloat` (`BlockAimingTillTimeStamp`, aspect Permanent, 1e9) on V, as the scene tier is set, and sets it back to 0 (no block) the same ways |
| A load or the main menu | The hold went with the world (not saved), so nothing is lifted on the next world's V, whose own restrictions must stay (`actorsLeftWorld` in main.js) |
| `world.stopWorkspot("player", { atEnd: true })` | Waits for the end of the clip V plays now, then the game's own stop (`StopInDevice`). The clip is the last one jumped to by name (or the workspot's first); its length is read with `GetAnimationDuration` on V's animation controller. A looping clip of a written workspot ends at the end of the loop V is in; a clip jumped to by its animation name is taken to play once. Throws when it cannot know the clip, rather than stop early; a stop that comes while it waits wins (`atEnd` answers false) |
| `world.writeWorkspot(name, { freeze: true })` | Sets the workspot's `frezeAtTheLastFrame_UseWithCaution`, so a clip written with `loop: false` holds its last frame and the stop cannot catch it starting again. Written entries carry `loop` |
| V acting test 0.2.0 | Hold switches (NoCombat, aiming), `me once` (played once, frozen), Stop at the clip's end, NoCombat read in State |

Unverified: that `isSavable: false` keeps a save made during the hold clean (the record says `savable: true`), that the aim block holds on 2.51, that a restriction leaves the clip's camera alone (the owner's tries say it did for NoCombat), and the freeze flag (the Workspot spike's freeze round measures it too).

Checks: scratchpad `r70/check.mjs` (17, the package against a stand-in transport) and `r70/host-check.mjs` (12, main.js's actor section against a fake bridge). No mock game is left on this PC.

### V held while acting: test

REDnode 0.98.0, V acting test 0.2.0, game 2.51. Before: Claude deploys both with the game closed (your OK). In the Mod Manager switch on **V acting test (#47)** with its **bridge** and **archives** switches. Load a save, stand on open ground with nothing drawn and a gun in a weapon slot.

| # | Do | Should see |
|---|---|---|
| 1 | Press **Write V's workspot** | The log names four entries (idle, wave, me, me_once) and "swapped in via redswap" |
| 2 | Leave the scene tier at **Leave it** and both #70 switches on. Press **Play on V** | The log says "held: GameplayRestriction.NoCombat, no aiming"; V's view follows the idle |
| 3 | Hide the overlay (F10). Try to draw the gun, fire, aim (right mouse button or left trigger) and quickhack | None of them happens; the view stays with the clip |
| 4 | F10, press **State** | "NoCombat on V: true" |
| 5 | Press **Stop**, hide the overlay, draw the gun and aim | Both work; **State** says "NoCombat on V: false" |
| 6 | **Play on V**, **Jump: me once**, then at once **Stop at the clip's end**. **Look:** did V finish the gesture and go from its last pose with no hitch? | The log says "V let go after" about the gesture's length |
| 7 | **Play on V**, **Jump: wave**, wait a few seconds, **Stop at the clip's end** | V stops at the end of the wave V is in, not mid-wave |
| 8 | **Play on V**, then make a manual save (Esc, Save Game). **Stop**, then load that save | V can draw and aim after the load; **State** says "NoCombat on V: false". If the game refuses to save during the hold, say so |
| 9 | **Play on V**, then switch the app off in the launcher | V is given back: V walks, draws and aims |

Then the EDGEanim pack's C-R6 and X6 (REDcode `docs/testing.md`) on 0.98.0, by REDcode's session.

### V held while acting: results (2026-12-15)

**Passed in game, all 9 steps** (dev PC, REDnode 0.98.1 installed through EDGEdeck, V acting test 0.2.0, game 2.51, the owner). The host held `GameplayRestriction.NoCombat` and the aim block at each Play on V and gave both back at each stop and when the app was switched off (host log 13:56 to 13:59: "V held for v-acting-test ... (no aiming)", "V given back"). During the hold V could not draw, fire, aim or quickhack at tier 1, with the view on the clip; State read "NoCombat on V: true". Stop at the clip's end let V go after 5,042 ms (me once) and 2,323 ms (the wave V was in), with no hitch at the owner's Look. A save made during the hold loaded with V free to draw and aim. So `restrictions`, `blockAim`, `stopWorkspot({ atEnd })` and `writeWorkspot({ freeze })` work on 2.51; the save staying clean also confirms `isSavable: false`. Next: the EDGEanim pack's C-R6 and X6 by REDcode on 0.98.1.

## World pins (#43): plan

Drafted on 2026-11-10 from EDGEfab's request #43 and **agreed with the owner the same day**, every recommendation below. Then, in the order agreed the same day: #42, #39, #22, #24.

**What is asked:** a pin a modder, a mod or an assistant drops in the world: a glowing marker with a label above it (a title, an optional line of text, the distance), found again from far away. The label goes to the screen's edge with an arrow when the pin is out of view. A player can drop one where V stands, save sets of pins to a file, and click a pin to teleport V to it. EDGEfab tried the game's own two ways on 2026-11-09: `DebugVisualizerSystem.DrawText3D` draws nothing in the release game, and `MappinSystem.RegisterMappin` shows only on the minimap, with no caption.

**How REDnode would draw them: on its overlay, placed by the plugin each frame.** The overlay already draws on the game's own frame. Two ways to use it:

| Way | How | Trade-off |
|---|---|---|
| A page draws every pin | A transparent page that fills the screen gets the camera from the plugin and places the labels itself | Simple, but the page shows a frame or more late, so labels swim when the camera turns, and a full-screen page redraws on every turn |
| **The plugin places each pin (recommended)** | The host draws each label once into a small picture, and again only when its text or distance changes. Each frame, the plugin reads the camera, works out where every pin lands on screen, and draws its marker (a glowing post, from the plugin's own shader) and its label there, or at the screen's edge with an arrow | Labels stay fixed to the world whatever the camera does. The cost is a few quads a frame |

A real light or glowing mesh spawned in the world (`world.spawn`) is a later option for a marker that is also part of the game's own picture. The overlay's marker can be seen through walls and from any distance, which the request needs more.

**The scales** (the owner's idea):

| `scale` | Size | Behind a wall or a hill |
|---|---|---|
| `world` | A real size: shrinks with distance | Hidden |
| `screen` | The same size on screen at any distance | Shown through |
| `fit` (recommended default) | Shrinks with distance down to `minScreenSize`, then stays | Shown through once hidden, dimmed |

The overlay has no depth from the game, so "hidden" comes from the game's own ray casts from the camera to each pin, a few times a second, not every frame (unverified: their cost and whether the scripts reach them).

**The API, in the `rednode` package's `world`:**

| Call | What |
|---|---|
| `world.pin({ at, title, text?, style?, until? })` | `at` is a place or a spawned entity (the pin follows it). Answers a pin id |
| `world.unpin(id)`, `world.pins()`, `world.clearPins()`, `world.pinStyle(id, style)` | Remove, list, clear, restyle |
| `style` | `color`, `font`, `titleSize`, `textSize`, `pinHeight` (metres), `scale`, `minScreenSize`; defaults in the HUD style |
| `world.goTo(id)` | V to the pin, on the ground beside it, facing it (through `game.player.teleport`) |
| `world.pinSet.save(file)`, `.load(file)`, `.show(name, on)` | Sets of pins in a `.pins.json` file a package or tool names (EDGEbuilder's scene folder, a mod project) |
| `label` on `world.spawn` and `world.load` | Pins what they spawn; the pin goes with the entity |

Pins belong to the package that made them and go when it stops, as spawns do; pins from the API alone go at a save load, saved sets come back with **Load**. Pins only draw, so they need no permission, and the MCP tools `world_pin`, `world_unpin`, `world_pins` need no approval each time.

**The Pins window**, a built-in tool window: every pin with its distance and **Go there**, **Drop a pin here** (V's place, a name typed in), the saved sets with show and hide, **Hide all**, and the switch **Click a pin to go there** (off by default; clicks reach pins only in the overlay's interactive mode).

**Steps:**

| Step | What | Test |
|---|---|---|
| **WP1 Spike** | The plugin reads the camera each frame and draws a test pin set by a bridge method: a post and a plain label, with the edge arrow. Answers: the camera's field of view and its axes, how many frames the pin lags when the camera turns fast, the cost a frame for 1 and 100 pins, and whether a ray cast can tell a pin is behind a wall | In the game, with the Console |
| **WP2 Pins** | The plugin's pin drawing; the host's label pictures; `world.pin` and the rest; the scales; following an entity; `label` on spawns; the MCP tools; the docs simulation | By hand in the mock game, then in the game: ten spawned props with their names, found again from 100 m and from 1 km, and through a wall |
| **WP3 Pins window** | The window, Drop a pin here, Go there, pin sets, click to teleport | In the game |

**Open questions, with recommendations:**

| Question | Recommendation |
|---|---|
| Draw on the overlay, placed by the plugin? | Yes, as above; a spawned light later if a marker in the game's own picture is wanted |
| The default scale? | `fit`, with `world` and `screen` per pin and for all pins at once |
| Pins in which overlay modes? | Shown in passive and interactive mode, gone in hidden mode, in menus and in photo mode |
| A key for Drop a pin here? | No key at first: a button in the Pins window and the API. A key later, set by the player, since free keys are few |
| Click to teleport | Off by default, a switch in the Pins window; Go there in the list always works |
| Minimap and world map, `world.guide(pin)` | Later, after WP3 |

### WP1: build

Built in REDnode 0.59.0 on 2026-11-10. The spike is a first working path: `world.pin` draws real pins, and the plugin's log answers the spike's questions.

| Part | Where | What |
|---|---|---|
| Projection | `native/src/overlay/pins.hpp` | A point to the screen from the camera's place, orientation, field of view and aspect, for both meanings of the field of view; an off-screen point held at the edge, behind the camera at the side to turn toward. Unit test `native/tests/pins_test.cpp` (14 checks) |
| Pins in the plugin | `native/src/overlay/pins.cpp` | `pins.set` from the host (the atlas window, each pin's place, height and label rectangle, the post and the four arrows); the camera read on the game thread each frame with pins (`ReadCamera` in reflect.cpp: `GetActiveCameraWorldTransform`, `GetActiveCameraFOV`, `GetAspectRatio`); `CollectPinDraws` for the compositor; `pins.camera` to the host every 20 frames |
| The spike's log | pins.cpp | Every 120 frames: the field of view and aspect, the first pin's place by the game's own `ProjectPoint` beside this projection read as vertical and as horizontal, the game's forward beside this one's, and the camera read's and the placing's cost |
| Drawing | compositor.cpp | The shader draws part of a texture (`part`); pins are drawn under every window, from the atlas window, which is never drawn whole (`"atlas": true` on `window.open`, a HUD window that takes no input) |
| Host | `packages/overlay/pins.js`, `packages/overlay/pins/` | The pins per package, the distances from `pins.camera`, the hidden **World pins** page (1024 x 2048) that draws the labels, post and arrows and measures them; a pins.set once the page has laid them out. Pins go when their package stops and at `REDnode.SessionEnd` |
| Package | world.ts | `world.pin`, `unpin`, `pins`, `clearPins`, `PinOptions`, `PinEntry` |

Checked in the mock game (scratchpad `pins/run.sh` with the scratch mod `pins/apps/pin-check`): three pins give one `pins.set` with their label rectangles, the camera event fills in the distances (23 m, 72 m, 1.5 km), a bad place and a missing title are refused, and an unpin sends the plugin the new layout only once the page has redrawn.

Not in WP1: the scales, following an entity, labels on spawns, the MCP tools, a post per colour (the post is the HUD's cyan for every pin), occlusion. The field of view is read as vertical until the spike's log says which it is.

### WP1 test

In the game, with REDnode's Console. Outdoors, in a loaded save.

| Step | Do | Expect |
|---|---|---|
| 1 | Switch on **Console** in the launcher. Run `const here = await game.player.position(); const a = await world.pin({ at: { x: here.x + 10, y: here.y, z: here.z }, title: 'Pin A', text: '10 m from where you stood' })` | A glowing post with a label on top, about 10 m away. Say whether the post's foot sits on the ground where it should |
| 2 | Turn slowly all the way round, then look up and down | The label stays on its post. Out of view, it waits at the screen's edge with an arrow pointing the way to turn |
| 3 | Turn fast with the mouse, left and right | Say whether the label stays on the post or swims behind it, and by how much |
| 4 | Run `for (let i = 0; i < 100; i++) { const t = i / 100 * Math.PI * 2; await world.pin({ at: { x: here.x + 30 * Math.cos(t), y: here.y + 30 * Math.sin(t), z: here.z }, title: 'Pin ' + i }); }` | 100 labels in a ring 30 m round you. Say whether the frame rate drops or stutters |
| 5 | Run `await world.clearPins(); await world.pin({ at: here, title: 'Start' })`, then walk or drive about 300 m away and look back | The Start pin is found from far away, through buildings, its distance counting up |
| 6 | Stand so a wall is between you and the Start pin, and run `const cam = (await (await api.GameInstance.GetCameraSystem(game.instance)).GetActiveCameraWorldTransform(api.$out)).out.transform.position; const sq = await api.GameInstance.GetSpatialQueriesSystem(game.instance); const t0 = performance.now(); const hit = await sq.SyncRaycastByCollisionGroup(cam, { X: here.x, Y: here.y, Z: here.z + 1.5, W: 1 }, 'Static', api.$out, false, false); [hit, Math.round(performance.now() - t0)]` | Copy what it prints. Then stand with a clear view of the pin and run the same line again |
| 7 | Open the pause menu, then photo mode | The pins hide in both, and come back after |
| 8 | Run `await world.clearPins()`, then quit the game | |
| 9 | Once the game is gone from the screen, open Task Manager's **Details** tab | No `REDnode-overlay.exe` left. If `Cyberpunk2077.exe` is still there after a minute, the quit has stalled again: right-click it, **Create memory dump file**, tell Claude where it went, then end it |

Claude then reads the plugin's log: its `Pins:` lines say which meaning of the field of view matches the game's own projection, and what the camera read and the placing cost.

### WP1 test: results

Run on 2026-11-09 (the owner's evening, dev PC, game 2.5, REDnode 0.59.0). **Passed, every step.**

| What | Found |
|---|---|
| The field of view | **Vertical.** In every sample of the log, this projection read as vertical matched the game's own `ProjectPoint` to four decimals (for example game (-0.0943, -0.2866), own (-0.0943, -0.2866)); read as horizontal it was off by the aspect. 51.01 degrees, aspect 1.7778 at 16:9 |
| The camera's axes | Its forward (+Y rotated by the transform) matched the game's `GetActiveCameraForward` in every sample |
| Cost a frame | The camera read 16 to 20 us on the game thread; placing 1.3 us for one pin and 7 us for the ring of 100 (202 draws). No drop or stutter seen with 100 |
| Turning fast | The labels stayed on their posts |
| From 300 m, through buildings | Found, the distance counting up |
| A ray cast for "behind a wall" | `SpatialQueriesSystem.SyncRaycastByCollisionGroup(camera, pin, "Static", out)` answered true with the hit point on the wall (`default_material.physmat`) when a wall was between, false with a clear view. 27 to 29 ms through the Console, most of it the call's wait for a game frame, so WP2 runs it in the plugin, a few pins a frame |
| Menus and photo mode | The pins hid in both and came back |
| The quit | The host ended at once ("the game is quitting: the host was ended"), so its files were free; the game's own quit stalled again (below) |

**The stalled quits (2026-11-09).** A full dump of the stalled game (Task Manager, 12.8 GB) read with a small reader of the dump's streams (scratchpad `crash/dumpthreads.py`: each thread's stop and the code addresses on its stack, named by module and nearest export; a scan, not a true unwind): the game thread waits in NVIDIA's D3D12 driver (`nvwgf2umx.dll`, WaitForSingleObject), reached from the game's release of its graphics device through Streamline, ReShade's `dxgi.dll`, Steam's overlay and **Discord's overlay, whose `DiscordHook64.dll` calls `D3D11CreateDevice` there**; the driver never returns. REDnode is not on that stack, and RED4ext never got to unloading plugins (no `Unloading` line). The owner noticed the stalls began after ReShade was installed again with the RenoDX add-on, whose `dxgi.dll` is in the same chain, just above Discord's hook: either, or the two together, may be the cause (unverified until quits with Discord's overlay off, then with ReShade set aside, exit cleanly). 0.59.0's host change keeps REDnode's files free either way.

**Found on 2026-11-09, later the same evening: the stalled quits are a crash in the RenoDX add-on.** A quit with Discord closed stalled too. The game's own crash report (`%LOCALAPPDATA%\REDEngine\ReportQueue\Cyberpunk2077-20261109-203016-48136-7492`, read with WinDbg's `cdbX64.exe`, which the owner installed) says: an access violation on the game thread at `renodx_dlss5_v8_5_model+0x15cc6d` (`vmovdqu ymm0,[rdx]` reading `0x7FFFFC790000`, memory no longer mapped), in ReShade's RenoDX DLSS 5 add-on, `renodx-dlss5-v8.5-model.addon64` (v8.5.0-rc10, a pre-release), as the game quits. The game's crash handler catches it and its report dialog keeps the process open: the "hang". The owner noticed it began after ReShade was installed again with RenoDX. The earlier dump's wait under Discord's hook came from the same teardown. REDnode is not involved; 0.59.0's host change keeps its files free when it happens. Fix on the player's side: leave that add-on out (move it out of `bin\x64`), or report it to RenoDX's author.

WP1 settles for WP2: the field of view is vertical; the plugin can place every pin each frame at little cost; occlusion comes from the game's ray casts, run by the plugin.

### WP2: build

Built in REDnode 0.60.0 on 2026-11-10.

| Part | Where | What |
|---|---|---|
| Scales | `native/src/overlay/pins.hpp` (`SizeFor`, `Blocked`) | `fit` (default): full size up to 15 m, then shrinks down to `minScreenSize` (0.45) and stays, post at least 36 px times that; `world`: 15 m over the depth, at most 2, not drawn below 0.05, post as projected; `screen`: full size and a 72 px post anywhere. Edge labels are drawn at 0.8. Unit test `pins_test` (24 checks, 10 new) |
| Walls | pins.cpp (`Cast`), reflect.cpp (`RaycastStatic`) | On the game thread, up to 4 rays a frame from the camera to the top of a pin's post, `SpatialQueriesSystem.SyncRaycastByCollisionGroup` with `"Static"`, the oldest first, each pin again after 10 frames; only pins in view, never `screen` ones. A hit more than 0.75 m short of the pin: behind a wall. A `fit` pin there is drawn at 45 % opacity (the shader's new per-draw `alpha`); a `world` pin is not drawn |
| Following an entity | pins.cpp (`Follow`), reflect.cpp (`EntityPosition`) | Up to 24 `FindEntityByID` and `GetWorldPosition` lookups a frame, taking turns; a pin keeps its last place while the entity is out of the world. The places that moved go to the host in `pins.camera`'s `follow`, for the distances and `world.pins()` |
| Styles | `packages/overlay/pins.js`, `pins/` | `style`: `color`, `font`, `titleSize`, `textSize`, `pinHeight`, `scale`, `minScreenSize`, checked (a wrong field or value is refused with its name); WP1's `color` and `height` are still read. A pin's style is the HUD style, then the package's (`world.pinStyle(style)`), then its own (`world.pinStyle(id, style)`). The labels page is 2048 by 2048 and draws a post and four arrows per colour (up to 15 colours); labels that do not fit are logged and not drawn |
| Package | world.ts | `PinStyle`, `PinLabel`; `at` takes an entity id; `world.pinStyle`; `label` on `world.spawn` (the pin follows the entity, goes with `world.remove` and comes back with a respawn), `label` on `world.load` (`true`, or a function per object) |
| MCP | mcp.js | `world_pin` (a place, an entity or both, title, text, style), `world_unpin` (one, or `all` of the assistants' pins; refuses a mod's), `world_pins` (every pin). No ask: pins only draw |
| Atlas shown | compositor.cpp | Pins draw only while their atlas window is among the shown windows (menus, photo mode, the main menu and hidden mode) |
| Docs simulation | `docs/assets/examples/sim/rednode.js` | `world.pin` and the rest keep and list pins (the preview has no 3D view), labels on spawns |
| Log | pins.cpp | Every 30 s with pins: how many, how many behind a wall, and the cost a frame of the camera read, the placing, each entity lookup and each ray cast. The WP1 spike's comparison with the game's own projection is gone (settled) |

Checked: the plugin builds and every native test passes; the mock game (scratchpad `pins/run.sh`, its own small stand-in for the plugin, `pins/mock.mjs`, and the scratch mod `pins/apps/pin-check`): 19 checks of styles, refusals, an entity pin placed by the plugin's `follow`, distances, package and pin styles, a spawn's label and its removal; with `--render=cpu`, a picture of the labels page (`pins/atlas.png`: three colours, a 24 px title, the followed pin's 50 m); `pins/run-mcp.sh`: 8 checks of the three MCP tools over HTTP. Unverified until the game: the ray casts' cost in the plugin, followed entities, and how the scales read on screen.

### WP2 test

In the game, with REDnode's Console. Outdoors in a loaded save, on open ground with a building or wall nearby.

| Step | Do | Expect |
|---|---|---|
| 1 | Switch on **Console** in the launcher. Run `const here = await game.player.position(); const box = 'base\\environment\\decoration\\containers\\packaging\\cardboard_box\\cardboard_box_a_closed.mesh'; const ids = []; for (let i = 0; i < 10; i++) { const t = i / 10 * Math.PI * 2; ids.push((await world.spawn({ mesh: box, position: { x: here.x + 12 * Math.cos(t), y: here.y + 12 * Math.sin(t), z: here.z }, label: 'Box ' + (i + 1) })).id); }` | Ten boxes in a ring 12 m round you, each with a cyan post and a label, Box 1 to Box 10, at full size |
| 2 | Walk about 100 m away, then look back at the ring | The labels are smaller (the `fit` scale), not tiny, and the distances read about 100 m |
| 3 | Run `await world.pin({ at: ids[0], title: 'Box 1 again', style: { color: '#ff4fd8', scale: 'screen' } })`, then walk or drive about 1 km away and look back | Box 1 has a second, pink pin. From 1 km both are found: the cyan labels at their smallest, the pink one at full size. Turn away: they wait at the screen's edge with arrows in their own colours |
| 4 | Come back so a building or wall stands between you and the ring, still within about 100 m | The cyan labels are dimmed behind the wall; the pink one is not. Step into a clear view: the cyan ones are bright again within a moment |
| 5 | Run `await world.pinStyle({ scale: 'world' })` | Behind the wall, the cyan labels are gone; in a clear view they are back, smaller the farther away, and very small at 100 m. The pink one does not change (its own style wins) |
| 6 | Run `await world.pinStyle({ scale: 'fit', titleSize: 26, color: '#ffcf3f' })` | Every box's label turns yellow, with a larger title |
| 7 | Stand near a box and run `await world.move(ids[1], { x: here.x, y: here.y + 3, z: here.z + 2 })` | Box 2 jumps; its pin follows it within a moment |
| 8 | Run `await world.remove(ids[2])` | Box 3 and its pin are gone |
| 9 | Open the map, then photo mode, then press **F10** until the overlay is hidden | The pins hide in each and come back after |
| 10 | Run `await world.clearPins(); for (const id of ids) await world.remove(id);` | Every pin and box is gone |

Claude then reads the plugin's `Pins:` lines: the ray casts' and entity lookups' cost a frame.

### WP2 test: results

Run on 2026-11-10 (dev PC, game 2.5, REDnode 0.60.0). **Passed, every step**, as written: the ten labelled boxes, the smaller `fit` labels from 100 m, the pink `screen` pin at full size from 1 km, the edge arrows in each pin's colour, dimmed labels behind a wall, the `world` scale hiding them there, the package restyle, a moved box's pin following it, a removed box taking its pin, and the pins hidden in the map, photo mode and the overlay's hidden mode.

The plugin's cost lines, each over 1,800 frames with 10 or 11 pins:

| What | Cost |
|---|---|
| The camera read | 12 to 18 us a frame |
| Placing the pins | 2.0 to 2.5 us a frame, up to 22 draws |
| Following entities | 2.2 to 2.7 us a lookup, 11 a frame (every box and the pink pin): about 26 us a frame |
| Ray casts | 17.6 to 33.4 us a cast, about 0.9 a frame: about 20 us a frame |
| In all | about 60 us a frame of the game thread with 11 followed pins |

1 to 4 pins were behind a wall at each line. No errors in the plugin's or the host's log, and the game quit cleanly. WP3 (the Pins window) is next.


### WP3: build

Built in REDnode 0.64.0 on 2026-11-13.

| Part | Where | What |
|---|---|---|
| The Pins window | `packages/overlay/pinwindow` (built in, id `pinwindow`, a tool window) | Every pin, nearest first, with its colour, where it comes from (a set, a mod, an assistant), its distance and **Go there**; a filter; **Drop a pin here** with a name box (Enter drops too); the switches **Click a pin to go there** (off by default) and **Hide all**. The **Sets** tab: the player's sets, each shown or hidden, the one in use for drops (**USE** / **IN USE**), **New set**, **Open** a `.pins.json` file by its full path (Windows' Copy as path quotes are taken off), ✕ to take one off the list (its file stays). ✕ on a set's pin removes it from the set and its file. Resizable |
| The player's sets | `packages/overlay/pinsets.js` (in package-host.mjs's list) | One set per `.pins.json` file (`"format": "rednode-pins"`, version 1, places, titles, text, own style; a pin that follows an entity is saved at its place). Sets the player makes live in the host's data folder (`%APPDATA%\@rednode\overlay\pins`); one opened from elsewhere stays there. `settings.pinSets` keeps the list, which are shown, the one in use and the switches. Their pins belong to `set:<file>`, are shown again at the host's start and stay when a game session ends; a drop adds only the new pin, so the others keep their ids |
| Go there | main.js (`goToPin`) | V on the ground beside the pin, 2.5 m from it on the side V comes from, facing it, through the game's teleportation facility. A pin that follows an entity is gone to where it was last seen |
| Click a pin | pins.cpp (`PinAt`, `NotePinsShown`), windows.cpp, compositor.cpp | `"clicks": true` on `pins.set`: each frame the plugin keeps where every label, post (at least 16 px wide) and edge arrow was drawn. In interactive mode a left press that no window takes, on a pin's piece, sends the host `{"event":"pin-click","pin":N}` and the overlay stays interactive; the host moves V there when the switch is on. Nothing is clickable while the pins are hidden (menus, photo mode, hidden mode) |
| Hide all | pins.js (`options`) | Every pin hidden from the plugin, kept in the host; the list shows them dimmed |
| Package | world.ts | `world.goTo(id)`; `world.pinSet.save(file, { set?, title? })`, `.load(file, name?)`, `.show(name, on)`, `.remove(name)`: a file name without a folder is in `pkg.dataDir` (a relative path may not leave it), any path must end in `.pins.json`; loading a set again replaces it; `world.pins()` gives each pin's `set` and `hidden` |
| Docs simulation | `docs/assets/examples/sim/rednode.js` | `world.goTo` moves the simulated V; `world.pinSet` keeps its files in memory |

Checked: the plugin builds and every native test passes; the mock game (scratchpad `wp3/check.mjs`, its stand-in plugin `wp3/mock.mjs` answering teleports and sending clicks through a control file, the scratch mod `wp3/apps/pin-check3`): 43 checks of `pinSet` (save, load, replace, show, remove, four refusals), `goTo` (place and yaw), the window's drop into a new My pins set, a drop with no name, clicks off and on, Go there, Hide all, a set hidden and shown, ✕ from a set's file, a new set in use, Open from another folder, forget, the window's calls refused from another page, the session's end keeping only the player's sets, and the settings kept. The mock found that the first click event named the pin `id`, which the host reads as a request's answer: it is `pin`. Unverified until the game: where the teleport lands on slopes and roofs, and clicks on pins in the real compositor.

### WP3 test

In the game, with REDnode's Console. A loaded save, outdoors on open ground.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **F10**, switch on **Pins** in the launcher | The Pins window opens on the right: "No pins yet" |
| 2 | Type `Start` in its name box and press **Drop a pin here** | A cyan pin at V's feet, listed as **Start**, "Set: My pins", 0 to 3 m. The **Sets** tab shows My pins, **IN USE**, 1 pin |
| 3 | Walk about 50 m away, type `Corner` and press **Enter** | A second pin; both distances follow you each second |
| 4 | In the **Console** (switch it on in the launcher), run `const here = await game.player.position(); await world.pin({ at: { x: here.x + 30, y: here.y, z: here.z }, title: 'Console pin', style: { color: '#ff4fd8' } })` | A pink pin 30 m away, listed "From Console", with no ✕ |
| 5 | Press **Go there** on **Start** | V stands beside the Start pin, about 2.5 m from it, facing it |
| 6 | Switch on **Click a pin to go there**. With the overlay interactive, click the **Corner** label in the world, then the pink pin's post | V goes beside Corner, then beside the Console pin; the overlay stays interactive after each. A click on empty screen gives the game the mouse back, as before |
| 7 | Switch **Hide all** on, then off | Every pin leaves the world (the list dims them), then comes back |
| 8 | On the **Sets** tab, type `Scene B` and press **New set**. Back on **Pins**, drop `B1` | Scene B is **IN USE**; B1 is listed "Set: Scene B" |
| 9 | On **Sets**, switch **My pins** off, then on | Start and Corner leave the world and the list, then come back |
| 10 | Press ✕ on **Corner** | It is gone; Sets shows My pins with 1 pin |
| 11 | In the Console, run `const s = await world.pinSet.save('console.pins.json'); ui.copy(s.file); s`. On **Sets**, paste into the path box (Ctrl+V) and press **Open** | The answer names the file in the Console's data folder. Opening it lists a set "console" with 1 pin, and a second pink Console pin shows at the same place |
| 12 | Load a save (or quit to the main menu and load) | The Console's own pin is gone (the session ended); My pins, Scene B and console come back with their pins |
| 13 | Quit the game, start it again, load a save, open **Pins** | The sets and the switches are as you left them, the shown sets' pins in the world |

Claude then reads the host's `Pins:` lines (drops, Go there, clicks) and the plugin's log.

### WP3 test: results

| Run | Result |
|---|---|
| First run, 2026-11-14, by the owner, dev PC, REDnode 0.64.0, game 2.5 | The owner: every step worked. The host log shows steps 2 and 3 (Start and Corner dropped in My pins, 30 m apart), 5 and 6 (Go there to Start, then clicks on Corner and the Console pin, 1 s apart), 8 (B1 dropped in Scene B), 10 (My pins' file rewritten at 17:13 with one pin left) and 12 (at the save load, "removed 1 pin(s) of every package (the game session ended)": the Console's pin, the sets kept). Not in the logs: step 11 (the saved sets list only My pins and Scene B, no "console" set, so it was not opened, or was forgotten after) and step 13 (the game ran from 17:04, before the test, to after it, so no restart yet). **Steps 1 to 10 and 12 passed; 11 and 13 to confirm** |
| Step 11 again, 2026-11-14, by the owner, same session | **Pass** once the Console had a pin of its own: the first two saves wrote 0 pins (the Console pin of step 4 went at step 12's save load, as designed, and only the save was run again); with the pin command and the save in one line, `count: 1`, and Open listed the set "console" with its pink pin, beside My pins (Start) and Scene B (B1), all shown. Found on the way: the Pins window cannot list a switched-off set's pins, and ✕ removes a set's pin from its file at once with no undo (both to improve) |
| Step 13, 2026-11-14, by the owner, dev PC, after a restart of the game | **Pass**: the new host (18:36:18) logged "3 of the player's pin set(s) shown" at its start, and the owner saw the sets and their pins after loading a save. **WP3 passed; #43 closed** |

### Drop where I click: built (REDnode 0.90.0)

Asked for by the owner on 2026-12-08: Drop a pin here puts a pin only at V's feet; the Pins window needed a way to put one where the player clicks. Built on 2026-12-08.

| Part | Where | What |
|---|---|---|
| The button | `packages/overlay/pinwindow` | **Drop where I click** beside Drop a pin here, sharing its name box. While a pin is being placed it reads **Stop dropping** and a note says what the clicks do |
| The moving pin | `pins.js`, `main.js` (`startPlacing`, `onPinPlace`, `endPlacing`) | A yellow pin, scale `screen`, owner `place:pinwindow`, marked `"place": true` in `pins.set` with no place of its own. Only an owner starting `place:` can make one, so a package's `world.pin` never does. It is not listed in the window, and it shows under Hide all |
| Where it stands | `pins.cpp` `PlaceUnderCursor`, `pins.hpp` `RayThrough` | Each frame, on the game thread, the line from the camera through the overlay's cursor (ToScreen's inverse, checked by `pins_test`), up to 1 km, cast against Static, Terrain and Dynamic (EDGEbuilder's bakes are Dynamic), the nearest hit winning. Over a window, with the cursor outside the game's window, or with nothing hit, it is not drawn |
| The click | `windows.cpp` `OnMouseButton`, `pins.cpp` `PinPlaceClick` | A press on empty screen while the pin shows sends `{"event":"pin-place","pin":N,...}`: left with a hit `at` and `facing` (from the camera to the place), and `keep` with Shift held; left with no hit `miss`; right `cancel: "right"`. The overlay stays interactive. Leaving interactive mode (Esc, F10) sends `cancel: "mode"` |
| The drop | `main.js` `onPinPlace` | The pin goes into the set in use as Drop a pin here's do (`pinSets.drop`), its `yaw` the way the camera looked. With a name, Shift+click's later pins are numbered ("Row 2", "Row 3"); with none, the set's "Pin N". The window's call answers the pins dropped when placing ends |

Checks: unit test `pins_test` (the line through a screen point, with a turned and moved camera, lands back on that point); mock game, 19 checks on the dev and packaged host (scratchpad `pc/run.sh`: the place pin in `pins.set` with its label and no place, the note and the button, a miss and the middle button, Shift+click and a plain click into the set file with their names and yaws, a cancel, an event for an ended pin, the button again). The ray from the cursor and the click in the game are not checkable outside the game.

### Drop where I click: test

In the game, REDnode 0.90.0. A loaded save, outdoors, with buildings in view.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **F10**, switch on **Pins** in the launcher. Type `Corner` in its name box and press **Drop where I click** | The button reads **Stop dropping** and a note under it says what the clicks do |
| 2 | Move the mouse over the game, onto the road ahead | A yellow **CORNER** pin follows the cursor. **Look:** does its foot stay under the cursor's tip on the ground? |
| 3 | Move the cursor onto a building's wall, then up into the sky, then over the Pins window | On the wall it stands on the wall at the cursor; in the sky and over the window it goes |
| 4 | Move it near a corner of the screen, then click on the ground there | **Look:** is the pin still under the cursor near the screen's edge? A cyan **Corner** pin stays there, the yellow one goes, the button reads **Drop where I click** again, a notice says "Corner" dropped, and the list shows Corner with its distance |
| 5 | Type `Row`, press **Drop where I click**, then **Shift+click** three places on the ground, then click a fourth without Shift | Four pins: Row, Row 2, Row 3, Row 4. The yellow pin keeps following after each Shift+click and goes after the last click. A notice says 4 pins dropped |
| 6 | Press **Drop where I click**, then right-click on the game | The yellow pin goes, nothing is dropped, the overlay stays open |
| 7 | Press **Drop where I click**, then press **Esc** | The yellow pin goes, nothing is dropped, and the overlay stays open (from 0.92.2; before, the overlay closed too). Esc again closes it as usual |
| 8 | **F10**, then **Go there** on **Corner** | V stands beside the Corner pin, facing it |

Claude then reads the host's `Pins: Drop where I click` lines and the plugin's `Pins: Drop where I click cast ... lines` cost line (written about every 30 s while placing).

### Drop where I click: results (2026-12-11, dev PC, game 2.51)

**Passed, all 8 steps** (REDnode 0.92.1, the owner). One observation: Esc while dropping ended the drop and also closed the overlay's windows (Esc's usual switch to passive mode). Asked for by the owner the same day and built in **REDnode 0.92.2**: Esc while a pin is being placed ends only the drop (the plugin's `PinPlaceEsc`, the host hears `"cancel":"esc"`), and the next Esc does what Esc always does.

**Esc retest (0.92.2):** passed 2026-12-13 on REDnode 0.93.0 (the owner: Esc ended the drop properly). Press **Drop where I click**, then Esc. Expected: the yellow pin goes and the Pins window says it stopped, the overlay stays open; Esc again closes the overlay's windows as usual.

## The WL build: scene filters, editor service calls, a pin's id and facing (0.70.0)

Agreed with the owner on 2026-11-17 and 2026-11-18, built on 2026-11-21: EDGEbuilder's [#49](https://github.com/Edgemodders/REDnode/issues/49) and EDGEdir's [#48](https://github.com/Edgemodders/REDnode/issues/48) part 1, with [#50](https://github.com/Edgemodders/REDnode/issues/50) part 3 folded in. #48 part 2 (directing a person who does not carry the workspot) and #50 part 2 (a walk) wait for the scene spike that follows.

### WL: build

| Part | Where | What |
|---|---|---|
| Scene filters (#49, #48) | `packages/rednode/src/scene.ts` (`readScene(scene, { kinds, skip })`, `SCENE_KINDS`), `world.load` in world.ts, `loadSceneForAgent` in main.js, MCP `world_load` | `kinds`: `mesh`, `entity`, `npc`, `light`; others skipped as `not in kinds`. `skip`: object ids, skipped as `skipped by id`; an id the scene lacks is noted. An unknown kind, or either option not a list of texts, is refused. Both scene formats |
| Editor service call (#48) | `editor.js` (`POST /editor/service.call`, 2 MB body), `serviceCallFromEditor` in main.js, `editorAllowed(editor, label, pkg)` with `editorKey`, the Editor request window (`editorask`) | The router's `call` with caller `{ editor, name: "editor:<tool>" }`, a 30 s cap. The Allow is kept per tool and package, apart from the tool's Try Live Allow; the window says "A tool asks to call a mod" and names both. Refusals in words: 404 no package or no service, 403 denied or no answer, 422 no such function, threw or timed out |
| A pin's id and facing (#50 part 3) | `pins.js` (`key` and `yaw` on a pin, `newPinKey`, `pinKeyOf`, `yawOf`; `forSave` gives a lasting key), `pinsets.js` (read and write `id`, `yaw`), `playerPlace` in main.js (V's facing from `GetWorldForward`) | Format version 1 still. Every pin gets a 10-hex `id` when REDnode writes its set; a duplicate or an id over 40 characters is dropped on reading and a new one given at the next write. `yaw` in degrees (-180 to 180, 0.1), 0 facing +Y as `world.spawn`'s. `world.pins()` lists `key` and `yaw`; `world.pinSet` keeps both; `world.pin` takes them |

Checks: scratchpad `wl/plain.mjs` (32, plain Node: the filters on formats 1 and 2, the pin file, the player's sets, a package's load and save) and `wl/run.sh` (25, the mock game on the dev and packaged host: the Editor request window answered over DevTools, two scratch service packages, Drop a pin here with a stand-in V facing +X).

### WL test

Claude drives the editor calls and the scene loads from VS Code while the owner plays; the owner answers the windows and watches. Load a save first, somewhere with open ground in front of V.

| Step | Do | Expect |
|---|---|---|
| 1 | In the launcher, switch on **Counter service** | It runs (the Mod log says its service is ready) |
| 2 | Claude calls Counter service's `add` through the editor channel, as the tool "REDnode test". Press F10 for the mouse | The **Editor request** window says "A tool asks to call a mod": REDnode test asks to call Counter service. Press **Allow**; Claude gets the new count |
| 3 | Claude calls `get` the same way | No window this time; Claude gets the count |
| 4 | Claude calls Counter service as the tool "Deny test" | The window asks again, naming Deny test. Press **Deny**; Claude gets "denied" |
| 5 | Claude loads a test scene 5 m in front of V with `kinds: ["npc"]` (a box and two people). Claude Code asks you first | Two people stand there, and no box |
| 6 | Claude loads it again under the same name with `skip` naming one person | The box and the other person; the first load is gone |
| 7 | Claude unloads it | All of it goes |
| 8 | Open the **Pins** window. Face one way and press **Drop a pin here**, then turn V about a quarter turn and press it again | Two pins. Claude reads the set's file: each has an `id`, and their `yaw` values differ by about 90 |

### WL test: results

**Passed in game on 2026-11-23** (dev PC, game 2.5, REDnode 0.70.0), all 8 steps, with Claude making the calls from VS Code:

| Step | Result |
|---|---|
| 1 to 4 | The Editor request window named REDnode test and Counter service; Allow let `add` through (count 1, 8 s with the wait for the press); `get` asked nothing (24 ms); Deny test was asked about again and Deny refused it for the session (403, in words) |
| 5 | Only the two people, standing still; the box skipped as `not in kinds` |
| 6 | Loaded again under the same name with `skip`: the first load gone, the box and the other person in, `person-left` skipped by id |
| 7 | Unload removed both |
| 8 | Yaw -4.4 and 82 (86 degrees apart for a quarter turn); every pin in the set has an `id`, an older pin's added at the write; pin format version 1 |

Closes #49, #48 part 1 and #50 part 3. #48 part 2 and #50 part 2 ride with the scene spike (SC1).

## V as an actor (#47)

EDGEdir's [#47](https://github.com/Edgemodders/REDnode/issues/47), for its phase D5: can V act out a workspot at a set time, as a spawned person does with `world.useWorkspot`? The owner chose on 2026-11-18 that the real V acts where the game allows it (way A), with a stand-in copy of V as the fallback (way B). The answer in words is on the issue (2026-11-16). Built on 2026-11-22 as a spike, at the owner's request, with `game.player.body()`.

### #47: build

| Part | Where | What |
|---|---|---|
| V's body | `game.player.body()` in game.ts | `"wa"` or `"ma"`, from the game's `GetResolvedGenderName` (`Female`, `Male`); anything else is refused with what the game answered |
| The spike | `packages/overlay/apps/actor-spike` (V actor spike 0.2.0; `api`, `world`, and `world.writeWorkspot` with the `bridge` and `archives` permissions) | **Read the body**. **Make the device at V**: a bare entity at V's feet facing V's way, carrying the chosen workspot (V has no workspot component, so a device holds it, as the game's own devices do). **Play on V**: `PlayInDeviceSimple(device, V, allowCameraMov, "rednode_workspot", ...)`, then `IsActorInWorkspot`, V's workspot tags (`GetPlayerCurrentWorkspotTags`) and the scene tier from V's state machine blackboard (`PlayerStateMachine.SceneTier`). **Watch 10 s** logs them and how far V moved, each second. Three exits: fast, slow, `StopInDevice`. **Third person**: `gameActivateTPPRepresentationEvent` (and its Deactivate) queued on V, with the FPP camera's local position moved back 0 to 5 m. **The copy**: the photo mode puppet for V's body (`player_wa_photomode.ent` or `player_ma_photomode.ent`, or Phantom Liberty's `_ep1`), dressed with preview copies of what V shows (`GivePreviewItemByItemData`, `CreatePreviewItemID`, `AddItemToSlot`, the slots REDnode's refresh after a swap reads), and the workspot played on it through `world.useWorkspot`. **Give V back** exits, turns third person off, puts the camera back and removes the spawns |

Section 7 (0.2.0, asked for by REDcode on #47 for its Animation Tools pack, whose clips are made from a text prompt): two workspots from `world.writeWorkspot` for V's body. **for V** is on V's own skeleton: V's own clip (`stand_thorton_mackinaw__2h_on_sides__01`), then two NPC clips. **NPC rig** is on the NPC rig: the two NPC clips, then V's own clip. Each plays on V through the device, with jumps to its entries by id (`SendJumpCommandEnt`, as `world.jumpWorkspot` does for a person), and **NPC rig** also plays on the copy. For an `ma` V the NPC clips are `generic_male_average`'s `stand__2h_on_sides__01` and `stand__arms_crossed_front__01` (the clip REDcode named); for a `wa` V, `generic_female_average`'s `stand__2h_on_sides__01__wait_long__01` and `__stretch_arms__03` (that set has no plain `stand__2h_on_sides__01`).

**Rigs, from the game's files (read with REDbridge, 2026-11-22):** the game's player workspots name V's own skeleton, `base\characters\entities\player\player_man_skeleton.rig` or `player_woman_skeleton.rig`, and V's own clips are made on it (`player_male__stand_thorton_mackinaw__2h_on_sides__01.anims` names `player_man_skeleton.rig`; the game's player workspot uses that one set for both skeletons). NPC clips are on `man_base.rig` and `woman_base.rig`. The photo mode copy of V animates on the NPC rig (`player_ma_photomode.ent`'s animated component names `man_base.rig`, beside `shadow_rig_ma.rig` and `man_base_deformations.rig`). So the copy should take NPC clips as a spawned person does, and whether V takes clips made on the NPC rig is what section 7 shows (unverified).

The workspots in its dropdown are the game's own player workspots (stand idle, dance, sit on the ground, kneel, a third-person bar seat) and one NPC workspot (arms crossed), to see whether an NPC's plays on V's body.

Not tried: raising the scene tier from a package (the game does it from quest nodes; the spike only reads it), the quest scene route (no call starts a quest node, Q-A), and the copy's face: the photo mode puppet may or may not take V's character creation by itself.

Check: scratchpad `v47/stand/check.mjs` (26, plain Node against a stand-in `rednode` that answers as the game would: each button, the calls' arguments, the yaw facing V's way, the hidden `empty_appearance` item left off the copy, the two written workspots on the right rig for V's body, the jumps by entry on V and by name on the copy, Give V back).

### #47 test

On the dev PC, game 2.5 with Codeware. Press F10 for the mouse to press a button, and F10 again to play. If V is stuck at any point, press **Give V back**; if that does not free V, load the save.

| Step | Do | Expect |
|---|---|---|
| 1 | Load a save outdoors on flat open ground. In the Mod Manager, switch on **V actor spike (#47)**'s **Allowed** switches for `bridge` and `archives`, then switch the app on in the launcher. Press **Read the body** | The log says `wa` for a feminine V, `ma` for a masculine one, and `Female` or `Male` beside it |
| 2 | Workspot **Player: stand idle**. Press **Make the device at V**, then **Play on V** | The log says whether V is in the workspot, V's workspot tags and the scene tier. Say what V's view does |
| 3 | Press **Watch 10 s**, press F10, and try to walk and look around | Say whether V could walk, turn or look. The log has the tier and metres moved each second |
| 4 | **Third person on** with the camera 3 m back | Say whether V's body shows and plays the workspot |
| 5 | **Fast exit** | Say whether V walks again. If not, **StopInDevice**, then **Give V back** |
| 6 | Steps 2 to 5 again with **Player: dance**, and once with **The camera follows the animation** off | Say what changed |
| 7 | Workspot **An NPC's: arms crossed**, **Make the device at V**, **Play on V**, **Third person on** | Say whether an NPC's workspot plays on V's body |
| 8 | **Give V back**. Press **Spawn the copy** | A copy of V 2.5 m in front, facing V. Say whether its face, hair and body are V's |
| 9 | **Dress the copy** | Say whether it wears what V wears. The log lists each item |
| 10 | Workspot **Player: stand idle**, **Spawn the copy**, **Dress the copy**, **Play on the copy** | Say whether the copy plays it |
| 11 | Switch on **The Phantom Liberty copy**, **Spawn the copy** | Say whether it looks closer to V than the first |
| 12 | **Give V back** | V walks in first person, and no copy or device is left |
| 13 | Press **Write the two workspots** | The log lists two workspots with three entries each, and says they were swapped in |
| 14 | **Play "for V" on V**, **Third person on**, then **V: entry 2** and **V: entry 3**, then **V: entry 1** | Entry 1 is V's own clip, entries 2 and 3 NPC clips. Say for each whether V plays it, plays it warped, or stands in a T pose |
| 15 | **Give V back**. **Play "NPC rig" on V**, **Third person on**, then entries 2 and 3 | The same question, with the workspot on the NPC rig (entry 3 is V's own clip) |
| 16 | **Give V back**. **Spawn the copy**, **Play "NPC rig" on the copy**, then **Copy: entry 2** and **Copy: entry 3** | Say whether the copy plays the NPC clips, and V's own clip (entry 3) |
| 17 | **Give V back** | V walks in first person, and nothing is left |

### #47 test: results

Run on 2026-11-23 on the dev PC (game 2.5, REDnode 0.70.0, V actor spike 0.2.1, a `wa` V). Partly run: the copy's steps crashed the game and were left out after.

**0.2.0's device never spawned:** `base\spawner\empty_entity.ent` is not in game 2.5's archives, so **Make the device at V** answered `world.spawn failed: no entity was created`. Spike 0.2.1 uses the game's own bare `gameObject` template, `base\quest\minor_quests\mq061\entities\mq061_empty_entity.ent` (no components; checked with REDbridge). The same wrong path in `world.spawn`'s TSDoc example is fixed.

| Step | Result |
|---|---|
| 1 | `wa`, `Female` (`GetBodyType` answers Undefined; not used) |
| 2, 3 | **Player: stand idle** on V: in the workspot (`IsActorInWorkspot` true), the view moved slightly, scene tier stayed 1. A second press of Play on V ended it within 5 s; V then walked freely |
| 4 | **Third person on** turns the camera upside down in front of V, V crouched, the camera jiggling, with or without a workspot: the event plus a moved FPP camera is not a usable third person view |
| 6 | **Player: dance**: **V danced** in first person, in the workspot for over 10 s without moving, out when the dance ended |
| 7 | An NPC's workspot (arms crossed): the game puts V in it (in the workspot 10 s), the camera taken to look ahead; in third person **V stands in a T pose** |
| 8 | **Spawn the copy crashed the game** (`player_wa_photomode.ent` spawned as a plain entity with the workspot component; an access violation reading 0xD9 in the game's own code, no REDnode frame on the stack; dump in `%LOCALAPPDATA%\REDEngine\ReportQueue\Cyberpunk2077-20261123-172735-51352-56888`). Steps 9 to 11 and 16 not run |
| 13 | Both workspots written and swapped in through REDswap (78 ms) |
| 14 | **for V** (V's skeleton) on V, first person: all three jumps reached V. Entry 1, V's own clip, a normal view; entry 2, an NPC clip, threw the camera upside down into a dark, broken view |
| 15 | **NPC rig** on V: in the workspot, a slight camera twitch, then nothing visible for NPC standing or V's own clip (entry 3). Likely the clips do not drive V's body on the wrong rig (unverified: no third person view) |
| 17 | V walks in first person, nothing left |

**What it answers:**

- **Way A works for the game's player workspots.** A package can put the real V into a workspot through a bare device at V's feet (`PlayInDeviceSimple`) at scene tier 1, and V plays it in first person (the dance) until it ends. Jumps between entries reach V.
- **NPC clips do not play on V.** On a workspot for V's skeleton they break the first person camera, and in third person V stands in a T pose; on a workspot for the NPC rig nothing visible happens. Clips for V must be made on V's skeleton (`player_woman_skeleton.rig` or `player_man_skeleton.rig`): REDcode's Animation Tools should target it for V.
- **The photo mode copy cannot be spawned as a plain entity**: it crashes the game. A copy of V (way B) needs another route, such as photo mode's own system, for the scene spike.
- **A third person view** of V in a workspot is still open: the TPP event with the FPP camera moved back does not give one.

### V as an actor: the call (0.78.0)

The owner asked on 2026-11-29 to build #47 now. It is one call for both askers: REDcode's Animation Tools (its comment of 2026-11-29: clips made for V, played on V on demand and watched in third person) and EDGEdir's V track (2026-11-27: V as one more actor in the cue sheet, with the scene tier raised while V's track plays). REDcode converts its clips to V's skeleton itself (its Probe E: V's skeleton has all 72 NPC rig bones within 1 cm, plus 81 control bones).

| Part | Where | What |
|---|---|---|
| `world.useWorkspot("player", { workspot, entry, camera, tier, at, waitMs })` | `playerWorkspot` in `packages/rednode/src/world.ts` | Way A as a call: a bare device (`mq061_empty_entity.ent`) spawned at V's feet facing V's way, carrying the workspot, and `PlayInDeviceSimple(device, V, camera, ...)`. Answers `{ id: V's id, started, device, why? }`. A second call replaces the first. A file of the game's player workspots or one from `world.writeWorkspot` on V's skeleton. `camera` is the game's `allowCameraMov` (default true) |
| `tier` (experimental) | `setSceneTier` in world.ts | The scene tier as the game's quest nodes set it: a `gameSceneTier` holding `gameSceneTier<n>Data` (`tier` by name, `emptyHands` from tier 3 up), queued on V as a `gamestateMachineeventPostponedParameterScriptable` with id `SceneTier`, aspect `Permanent`. The PSM's SceneTier states read that parameter (`GetCurrentSceneTierData` in the game's `defaultTransition` script). Given back as tier 1 data, not as no data: the states leave a raised tier only for a tier 1 |
| `world.jumpWorkspot("player", to)` | world.ts | By a written entry's name, an animation's name, or an entry id, on V. False when V is not in a workspot this package started |
| `world.stopWorkspot("player", { fast })` | world.ts | The fast exit (or the game's own stop with `fast: false`), the game's `StopInDevice` if V is still in after 2 s, then the tier back to 1 and the device removed |
| `world.workspotState("player")` | world.ts | As for a person, plus `tier`, read from V's state machine blackboard |
| The workspot's end | world.ts | Checked once a second while V acts (`IsActorInWorkspot`): a workspot that ends by itself gives V back the same way, and so does V's reference going (a save load) |
| The host gives V back | `noteActor`, `actorGone` in `packages/overlay/main.js`, op `actor.note` | The package tells the host before the play and at the end. When the package stops first (switched off, a crash, hot reload), the host takes V out of the workspot and gives the tier back, and only then removes the package's spawns, the device among them |
| **V acting test** 0.1.0 | `packages/overlay/apps/v-acting-test` (`bridge` and `archives`; not in the player zip) | Writes `v_acting_wa` or `v_acting_ma` on V's skeleton: V's idle (`stand_thorton_mackinaw__2h_on_sides__01`), a wave (`stand__2h_on_sides__01__rh_hi__01`) and a gesture (`stand__2h_on_sides__01__me__01`) from V's own `player_female__stand__2h_on_sides.anims` or `player_male__...` (read with REDcode: each names V's skeleton). Plays it or the game's stand idle and dance on V, with the tier and camera choices, jumps, state, a 10 s watch, and Stop |
| The camera spike | the same app, section 3 | A third-person view through `api` and `world` only: a bare entity carrying a `gameCameraComponent` (added at its spawn, as `world.spawn` adds any component), placed 1.5 to 6 m in front of V at a chosen height, turned to look at V's chest, switched on with `Activate(blend, false)` (optionally `SetIsHighPriority(true)` first); **Around V** moves it 45° with `world.move`; **Camera off** calls `Deactivate` and removes it. V's third-person body (`gameActivateTPPRepresentationEvent`) is switched on and off on its own, since the spike's run had it with the FPP camera moved back, not with a camera of its own |

Unverified until the test: whether V stays put and the camera holds at each tier (a tier 3 quest scene limits the camera to its `Tier3CameraSettings`; the call leaves them at 0), whether a camera component on a spawned entity can take over from V's own (the game's own cameras sit on entities spawned by scenes and vehicles), whether `world.move` moves the view with it, and whether V's third-person body plays the workspot in that view.

Checks: scratchpad `v78/check.mjs` (27, plain Node against the built package with a stand-in that answers as the game would: the device at V facing V's way and carrying the workspot, the play's arguments, the host told before the play, the tier event and its data, the state, jumps, stop, the end noticed, a refused tier, a play that does not start, a second play replacing the first) and `v78/app-load.mjs` (the app's buttons pressed against a stand-in). The host's give-back is not checked outside the game: the mock game is lost.

### V as an actor: test (0.78.0)

On the dev PC, game 2.5 with Codeware, REDnode 0.78.0. Press F10 for the mouse to press a button, and F10 again to look at the game. If V is stuck, press **Give V back**; if that does not free V, load the save.

| Step | Do | Expect |
|---|---|---|
| 1 | Load a save outdoors on flat open ground, out of combat. In the Mod Manager, switch on **V acting test (#47)**'s **Allowed** switches for `bridge` and `archives`, then switch the app on in the launcher. Press **Write V's workspot** | The log lists `idle`, `wave` and `me` with their entries, on `player_woman_skeleton.rig` (or the man's), swapped in |
| 2 | Workspot **V's own**, scene tier **Leave it**. Press **Play on V** | `started`, in workspot true, scene tier 1. Say what V's view does |
| 3 | **Jump: wave**, then **Jump: me**, then **Jump: idle** | Say for each whether V's arms play it, play it warped, or the camera is thrown about |
| 4 | Distance 3 m, height 1.6 m. Press **Camera on** | Say what the screen shows: V from the front, the world from another place, black, or no change |
| 5 | **V's third-person body on**, then **Jump: wave** | Say whether V shows with a head and a whole body, and whether the body waves |
| 6 | **Around V +45°** twice | Say whether the view moves round V each time |
| 7 | **Camera off**, then **V's third-person body off** | Say whether V's own first person view comes back, and whether it looks right |
| 8 | **Stop** | V out of the workspot, tier 1. Say whether V walks again |
| 9 | Scene tier **3: limited gameplay**. **Play on V**, **Watch 10 s**, press F10 and try to walk, look round, and draw a weapon | The log has tier 3 and the metres V moved each second. Say what V could do |
| 10 | **Stop** | Tier 1 in the log. Say whether V walks and draws a weapon again |
| 11 | Scene tier **4**, **Play on V**; then **Stop**, scene tier **5**, **Play on V**, **Stop** | Say what each tier did to the view and to control |
| 12 | Scene tier **3**, **Play on V**. In the launcher, switch **V acting test** off | The host log (`rednode-overlay.log`) has `V given back from v-acting-test's workspot, scene tier back to 1`. Say whether V walks again |
| 13 | Switch the app on again. Workspot **The game's: dance**, scene tier **3**, **Play on V**. Wait for the dance to end, then press **State** | In workspot false, scene tier 1, workspot none. Say whether V walks after the dance |
| 14 | **Give V back** | Nothing left; V walks in first person |
| 15 | Optional, REDcode's check (needs REDcode a99cef0 or later): in REDcode's Clip tab, make a clip **For V** (man or woman, as your V) **From a GLB** with `C:\Users\VYRAL\Documents\AnimProbeD\uthana\mz78xjkXMWPK-moving.glb` (REDcode's docs/testing.md, "Clips for V", step 2), then play it from REDcode's Animation Tools pack. If steps 4 to 6 gave a view, switch the test's camera on while it plays | Say whether the clip plays right, warped, or throws the camera about. REDcode's pack stops it with its own Stop |

### V as an actor: test results (0.78.0)

Run on 2026-11-29 on the dev PC (REDnode 0.78.0, V acting test 0.1.0, a woman V). Steps 1 to 8 and 12 to 14 passed; 9 to 11 could not say what the tiers do, because the tier read was wrong. Step 15 runs in REDcode's own hand tests.

| Step | Result |
|---|---|
| 1 | Passed: idle 108, wave 110, me 112 on `player_woman_skeleton.rig`, swapped in through REDswap in 2.9 s |
| 2, 3 | Passed: V plays the written workspot in first person, and the three jumps play on V's arms |
| 4 to 7 | Passed: **the spawned camera works**. An entity carrying a `gameCameraComponent`, switched on 3 m in front of V and 1.6 m up, shows V from the front; with V's third-person body on, V shows whole, with a head, and waves; the view moves round V each time; Camera off and the body off bring V's own first-person view back. So the third-person view can become a call |
| 8 | Passed: V out of the workspot, tier 1, walks again |
| 9 | V could not walk; the log said tier 1. The host had the tier (`V acting for v-acting-test at scene tier 3`), but the read was wrong: it read the blackboard's `SceneTier`, which the game's tier states do not write (they write `HighLevel`, which the game's own scripts read). Whether tier 3 took is unknown: V cannot walk in a workspot at any tier. Fixed in 0.78.1 |
| 10 | Passed: tier 1, V walks and draws a weapon |
| 11 | Tier 4 and 5: the camera jiggled slightly; no body animation could be seen. Tier 4's camera parameters (`Tier4Scene`) may be the jiggle (unverified) |
| 12 | Passed with a fault: the host log has `V given back from v-acting-test's workspot, scene tier back to 1 (the mod stopped)` and V walked, but the device was removed 2 s before that (`Removed 1 entity v-acting-test spawned (the package stopped)`): only checkSolo's path held the spawns back, not the mod's stop. Fixed in 0.78.1 |
| 13 | Passed: the game's dance ended after 16 s and V was given back (`the workspot ended`); State: in workspot false, tier 1, workspot none |
| 14 | Passed: nothing left |

**REDnode 0.78.1** fixes both: `workspotState("player").tier` reads the blackboard's `HighLevel` (gamePSMHighLevel, SceneTier1 to SceneTier5 are 1 to 5), and `actorGone` holds a package's spawns back on every path. Its retest is below.

### V as an actor: retest (0.78.1)

On the dev PC, game 2.5 with Codeware, REDnode 0.78.1. Load a save outdoors on flat open ground, out of combat. In the Mod Manager, switch on **V acting test (#47)**'s **Allowed** switches for `bridge` and `archives`, then switch the app on in the launcher.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **Write V's workspot**. Workspot **V's own**, scene tier **3: limited gameplay**, **Play on V** | The log says `scene tier 3` |
| 2 | Press **Watch 10 s**, then press F10 and try to look round and draw a weapon | The log has tier 3 each second. Say whether V could look round and draw a weapon |
| 3 | **Stop** | Tier 1. V walks and draws a weapon |
| 4 | Scene tier **4**, **Play on V**, look at the view, **Stop**; then scene tier **5**, **Play on V**, look, **Stop** | The log says tier 4, then tier 5. Say what each did to the view |
| 5 | Scene tier **2**, **Play on V**, **Stop** | The log says tier 2 |
| 6 | Scene tier **3**, **Play on V**. In the launcher, switch **V acting test** off | In the host log (`rednode-overlay.log`), `V given back from v-acting-test's workspot, scene tier back to 1` comes **before** `Removed 1 entity v-acting-test spawned`. V walks |

**Retest passed on 2026-11-30** (laptop, REDnode 0.80.0, all 6 steps; docs/testing.md has the details): the tier read follows each tier, tier 3 keeps V from moving and drawing a weapon while the player can look round, tiers 4 and 5 only shift the view slightly in first person, and V is given back before the device goes. Next for #47: the spawned camera as a call, then answers to REDcode and EDGEdir.

### V's first person view in a clip (2026-11-30)

Asked by the owner for a phone clip in EDGEmobile's Chooms, with the **V phone test** app (`apps/v-phone-test`, not in the player zip): what moves V's first person view when V plays a workspot.

| Tried on V | What happened |
|---|---|
| The crowd's phone clip (`stand__2h_on_sides__01__wait_long__01`, NPC skeleton) written on V's skeleton | The body tore into stray polygons: the NPC clip's bones laid on V's skeleton |
| The same clip written on the NPC rig | V entered the workspot (the view shifted), but the view never looked down |
| V's own `mq061_00__stand__2h_on_sides__01__take_shard__01` (minor quest mq061, `player_female`/`player_male`), on V's skeleton | **The view looked down at the hand, and the shard showed in it** |

The shard clip, exported to glTF and read track by track: `Head`, `Neck` and `Neck1` are not animated. The view comes from **`Torso_fppCamera_Aim_JNT`** (turns up to 47°, moves 36 cm) and **`Torso_fppCamera_Target_JNT`** (moves up to 81 cm). `Torso_fppCamera_Control_GRP` and the camera's up bones are constant. `WeaponRight`, where the shard hangs, is animated (up to 107 cm), and the arm and leg IK controls (`Torso_*_IK_JNT`, `arm_*_ik`, `arm_right_ik_weapon`, `arms_*_space`) are keyed beside the plain bones. 129 of 304 tracks move.

A prop in the hand is an event in the clip, the same in the crowd's phone clip and V's shard clip: `animAnimEvent_WorkspotItem` with `workEquipItemToSlotAction` (`Items.crowd_cellphone` or `Items.crowd_shard_a` into `AttachmentSlots.WeaponRight`), and `workUnequipFromSlotAction` to take it away. So a clip for V needs its camera aim and target joints keyed for the view, `WeaponRight` kept on the hand, and the item events; whether the IK controls must be keyed too is unverified.

### A package stopped mid-line (#79; REDnode 0.105.2)

EDGEdirector's game app was closed 2.5 s into a `scenes.play` line (2026-12-28, EDGEweb's script run of its Test K, REDnode 0.105.1): the host removed the package's two people at once and the game crashed (access violation reading 0xD1, no stack; 1 of 1). Likely cause, as #4's answer warned: the scene lost its speaker mid-line. Since 0.105.2 `scenes.play` tells the host the people of a scene it started (`scene.track`, with its done fact) and its end (`scene.untrack`); when the package stops, `removeSpawns` keeps those people and `removeAfterScenes` reads each running scene's done fact every 250 ms, removing them once it is set, after 30 s at most, or at once when the game leaves the world. A crashed package is covered too, since the host holds what it was told. Mock check scratchpad `s79m/run.sh` (6: the person in no scene removed at once, the two speakers kept while the scene runs, the done fact read, removed when it is set, the quests system handle let go).

**Test, REDnode 0.105.2, EDGEdirector's game app:** with two people speaking a line, close the app's window about 2 s into the line. The game goes on; the speakers finish the line and then vanish; the host log says it kept them until the scene ended.

**Passed in game on 2026-12-28** (dev PC, REDnode 0.105.3, game 2.51; EDGEweb's script run, at the owner's word; RN54 and EDGEdirector's K11): EDGEdirector's scene "EDGEweb Test Lines", its window closed about 4 s in with Judy's line running. The person not speaking went at once; the speaker stayed until her line ended and was gone about 10 s after the close. The host log: `21:45:06 Keeping 1 of edgedirector's people until their scene ends (the package stopped)`, then `21:45:12 Removed 1 of edgedirector's people after 5.9 s (their scene ended)`. No crash report, the mod's log ends with Stopped, and a new play of the scene speaks again.

### A crash at a load after a person was removed in combat (2026-12-29, open)

EDGEweb's test session on REDnode 0.105.3, game 2.51, 01:42: three `game_load`s of one save went fine; before the fourth, a Maelstrom ganger was spawned 8 m from V, made hostile (`SetAttitudeTowards`, `AIActionHelper.TryStartCombatWithTarget`), fought for about 40 s, then removed with `world_remove` while still in combat (his weapon stayed beside him as its own entity); about 35 s later the load crashed the game in its unload (access violation reading 0x24A38AF3F30; report `Cyberpunk2077-20261229-014206-109828-100652`).

What the dump shows (cdbX64, game exe with export names only): the fault is on a worker thread of the game's own (thread 10, started by the game, no REDnode, Codeware or ArchiveXL frame), reading through a freed pointer while hashing (r12 holds the FNV-1a seed 0x811c9dc5). The game thread is inside the game's own code. REDnode's three threads are all waiting (its pipe, a condition variable, a wait). REDnode's last log lines at that moment are the player's `OnDetach`, `SessionEnd` and `Pins: could not read the camera`, which is the pins' read failing gracefully as the world goes.

Ruled out: the references the assistant still held (V, the ganger, two attitude agents). REDnode keeps them as weak handles (`Ref` in reflect.cpp), so they keep nothing alive past the load; only objects made by `rtti.new` are held strongly.

Likely, unverified: removing a person in the middle of combat (REDnode's remove deletes the spawned entity) leaves combat or AI state, and the weapon he dropped, pointing at him, and the unload's teardown then reads it. The 13:47 crash of the same day read at 0xD1, as #79's did, so it is likely another fault. Next: a repeat on purpose (spawn, fight, remove in combat, load; three times), and a control without the fight; if it repeats, `world.remove` on a person in combat should take them out of combat first, or wait. Until then EDGEweb does not remove a person in combat before a load.

### A camera of a mod's own: EDGEdirector's Test J (2026-12-28)

Input for the camera call this repo said it would make (#47, 2026-11-27), not built. EDGEdirector's camera spike, run by script by EDGEweb's session in the owner's game (game 2.51, REDnode 0.105.1, Codeware 1.23.0), on EDGEbuilder's route: a bare entity with a `gameCameraComponent`, `Activate(blend, false)`, `world.move`, and V's `GetFPPCameraComponent().Activate(...)` to give the view back. Full answers: EDGEdirector's docs/testing.md, "Test J: The camera spike".

| Question | Found |
|---|---|
| Cuts | A cut to the camera, a `world.move` of it and a cut between two cameras each land within about 0.1 s, with no slide |
| Lens | `SetFOV` jumps (no easing); set after `Activate`, one picture shows the old lens; set before, right from the first picture |
| Blends | `Activate` with a blend time (2 s) glides between cameras |
| Back to V | `Deactivate` on the scene's cameras first makes the view fly along a straight line toward the world's 0, 0, 0 and back (2 of 2); V's `GetFPPCameraComponent().Activate(2, false)` alone glides straight to V (1 of 1). When to deactivate the old camera after that was not tried |
| V in the shot | No head (V's first person body) |
| Holding V | The PlayerStateMachine blackboard's `SceneTier` at 3, 4 or 5 holds V in no way: V walks, turns and shoots; tier 5 only hides the crosshair (unlike `world.useWorkspot("player", { tier })`, where tier 3 held V in 0.78.1's retest, through the workspot) |
| A package stopped with its camera on | V's view comes back by itself and the entities are gone: no host give-back needed |

What a call would own (EDGEdirector's likely asks, for D6c with the owner): the lens set before activation, the give-back through V's camera without a `Deactivate` first, holding V during a shot with no clip, and V with a head in a shot (this repo's #47 ground).

## A person on the ground, a ray, and pick groups (#59, #60; 0.71.0)

Asked for on 2026-11-24 by REDcode ([#59](https://github.com/Edgemodders/REDnode/issues/59), from its Animation Tools pack's AT3 test) and EDGEbuilder ([#60](https://github.com/Edgemodders/REDnode/issues/60), from its Pick in a baked scene); the owner chose on 2026-11-25 to build the new requests now, ahead of the scene spike.

- **#59:** a person spawned above the ground looks right while idle (the idle puts the feet down), but a workspot plays from the person's own place, so every clip played about 30 cm in the air on a sidewalk that sloped away. REDcode's pack fixed it with a ray down before the spawn; REDnode now does that for every package and assistant.
- **#60:** `world.pick`'s physics line was cast over `Static` only, which passes through a bake's solid objects (`worldInstancedDestructibleMeshNode`, in `Dynamic`), so a click on a baked keg picked the floor behind it.

### #59, #60: build

| Part | Where | What |
|---|---|---|
| The ray cast over any group | `Raycast(from, to, group, ...)` in reflect.cpp (`RaycastStatic` is it with `"Static"`), `RaycastGroups` (one cast per group, the hit nearest `from` winning), `ReadGroups` | The game's `SyncRaycastByCollisionGroup`, as before |
| The groups the game has | `native/src/overlay/raygroups.hpp` (unit test `native/tests/raygroups_test.cpp`, 12 checks) | Only the 31 names in the game's `engine\physics\collision_groups.json` (its 20 collision groups and 11 query groups) reach the game; another name is refused in words with the list, since how the game takes a name it does not have is unverified. At most 8, each cast once |
| `world.ray` (#59, #60) | bridge method `world.ray` in reflect.cpp; `world.ray(from, to, { groups })` in world.ts | Where a line first meets the collision: `{ point, distance, group }`, or null. Default `["Static"]`. No node registry needed |
| A person on the ground (#59) | `ground` in `SpawnOptions`, `groundUnder` in world.ts; `spawnForAgent` in main.js and MCP `world_spawn`'s `ground` | A line from 0.6 m above `position` to 3 m below, over `Static`, `Terrain`, `PlayerBlocker` and `Dynamic` (so EDGEbuilder's baked floors count); the spawn goes where it first meets something, or at `position` with nothing there. On by default for a person (a `Character.*` record, or `npc`), off for the rest; `ground: false` keeps `position`. `world.spawn` answers `position`, and so does `world_spawn`. `world.load` spawns its people the same way |
| Pick groups (#60) | `nodes.pick`'s `groups` in worldnodes.cpp, `PickOptions.groups` in world.ts | The physics line cast over each group, the nearest hit winning; `physicsHit.group` names it. Default `["Static"]`, as before |

Checks: `raygroups_test` (12, in `tools/build-native.ps1`) and the mock game on the dev and packaged host (scratchpad `r71/run.sh`, 25 checks with #58's: a person's spawn at the ground the stand-in's ray gives, `ground: false` and a prop kept where given, a prop with `ground: true` grounded, the line from 0.6 m above to 3 m below over the four groups, `world.ray`'s answer and miss, `world.pick` passing its groups). The game's own ray answers are unverified until the in-game test.

### #59, #60 test

**Passed in game on 2026-11-25** (dev PC, REDnode 0.72.0), all six steps; results in [docs/testing.md](testing.md#a-person-on-the-ground-a-ray-and-pick-groups-59-60-071). Step 4's pose started with no T pose. Step 6: the ray over Static went through a baked floor and stopped 0.60 m below V's feet; over Static and Dynamic it stopped at V's feet, group `Dynamic`.

REDnode 0.71.0, Codeware, game 2.5. Load a save outside combat, somewhere a street or path **slopes away** in front of V (or at the top of a few steps, facing down). Steps 1 to 3 use the **Console** (launcher, Console); type each line and press Enter.

| Step | Do | Expect |
|---|---|---|
| 1 | `p = await pos()`, then `await world.ray({ ...p, z: p.z + 1 }, { ...p, z: p.z - 3 }, { groups: ["Static", "Terrain", "Dynamic"] })` | A `point` whose `z` is within a few centimetres of `p.z` (V's feet), a `distance` of about 1, and the `group` that stopped it |
| 2 | `await world.ray({ ...p, z: p.z + 1 }, { ...p, z: p.z - 3 }, { groups: ["Floor"] })` | Refused: "Floor" is not one of the game's collision groups, with the list |
| 3 | `s = await world.spawn({ record: "Character.trauma_team_paramedic", position: { ...p, x: p.x + 2, z: p.z + 1.5 } })`, then `s.position.z - p.z` | The paramedic stands on the ground 2 m from V, not 1.5 m up; the number is about 0 (more or less where the ground slopes). Then `await world.remove(s.id)` |
| 4 | In the Mod Manager switch on **Animation test** (no permission). With **Pose: arms crossed (gameplay)** chosen, press **A2 spawn**, then **A2 use** | The paramedic 3 m ahead, down the slope, plays the arms-crossed pose with her feet on the ground: no rise as it starts, no hovering (before 0.71.0 she played it from V's height). Then **A2 stop** and switch the app off |
| 5 | Optional, with Claude Code connected: Claude spawns a paramedic with the arms-crossed workspot down the slope (`world_spawn`) and plays it (`world_animate`); each call asks you first | Feet on the ground, as in step 4; `world_spawn` answers the grounded `position` |
| 6 | Optional, at a scene baked by EDGEbuilder, standing on one of its floors: in the Console `p = await pos()`, then `await world.ray({ ...p, z: p.z + 1 }, { ...p, z: p.z - 3 })` and the same with `{ groups: ["Static", "Dynamic"] }` | The first misses the baked floor (null, or a hit well below V's feet); the second hits at V's feet with `group` `"Dynamic"`. EDGEbuilder's own Pick then checks `world.pick({ groups })` |

## Fight events (#61): built

Asked for by EDGEmobile's Chooms! on 2026-11-25 ([#61](https://github.com/Edgemodders/REDnode/issues/61)): a gang remembers a fight with V (the gang, the district, the game time, how many V downed) and posts about it for a few game days. The owner's rule: the game's own events, never polling. Asked for by the owner through EDGEmobile on 2026-11-25, to build next. Built in REDnode 0.73.0.

| Part | Where | What |
|---|---|---|
| `"combat"` | `native/scripts/REDnodeFights.reds`: a wrap of `PlayerPuppet.OnCombatStateChanged` | The game's own listener on the player state machine's `Combat` value (1 in combat; 0, 2 and 3, stealth, out). Sent with `REDnode_Emit` only when in or out changes, so value 1 or 0. The package adds `inCombat` |
| `"npcDowned"` | The same file: wraps of `ScriptedPuppet.HandleDeath(instigator)` and `HandleDefeated()`, `OnResurrected` | The two places the game finds and rewards the killer (`FindAndRewardKiller`, with kill type Normal and Defeat). After the game's own code, for an `NPCPuppet` only: the killer the game rewarded (`GetKiller()`, set by `RewardKiller`), else the death's instigator, else the last hit's (`GetLastHitInstigator()`); `by` is `player`, `companion` (`ScriptedPuppet.IsPlayerCompanion`), `other` or `none`. The character record and its `Affiliation()` record go as their debug names (`TDBID.ToStringDEBUG`, empty when the game has none) and their numbers (`TDBID.ToNumber`), with the affiliation's `EnumName`. Sent with `REDnode_EntityText`: the person's entity id and a JSON text. Each person sends defeated once and killed once (a field on the puppet; `OnResurrected` clears it) |
| The event's fields | `addFightFields` in `packages/rednode/src/game.ts`; types `CombatEvent`, `NpcDownedEvent`, `DownedBy` | `entity`, `record` and `affiliation` (a name when the game or the package knows it; the affiliation also from `"Factions." + EnumName` when its id matches; else the `"0x..."` id; `null` for none), `killed`, `by`, `byPlayer` (V or a companion) |
| Changes only (0.73.1) | `lastInCombat` in main.js's `game` case | Each new player puppet (the main menu's, every save load's) reports V's combat state once, so the first run saw "V left combat" twice with no fight between. The host passes `combat` on only when it differs from the last it passed on, starting from out of combat |
| Fight test 0.1.0 | `packages/overlay/apps/fight-test` | V's combat state, every event in a list, the people V downed counted per affiliation (by entity), each event in the Mod log |

Not built: `district` (no cheap read found yet; a package reads V's district through `api` when an event comes). Unverified until the test: which kills reach `HandleDeath` and `HandleDefeated` (a non-lethal takedown, a quickhack's damage over time, a thrown object, a car, a fall), who the game credits for each, and whether the game has debug names for records in a release build (without them the package's own names and the enum name's guess give `"Factions.*"`). The decompiled scripts read were from 2.31 (January 2026); 2.5's type data has the same functions with the same flags.

Checks: the scripts compile with 0 errors alone, beside Codeware 1.21 and with the game's own `scc.exe` (scratchpad `f61/check.ps1`); the package's fields against a stand-in transport (scratchpad `f61/check.mjs`, 11: in and out of combat, names from the game, ids from numbers, the affiliation from its enum name alone, a companion counted as V's, no affiliation, an unknown `by`, a broken text).

## Fight events test

**Passed in game on 2026-11-25** (dev PC): steps 1 to 8 on 0.73.0, step 9 on 0.73.1. **Retest of step 9, 0.73.1:** after a save load the first line was the Barghest soldier lying at the crash site ("by none"), with no "V left combat"; each fight then gave one "V entered combat" and one "V left combat". In the same session a fight in Northside downed four Maelstrom (three killed, one defeated, `Character.nid_maelstrom_*`, `Factions.Maelstrom`, "by player") and a civilian killed "by player" in it (likely the grenade, unverified); EDGEmobile's Chooms! logged "A fight with Maelstrom: 4 downed, 3 killed" and its C3 step 12 passed (the gang posted). #61 closed.

**First run, 2026-11-25** (dev PC, REDnode 0.73.0; Chooms!'s fights code was not in the game yet, so C3's step 12 did not run): passed but step 9. Steps 2 to 8: combat in and out; Voodoo Boys killed "by player" with full names (`Character.hpark_voodooboys_grunt1_ranged2_sidewinder_ma`, `Factions.VoodooBoys`, so the game has debug names); one defeated then killed (entity 9013250), counted once; a System Collapse quickhack's target defeated "by player" (the quickhack is credited to V); a grenade kill not told apart from gunfire (unverified); deaths V did not cause "by none", not counted; tally "VoodooBoys 6" across a save load. Quickhacks, tried after: Overheat alone left two targets defeated (`killed: false`, still moving on the ground, never followed by a kill), Contagion then Overheat killed one; all "by player". So `killed: false` is the game's defeated state, decided by the damage, not "alive": the docs said otherwise and are corrected. Step 9: a save load sent "V left combat" with no fight before it (fixed in 0.73.1, retest step 9). Also seen: people placed in the world already down (a Barghest soldier at a crash site, a dead Dogtown citizen) send `npcDowned` "by none" each time they stream in after a load: mods that count V's fights keep to `byPlayer`.

REDnode 0.73.0. Load a save outside a fight.

| Step | Do | Expect |
|---|---|---|
| 1 | In the Mod Manager switch on **Fight test** 0.1.0 (it needs no permission) | Its window: "Combat: not heard yet", "V has downed nobody yet." |
| 2 | Start a fight with a gang (Maelstrom, Tyger Claws, Valentinos, 6th Street, ...) | "Combat: in combat" and a "V entered combat" line, once |
| 3 | Kill one ganger with a gun | One "Killed" line with a `Character.*` record (or a `0x...` id), `Factions.<gang>` and "by player"; the tally counts 1 |
| 4 | Down one with a non-lethal weapon or a takedown (choke), then finish them off | A "Defeated" line, then a "Killed" line with the same record; the tally still counts them once |
| 5 | Kill one with a quickhack (Overheat or Short Circuit) | "Killed ... by player" (unverified: the quickhack's damage may credit no one) |
| 6 | Kill one with a thrown knife or a grenade, if you have one | "by player" (unverified) |
| 7 | Let a gang member die by other means if one comes up (police, another gang, a car), or run over a civilian | A line "by other" or "by none", not counted in the tally; a civilian's affiliation (unverified) |
| 8 | Leave the fight until combat ends | "Combat: out of combat" and one "V left combat" line |
| 9 | Load another save | No "V left combat" from the load (0.73.1); people already lying down there may give "by none" lines; a fight there gives lines again |

## The scene spike (SC1)

Next in the order agreed with the owner on 2026-11-23, started on 2026-11-25. It answers what EDGEdir's scenes still need before REDnode can offer them as calls:

- [#50](https://github.com/Edgemodders/REDnode/issues/50) part 2: a person walks to a mark.
- [#48](https://github.com/Edgemodders/REDnode/issues/48) part 2: directing a person who does not carry the workspot.
- Whether `world.move` holds on a person playing a written workspot (EDGEdir's Adjust).
- A copy of V by another route than the photo mode puppet, which crashed the game in #47's test.

### SC1: build

The **Scene spike** app (`packages/overlay/apps/scene-spike`, 0.1.0) uses `api` and `world`, with the `bridge` and `archives` permissions for `world.writeWorkspot`. No part of REDnode changes, so there is no version raise: it runs on REDnode 0.73.1.

| Section | What it tries |
|---|---|
| Workspots | `world.writeWorkspot` writes `sc1_ma`: two clips on `man_base.rig`, standing and arms crossed. For a feminine V it also writes `sc1_wa`, two clips on `woman_base.rig`, for the copy |
| 1. A walk | A paramedic spawned with `npc: { hold: true }`, carrying `sc1_ma`. **Walk to the target** cancels the hold (`CancelOrInterruptCommand("AIHoldPositionCommand")`) and sends the game's `AIMoveToCommand` through the AI component (`SendCommand`). Choices: the target as a place (a `WorldPosition`, in fixed point: metres times 2^17) or as a bare marker entity; Walk, Run or Sprint; the navmesh or a straight line (`ignoreNavigation`); `desiredDistanceFromTarget` 0.1 to 2 m; optionally, turning to face V at the end (`rotateEntityTowardsFacingTarget`). Each second it logs the command's state (`GetCommandState`), the distance left, the speed and the height. At the end it logs where the person stopped and their facing, and gives them a new hold |
| 2. The gap | **Stop, walk there, play there** runs `world.stopWorkspot` (fast, or the game's own stop), the walk, then `world.useWorkspot` at the target, and times each part: out of the workspot, the first step, the walk, back in. **Walk while in the workspot** sends the walk with no stop first |
| 3. Moves | Tried on the walker while it plays its workspot: `world.move` a step aside, a quarter turn, a 2 s drag at about 30 moves a second (EDGEdir's Adjust), and, to compare, the game's `TeleportationFacility.Teleport`. After each, at 0, 0.5 and 2 s: the distance from the aim, the yaw, and whether the workspot still runs |
| 4. Directing | A bare device (`mq061_empty_entity.ent`) is spawned at the person's feet, facing their way, carrying the workspot, and `PlayInDeviceSimple(device, person)` plays it, as #47 did for V. Tried on a plain paramedic spawned with no workspot, and on the nearest of the game's own people within 20 m, who is held for 10 minutes first. A woman nearby is refused when V is a man, since only the man's workspot was written then. Jumps by entry id and a fast exit |
| 5. The copy | The game's **cutscene copy of V**: `Character.TPP_Player_Cutscene_Female` or `_Male`, and the `No_Impostor` pair. It is an ordinary NPC record. Its template, `player_wa_tpp_cutscene.ent`, is an `NPCPuppet` with an AI component and the character customization controllers, animating on `woman_base.rig` (read with REDbridge). The copy is spawned by record with no workspot component and dressed with preview copies of V's clothes, as #47's spike did. Then it is directed through a device (section 4) and walked (section 1) |

**Why the cutscene copy** (unverified until the test): the photo mode puppet is an `NPCPuppet` too, so the crash did not come from a second player. Three other things set it apart:

- It carries photo mode's own component, `PhotoModePlayerEntityComponent`, which sets itself up from photo mode's state.
- It was spawned by its template alone, with no character record.
- A workspot component was added to it.

The cutscene copy has none of the three: it has its own record, and the workspot sits on a device.

**Check:** scratchpad `sc1/stand/check.mjs` (41 checks, plain Node against a stand-in `rednode` that walks people toward a move command's target). It covers each button, the command's fields, the hold cancelled and given back, the marker, the gap's order, the moves, the device at the person's feet, the game's people, the copy for V's body, and a man V refusing a woman nearby.

### SC1 test

On the dev PC, game 2.5 with Codeware. Press F10 for the mouse to press a button, and F10 again to play. **Save before step 12:** spawning a copy of V crashed the game in #47's test, by another route. If anything sticks, press **Remove everything**; if that does not help, load the save.

| Step | Do | Expect |
|---|---|---|
| 1 | Load a save outdoors on a quiet sidewalk with open ground, a parked car or bench near, and people about. In the Mod Manager, switch on **Scene spike (SC1)**'s **Allowed** switches for `bridge` and `archives`, then switch the app on in the launcher. Press **Write the workspots** | The log lists one workspot (a masculine V) or two (a feminine V), each with `stand` and `crossed`, swapped in |
| 2 | Stand where a mark should be and press **Set the target here**. Walk about 10 m away, with the car or bench between you and the pin if you can. Press **Spawn the walker**, then **Walk to the target** | A Target pin, and the paramedic walks to it. Say whether he walks (feet moving) or slides, whether he goes round the car, and where he stops. The log has his state each second and where he stopped |
| 3 | Walk away again. Set **Pace** to Run and **Stop short by** to 0.1 m. **Spawn the walker**, **Walk to the target** | Say whether he runs and how close he stops |
| 4 | Walk away so the car is between you and the pin. Switch on **A straight line**, **Spawn the walker**, **Walk to the target** | Say whether he walks through the car, stops at it, or goes round it anyway |
| 5 | Switch **A straight line** off, set **Pace** to Walk and **Stop short by** to 0.5 m. Switch on **Face V at the end** and **Target a marker entity**, walk away, **Spawn the walker**, **Walk to the target** | Say whether he turns to face V at the end, and whether the marker target works as the place did |
| 6 | Switch both off. Stand about 6 m from the pin. **Spawn the walker**, **Play the workspot here**, then **crossed** | He stands, then crosses his arms |
| 7 | **Stop, walk there, play there** | He leaves the workspot, walks to the pin and stands there again. Say whether there is a T pose or a pause, and whether he stands at the pin or snaps back. The log has the gaps in ms |
| 8 | **Play the workspot here**, then **Walk while in the workspot** | Say whether he leaves the workspot to walk, or stays put |
| 9 | Walk up close. **Play the workspot here**, then in turn **A step aside**, **A quarter turn**, **A 2 s drag**, **The game's teleport**. Wait for each one's "say whether" line in the log (2.5 to 4.5 s) before pressing the next, or it is not run | For each, say whether he moved, kept playing (standing or arms crossed), slid back, or left the workspot |
| 9b | (Scene spike 0.1.2) **Play the workspot here**, then **Stop, move, play again** | He leaves the workspot, steps 1 m aside with a quarter turn, and plays again there. Say whether he ends up a step aside and turned, and whether there is a T pose or a pause. The log has the gaps in ms and where he stands 2 s later |
| 10 | **Spawn a plain person**, **Direct the plain person**, then **Directed: crossed**, **Directed: stand**, **Directed: stop** | A second paramedic, directed with no workspot of his own. Say whether he plays each clip, and what he does after the stop |
| 11 | Walk to a street with people. **Direct the nearest of the game's people**, **Directed: crossed**, **Directed: stop** | Say who was picked, whether they play it, and what they do after |
| 12 | **Save the game.** Back on open ground, set **Copy** to The cutscene copy and press **Spawn the copy** | A copy of V 2.5 m in front, facing V. Say whether its face, hair and body are V's, or whether the game crashed |
| 13 | **Dress the copy** | Say whether it wears what V wears. The log lists each item |
| 14 | **Direct the copy**, **Directed: crossed**, **Directed: stop** | Say whether the copy plays the clips |
| 15 | **Set the target here**, walk 8 m away, **Walk the copy to the target** | Say whether the copy walks to the pin |
| 16 | Set **Copy** to The cutscene copy, no impostor, and press **Spawn the copy** | Say whether it looks any different from step 12 |
| 17 | **Remove everything** | Every spawn and the pin are gone; the game's person from step 11 goes back to their day |

**First run, 2026-11-27** (dev PC, REDnode 0.76.1, Scene spike 0.1.0): steps 1 and 2 only. Step 1 passed (two workspots for a feminine V, `stand` 108 and `crossed` 110, swapped in through REDswap in 112 ms). Step 2 failed: the paramedic (`Character.trauma_team_paramedic`) was spawned 8.5 m from the target and holding; the walk cancelled his hold, the move command read `Success` 0.1 s later with him not moved, and the game detached him about 0.5 s after the walk was sent ("the walker left the world"). Nothing removed him on REDnode's side (no remove call; the only other mod acting on Trauma Team people, edgex-trauma, acts on button presses only). The cause is unverified: the record inherits from the quest NPC base, and with no hold and no quest the game seems to drop him. Scene spike 0.1.1 adds a **Walker and plain person** choice, `Character.CitizenRichMale` by default with the paramedic kept, and logs when the walker leaves the world with the last command state.

**Second run, same day** (Scene spike 0.1.1):

| Step | Result |
|---|---|
| 2 | Failed again: the citizen left the world within 0.1 s of the walk being sent. Probed live through MCP: a citizen whose hold is cancelled, with no walk, stays (30 s), so the hold is not the cause. The cause is the walk's target: an `AIPositionSpec` keeps whether it holds a place or an entity in 8 bytes the reflection does not name (RED4ext.SDK's `unk00`), so one filled by its fields reads as empty (`IsEmpty` true, `IsWorldPosition` false, though `GetWorldPosition` reads the place back right; an `entity` filled by field reads empty too). With an empty target the game's `AIMoveToCommandHandler` sets `MovePolicies.GetInvalidPos()`, and the person goes (the last link is a reading of the handler, unverified). Fixed in REDnode 0.76.2: `api` sets an `AIPositionSpec` through the game's own `SetWorldPosition` (by `script_ref`), or `SetEntity`, and checks it with `IsWorldPosition` or `IsEntity`; an entity target the game leaves empty is refused with an error |
| 6 | Passed: the walker stands, then crosses his arms |
| 9 | `world.move` answers true but moves nothing while a person plays a workspot: a step aside (twice) left him 1.00 m from the aim, a 2 s drag (36 moves, none refused) 2.00 m, a quarter turn left his yaw at -87 (aimed 3), and the game's teleport (`TeleportationFacility.Teleport`) left him 1.00 m from the aim. Each time he kept playing, in the workspot. So EDGEdir's Adjust cannot move a person during a workspot: stop it, move, play again (step 7, after 0.76.2) |

Steps 3 to 5, 7, 8 and 15 walk a person and wait for 0.76.2; steps 10 to 14, 16 and 17 are still to run.

**Third run, same day** (REDnode 0.76.2, Scene spike 0.1.2, `Character.CitizenRichMale`), steps 2 to 5:

| Step | Result |
|---|---|
| 2 | Passed: he walked (feet moving) to the pin, 10.8 m in 8.1 s, top speed 2.0 m/s, first step 136 ms after the command, `Success`. He stopped 0.00 m from it though 0.5 m short was asked: with a place as the target, `desiredDistanceFromTarget` is not used (unverified beyond these runs) |
| 3 | `Run` still walked: 15.6 m in 12.1 s, top 1.9 m/s, first step 574 ms; stopped 0.00 m (0.1 asked). The game's handler passes Run on (Sprint only in combat), so a relaxed person likely walks whatever is asked (unverified: how to make one run outside combat) |
| 4 | `ignoreNavigation` did not walk a straight line: he went round the car and round people nearby, 31.3 m in 21.6 s, stopped at the pin. So it does not turn off avoidance, or is not what keeps him on the navmesh (unverified which) |
| 5 | The marker entity target works (set through `SetEntity`, so 0.76.2's entity path is good): he stopped 0.50 m from it, as asked, so `desiredDistanceFromTarget` is used for an entity target. With **Face V** on he walked backwards to the pin: `rotateEntityTowardsFacingTarget` keeps him facing V for the whole walk, not only at the end. 15.9 m in 13.7 s, top 1.4 m/s |

For EDGEdir (#50): a walk to a mark works; give the mark as an entity to stop short of it; a "face V at the end" needs a turn after the walk, not the facing target.

**Fourth run, 2026-11-30** (dev PC, REDnode 0.80.0, Scene spike 0.1.2, a feminine V), steps 7 to 16; read with the mods log:

| Step | Result |
|---|---|
| 7 | Ran (the owner gave no note on it): out of the workspot in 2911 ms with the fast exit, first step 680 ms after the walk, 7.15 m in 6.8 s (Pace was still Run; top 2.0 m/s), back in the workspot 251 ms after the walk, 0.00 m from where it ended. The owner saw a brief T pose at the start of every workspot; at an exit it cannot be told apart from the clip before |
| 8 | Passed as a finding: he stays in the workspot. The move command sat `Enqueued` for the whole 60 s and never ran; he never stepped. A walk sent during a workspot waits, so a scene must stop the workspot first (step 7's order) |
| 9b | **Not run**: step 8's walk held the app for its 60 s, so **Stop, move, play again** was refused ("Walk while in the workspot is still running"), as were the presses before it. What the owner saw was the workspot from step 8 going on. Retest: press **Stop the walk** after step 8, or wait for its last line |
| 10 | Passed: a plain person spawned with no workspot played `stand` and `crossed` through a bare device at his feet (`PlayInDeviceSimple` answers null; in the workspot after 200 ms), and the stop took him out and removed the device. **A brief T pose before each clip change** (the owner's later note); unverified whether only at a clip's first play, as in #46's runs, or at every jump |
| 11 | Partly passed: the hold stops the game's people (an `outcast__wa_default_05` woman, then an `outcast__ma__ow__follower_03` man) at once and the device's workspot reads as running on them (176 to 214 ms), but they only stand: neither crossed their arms on **Directed: crossed** (the owner confirmed; the cause is unverified: crowd people may animate through the crowd system and not the workspot). **Directed: stop** was not pressed for them (no log line); they were let go by **Remove everything** |
| 12 | **Passed: no crash.** The cutscene copy (`Character.TPP_Player_Cutscene_Female`) looks exactly like V: face, hair and body. So a copy of V works by record; #47's crash belonged to the photo mode puppet's route |
| 13 | The copy already wore V's outfit before **Dress the copy**: the cutscene copy takes V's clothes as well as V's look. The six preview items went on with no change to see, so dressing is not needed |
| 14 | Passed: the copy plays the clips through a device (`stand`, `crossed`, the stop) |
| 15 | **Not run on the copy**: the log shows **Walk to the target** for the walker, who was still in step 8's workspot (so `Enqueued` for 60 s again, 2.64 m to go), not **Walk the copy to the target**. Retest |
| 16 | The `No_Impostor` copy spawned as a naked body with no arms and no head: it lacks the parts the plain record has. Use `TPP_Player_Cutscene_Female`/`_Male` |

**9b, run again the same day:** the move did not hold. Out of the workspot after 2763 ms (fast exit), `world.move` answered true, but 0.3 s later he was still 1.00 m from the aim with yaw -17 (aimed 73); back in the workspot 242 ms later, and 2 s on still 1.00 m off. The owner saw him stop, a T pose, a turn, and the workspot again in the same place (the turn is likely the workspot's own entry, unverified). So `world.move` does not move a spawned person even out of the workspot (unverified why: the hold command, or the move landing before the exit finished). Next to try: the game's teleport after the stop, and a longer wait before the move.

**15, run again the same day:** the copy goes to the pin but slides, with no steps. The command ran (`Executing` at once, `Success` after 7.0 s, 9.21 m at about 1.4 m/s, stopped 0.00 m from the pin, first step 333 ms), so the copy's AI moves it; what it lacks is walking animation. Likely its animated component carries only the sets a cutscene needs, with no locomotion (unverified: compare `player_wa_tpp_cutscene.ent`'s animation sets with a citizen's through REDbridge).

**17, the same day** (reported by the owner on 2026-12-01): **passed**. **Remove everything** removed every spawn and the pin, and the game's person from step 11 went back to their day. Every step of the SC1 test now has a result.

**SC1 is done** (the owner's call on 2026-12-01, EDGEdir agreeing): the spike answered each of its questions. What is left are new items, in EDGEdir's order of need: (1) a move that holds on a spawned person (the game's teleport after the stop, a longer wait), which blocks EDGEdirector's Adjust; (2) the blend and the brief T pose at a workspot's start and at a clip change (#46c); (3) a copy of V that walks, only if the copy is chosen over the real V for scenes; (4) whether the game's crowd people can be directed at all.

What it settles: a copy of V for scenes is the cutscene record, spawned plain, with no dressing; a directed person needs no workspot of their own, though clip changes show a T pose; a walk needs the workspot stopped first. Left: the copy's walk slides (its animation sets), `world.move` between workspots, and whether the game's crowd people can be directed at all. The brief T pose at each workspot start and clip change is #46c's research (the blend at a jump); the owner expects directors to chain workspots often, so it matters for EDGEdir.

**Why the copy slides** (read with REDbridge on 2026-11-30): the copy's `root` animated component (`player_wa_tpp_cutscene.ent`, component 12) runs `base\gameplay\anim_graphs\player_paperdoll.animgraph`, the inventory paperdoll's graph, with four vehicle sets (driver and passengers); its other animation setups add only UI and photo sets. A citizen's `root` (`citizen__biker_wa.ent`) runs `humanoid.animgraph` with 38 sets, locomotion among them (`generic_average_female_locomotion.anims`, crowd and exploration sets). So the copy's AI moves it, but nothing in its graph steps. A copy that walks needs an entity file of REDnode's own: the cutscene copy with its `root` on `humanoid.animgraph` and a citizen's locomotion sets, written into an archive as `world.writeWorkspot` writes workspots (not built; unverified that the character customization still dresses it as V on that graph).

## A move that holds (#50): spike

The first of the items SC1 left, and the one that blocks EDGEdirector's Adjust: moving a spawned person so the move holds. The owner agreed on 2026-12-04 to build it next (their reply on EDGEweb's Overnight Results page). SC1's 9b showed `world.move` (Codeware's `SetWorldTransform`) answering true and moving nothing, even just out of the workspot.

Built as section 6 of the **Scene spike** (0.2.0, `packages/overlay/apps/scene-spike`, api and world only, runs on REDnode 0.73.1 or later, no REDnode change). Each button stops the workspot when one runs, waits a chosen time more, cancels the hold command (a switch), moves the walker a step aside with a quarter turn, reads where he is 0.3 s later, plays the workspot again (a switch) and reads it again 2 s later. The log line ends **HELD** when he is within 0.3 m and 15 degrees of the aim, else **did not hold**.

| Route | What it calls |
|---|---|
| The AI's teleport | `AITeleportCommand { position, rotation, doNavTest: false }` sent through the person's AI component, as quests move people (the game's `TeleportCommandHandler`). New: not tried in SC1 |
| The game's teleport | `TeleportationFacility.Teleport`, now after the stop and the wait (SC1 tried it only during a workspot) |
| world.move | As in 9b, after the longer wait and with the hold cancelled |
| Respawn there | The fallback: remove the walker and spawn him again at the aim with the same record, workspot and hold |

Checked against a stand-in `rednode` (scratchpad `hold/check.mjs`, 8 checks: each route runs, logs no failure, and judges HELD from the stand-in's place and facing). Nothing is checked in the game yet.

What it decides: the route that holds becomes `world.move` for a person (or a new call beside it), and EDGEdirector's Adjust uses it. If only the respawn holds, a person's move is a respawn, and its cost (time in and out of the world, any flash) decides whether Adjust can drag or only drop.

### A move that holds: test

Needs REDnode 0.73.1 or later and Scene spike 0.2.0 in the game's apps folder. Turn on the spike in the launcher (F10) with its **bridge** and **archives** permissions allowed, and load a save outdoors on open ground.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **Write the workspots**, then **Spawn the walker**, then **Play the workspot here** | A man stands 3 m in front of V |
| 2 | In section 6, leave **Wait after the stop** at 1 s and both switches on. Press **The AI's teleport**. Wait for the line that ends with "Say whether" (about 4 to 6 s) | He leaves the workspot, ends a step to the side turned a quarter, and stands again. Say whether he moved, whether he stayed there, and whether there was a T pose, a slide or a pause. The log line says HELD or did not hold |
| 3 | Press **The game's teleport** (press **Play the workspot here** first if he is not standing in the workspot) | As step 2 |
| 4 | **Play the workspot here**, then **world.move** | As step 2 |
| 5 | **Play the workspot here**, then **Respawn there** | He goes and comes back a step aside. Say whether you saw him vanish, and for how long |
| 6 | For the first route that held, run it again with **Wait after the stop** set to None | Whether it still holds without the wait |
| 7 | For the same route, switch **Cancel the hold first** off and run it again | Whether the hold command undoes the move |
| 8 | Press **Remove everything** | The walker and his device are gone |

Report which routes said HELD, and anything seen on screen. Claude reads the log lines from `red4ext/logs/rednode-mods.log`.

### A move that holds: results (2026-12-06, dev PC, REDnode 0.87.1, Scene spike 0.2.0)

**Passed: the AI's own teleport holds, with no wait and with the hold kept.** Every move aimed 1 m aside with a quarter turn; the log reads the walker 0.3 s after the move and 2 s after the workspot plays again.

| Step | Route, settings | Log | Seen |
|---|---|---|---|
| 2 | The AI's teleport, wait 1 s, hold cancelled | **HELD**: `AITeleportCommand` Success after 182 ms; 0.00 m and 0° off; in the workspot again after 217 ms, still there 2 s later | He moved aside and turned, a brief T pose as the workspot started again |
| 3 | The game's teleport, wait 1 s | did not hold: 1.00 m and 90° off, at 0.3 s and 2 s later | Not reported |
| 4 | world.move, wait 1 s (run twice) | did not hold: 1.00 m and 90° off; `world.move` answered true | He turned round where he stood, a brief T pose, turned back and played the workspot: the move reaches the body for a moment and the game puts it back within 0.3 s |
| 5 | Respawn there, wait 1 s | **HELD**: back in the world after 695 ms, 0.00 m and 0° off | He moved and played the workspot |
| 6 | The AI's teleport, no wait | **HELD**: Success after 185 ms, 0.00 m and 0° off | As step 2 |
| 7 | The AI's teleport, no wait, hold kept | **HELD**: Success after 175 ms, 0.00 m and 0° off; the hold command did not undo the move | As step 2 |
| 8 | Remove everything | 1 removed | |

What it decides:
- A person's move is `AITeleportCommand { position, rotation, doNavTest: false }` through their AI component, right after the workspot stops: no wait, no cancel of the hold. Leaving the workspot (about 0.7 to 4 s with the fast exit, varying) is most of the time; the teleport itself answers in under 200 ms.
- `TeleportationFacility.Teleport` and Codeware's `SetWorldTransform` do not move a spawned person held by the AI.
- The respawn holds too, at about 0.7 s out of the world: kept as the fallback.
- The brief T pose when the workspot starts again is #46c (the blend at a workspot's start), not the move.

Next: `world.move` on a person (spawned with `npc`) sends the AI's teleport and, when the person plays a written workspot, stops it and plays it again at the new place. Agreed with the owner the same day and built in REDnode 0.88.0 (below).

### world.move on a person: built (REDnode 0.88.0)

| Part | What it does |
|---|---|
| `world.move` in `packages/rednode/src/world.ts` | For a person this package spawned (a `Character.` record, or `npc`), `movePerson`: leaves a running workspot with the fast exit (waits up to 10 s, then the game's own stop), sends `AITeleportCommand { position, rotation, doNavTest: false }` through the AI component and waits for its state (3 s), falls back to the plain move (Codeware's `SetWorldTransform`) if the command fails, keeps the new place for respawns, and plays the workspot again, jumping to the entry `world.jumpWorkspot` last gave. The hold command is left alone (the test: it does not undo the move). Props and other entities move as before |
| Moves during a move | One move at a time per person: a call made while one runs replaces its place and gets the same answer, so a drag's last place wins and the workspot is left and played once |
| Scene spike 0.2.1 | **world.move as it is (0.88.0)** in section 6: one `world.move` call, no stop or play by the spike |

Stand-in check: scratchpad `mv50/check.mjs` (24: the teleport's place and yaw, no plain move for a person, the order exit, teleport, play, back on the jumped entry, three moves during a move giving one exit and one play with the last place, the fallback, a prop's plain move, a person gone). The spike's own check (`hold/check.mjs`, 8) still passes.

### world.move on a person: test

Needs REDnode 0.88.0 and Scene spike 0.2.1. Turn on the spike in the launcher (F10) with its **bridge** and **archives** permissions allowed, and load a save outdoors on open ground.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **Write the workspots**, then **Spawn the walker**, then **Play the workspot here** | A man stands 3 m in front of V |
| 2 | Press **crossed** (the walker's row in section 2) | He crosses his arms |
| 3 | Press **world.move as it is (0.88.0)** (section 6) | He leaves the workspot, moves a step aside turned a quarter, and crosses his arms again there. The log line says HELD. Say whether there was a T pose, a slide or a pause |
| 4 | Press **stand**, then **world.move as it is (0.88.0)** again | As step 3, standing with his arms at his sides at the end |
| 5 | Press **world.move as it is (0.88.0)** once more, right away | As step 4 |
| 6 | Press **Remove everything** | The walker and his device are gone |

### world.move on a person: results

Run by the owner on 2026-12-07 on the dev PC (REDnode 0.88.0, Scene spike 0.2.1), then run again. **Passed.**

| Step | Result |
|---|---|
| 1 to 3 | As written. Each move: HELD, 0.00 m from the aim, turned as aimed, in the workspot again, the pose before the move played again (crossed) |
| 4 | Moved and held, but he waved hello instead of standing. Not the move: see below |
| 5, 6 | As written |

The log (`rednode-mods.log`, 15:33 to 15:34): the moves held in 6343, 1511 and 2027 ms (the first longer: a second press while it ran, and the stop from crossed). The stand press jumped (`Walker: stand: jumped`) before step 4's move.

**The wave** came from a mod, not from REDnode: `AnimProbeD.archive` in the game's `archive\pc\mod` (2026-12-02, from the owner's animation work with REDcode) replaces the game's `generic_male_average__stand__2h_on_sides__01.anims`, and its `stand__2h_on_sides__01` is a hello. The base game's set has no wave (read with REDbridge). Every "stand" in the spike, **Play the workspot here** too, plays it while that archive is in. Remove or turn off the probe for a plain stand.

## Scene format 3 read (#51 step 1; 0.74.0)

EDGEbuilder writes scene format 3 for a scene that changes the game's own world: format 2's objects, unchanged, plus a `worldEdits` list (its [scene format](https://edgemodders.github.io/EDGEbuilder/scene.html#format-3-draft-world-edits), a draft until EDGEbuilder pins it). REDnode's reader refused format 3 before (`scene format 3 is newer than REDnode reads (1 and 2)`). Built on 2026-11-25 in REDnode 0.74.0, step 1 of #51 as asked:

| Part | What it does |
|---|---|
| `readScene` in `packages/rednode/src/scene.ts` | Takes formats 1 to 3; format 4 or later is refused with `(1 to 3)`. A format 3 file's objects load as format 2's, with `kinds` and `skip` as before |
| `notes` | The world edits are not applied. One note counts them by action, such as `2 world edits not applied (removals of the game's own objects)` or `3 world edits not applied (2 removals of the game's own objects, 1 door state)`; an action REDnode does not know is named in quotes. No note when the list is empty or missing |
| Where | `world.load`, the MCP tool `world_load`, and anything else using the shared reader (the host imports the package's `scene.js`) |

Step 2 (hide each `remove` edit through the world node registry, show it again at `world.unload` and when the package stops) waits for N2, the registry in full, in the agreed order. Plain Node check: scratchpad `w51/check.mjs` (9).

### Scene format 3: test

With a save loaded, nothing else needed; Claude drives it through MCP. The file is `w51.scene.json` (a cardboard box and two `remove` edits naming made-up nodes), written beside V first.

| Step | Do | Expect |
|---|---|---|
| 1 | Claude calls `world_load` with the file | One box near V; the answer's `notes` say `2 world edits not applied (removals of the game's own objects)`; no error |
| 2 | Claude calls `world_load` with the same file edited to `"format": 4` | Refused: `scene format 4 is newer than REDnode reads (1 to 3)` |
| 3 | Claude removes the box (`world_remove`, or the scene unloaded) | The box is gone |

**Passed in game on 2026-11-26** on the dev PC (REDnode 0.75.0, all three steps, Claude driving MCP; docs/testing.md has the answers). Step 2 of #51 (applying the removals) waits for N2.

## Bones (#62; 0.76.0, 0.76.1)

REDcode's [#62](https://github.com/Edgemodders/REDnode/issues/62) asks for the live skeleton of a person in the running game, deformation helpers included, to check REDcode's run of a body's deformation graph (`man_base_deformations.animgraph`) against the game's. Game 2.5 has no script call that reads bones: `entAnimatedComponent` has no functions, and `FunctionalTestsGameSystem.GetBoneWorldTransform` is a stub in the retail game that always answers false. Built on 2026-11-26 in REDnode 0.76.0 from a static reading of 2.5's exe.

### Bones: the static reading

A slot bound to a bone (`entSlotComponent.GetSlotTransform`, whose native is at `+0xca2200`) asks the entity's animated component for the bone's model-space transform through one function, "the model read" (`+0xbf1ec4`: `QsTransform* (component, out, {meta rig index, bone name})`). It:

| Step | What the code does | 2.5's offsets |
|---|---|---|
| The animated object | The component's cache, else the game's lookup (`+0x286a3c`, from a registry the component names) | component +0x178, registry +0x168 |
| The meta rig | The object's meta rig: bone names and parent indices (the SDK's `anim::MetaRig`) | object +0x08; names +0x20, parents +0x10 |
| The model transform | Walks the bone's parents, multiplying each bone's local transform | |
| A bone's local transform ("the local read", `+0xbf1f78`) | Walks a list of pose parts in the object; the first part whose own bone names hold the bone gives it from its pose buffer. A bone no part holds is the identity | list +0x60, part +0x40, next +0x08, part names +0xD8 |
| The pose buffer ("the buffer read", `+0x1b462c`) | One of two buffers of QsTransforms, chosen by comparing their counts | +0x48 (count +0x5C) when they differ, +0xB8 (count +0xC4) when equal |

A person's helpers are in their own animated component: `man_base_deformations.ent` has one `entAnimatedComponent` named `deformations`, on `man_base_deformations.rig` with `man_base_deformations.animgraph`. So `world.bones` reads every animated component of the entity, each on its own meta rig.

**Corrected after the first run (0.76.0).** The "pose parts" above are the object's rigs, `animRig` resources: names at +0xD8 are the rig's `boneMetaNames`, +0x48 its `referencePoseLS` and +0xB8 its `aPoseLS` (the SDK's `anim::Rig`). So the model read answers the bind pose; 0.76.0 read the A-pose as if it were the live one, the same in every read. The live pose is read by another function on the slot path, `+0x32aa4c` (component, bone, out world transform), which calls "the live read" `+0x32b1e8` (animated object, bone, out): the object's current pose is at +0x18, and its first field is an array of model-space QsTransforms in meta rig order (bones outside the meta rig are in a list at +0x38, count +0x44, 64 bytes each: name, then the transform at +0x10). The world transform is that times the component's own (+0xE0 place, +0xF0 rotation). Every animated component of a person (`root`, `face_rig`, `deformations`) names the same animated object, whose meta rig holds all their bones: 512 on the paramedic, from rigs of 71 (the body), 344 and 181 (the deformation rig: the body's 71 and 110 helpers).

### Bones: build

| Part | What it does |
|---|---|
| `native/src/overlay/bones.hpp` | The patterns and instruction forms. The model read is found by one byte pattern, which must match once in the game's code; every offset above comes from its code and the two functions it calls, checked instruction by instruction. The local read as REDnode's own memory read, and a QsTransform product for the test. Unit test `native/tests/bones_test.cpp`: made-up code and pose parts, and with `REDNODE_GAME_EXE` set, the real exe (it finds every 2.5 offset above) |
| `native/src/overlay/bones.cpp` | The read, on the game thread: the object, its meta rig, its live pose and its rigs checked with VirtualQuery first (the game's crash handler takes a fault before `__try` does). 0.76.1: `model` is the live pose copied at once, `local` is worked out from it (parent⁻¹ × child), `bind` (asked for) the bone's own rig's A-pose, else its reference pose, relative to its parent. The live read is found by its own pattern, unique in 2.5's exe. Logs `Bones: live read +0x...` with every offset once a session |
| `world.bones` in `reflect.cpp` | The entity by reference or id, its animated components through Codeware's `GetComponents`, each one's name and rig, then the read. Components that share an animated object are read once; the others answer `sameAs`. Options `components`, `bones` (names), `space` (`local`, `model`, `both`), `bind` |
| `world.bones(entity, options)` in `packages/rednode/src/world.ts` | Answers `{ components: [{ name, rig, object, lod, rigs: [{ bones, path }], count, bones: [{ index, name, parent, rig, model, local, bind }] } or { name, rig, sameAs }], ms, at }`; a transform is `{ t: [x,y,z], r: [x,y,z,w], s: [x,y,z] }` |
| MCP `world_bones` | The same read for assistants, by entity id, read only (no ask) |
| **Bones test** (`packages/overlay/apps/bones-test` 0.2.0) | Spawns the Trauma Team paramedic (male average, `man_base.rig`) 2.5 m in front of V playing `generic__stand_ground_arms_crossed__stand_around__02.workspot`, then Read, Read 4 (a second apart), Read the nearest person and Remove. Each read is saved in full (model, local and bind) as `bones-<n>.json` in its data folder with the workspot and the seconds since it started. The log gives how far the pose moved since the last read, the left hand's place, and a helper's live and bind places |

Unverified until the retest: that the live pose follows the animation (its bones move between reads and the arms are crossed in it), that the helpers' live transforms are the deformation graph's output, and whether the read stays near 300 ms on the game thread (0.76.0 read the same object three times). The clip's time is the seconds since the workspot started, not the animation's own time, which REDnode does not read. The pose is the last one the game's animation wrote; the read runs on the game thread and may meet an animation job writing (unverified).

### Bones test

With a save loaded in an open place, the Bones test switched on in the launcher (it needs no permission switches), and Codeware installed.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **Spawn** | The paramedic stands 2.5 m in front of V and crosses the arms within a few seconds; the log says `workspot started` |
| 2 | Press **Read** | A line per component: `root (man_base.rig)` and `deformations (man_base_deformations.rig)`, each with its bone count, pose parts, how many bones no part holds, its level of detail, and `model vs parent x local` a fraction of a millimetre at worst; `bones-1.json` written. The plugin log has one `Bones: model read +0xbf1ec4 ...` line |
| 3 | Press **Read 4** | Four lines a second apart; the helper `l_chest_front_B_top_out_JNT`'s local place shows on the deformations line |
| 4 | Walk about 40 m away, keeping the paramedic in sight, and press **Read** | It still reads; note whether the level of detail numbers change |
| 5 | Walk up to anyone in the street and press **Read the nearest person** | Their components with rig and bone count, or an error that says why |
| 6 | Claude calls MCP `world_bones` with the paramedic's id and `space: "both"` | The same shape as the app's reads |
| 7 | Press **Remove** | The paramedic is gone |

The files go to REDcode for its check; the plugin log, `rednode-mods.log` and the files are read after the run.

### Bones test: first run (0.76.0)

On 2026-11-26 on the dev PC, by the owner, Bones test 0.1.0. Steps 1 to 5 ran; step 6 could not, since this session's tool list was read before the deploy (`world_bones` was not in it).

| Step | Result |
|---|---|
| 1 | The paramedic spawned (`11120272`) and the workspot started |
| 2 to 3 | Seven reads, 300 to 360 ms each. `face_rig` (rig `0xD2A7FDDB49ED3AFE`), `root` (`man_base.rig`) and `deformations` (`man_base_deformations.rig`) each answered the same object: 512 bones, rigs of 71, 344 and 181 bones, none in no rig; `root` from the component's cache, the other two through the game's lookup |
| 4 | At 28 to 30 m the level of detail read 4/3, against 0/4 at 1.5 m: the fields follow the distance |
| 5 | Not read from the log |
| Found | Every read gave the same transforms to four decimals, near and far, with the elbow helpers 36 cm out from the body: the bind pose, not the live one. The static reading was corrected (above) and the live read built in 0.76.1 |

### Bones test: retest (0.76.1)

On 2026-11-26 on the dev PC, by the owner, Bones test 0.2.0. Every step passed: steps 1 to 4 and 6 in the app, step 5 the same night from a new Claude Code session (the two sessions running at the deploy had read their tool lists before it, so neither had `world_bones`). **#62 is done.**

| Step | Result |
|---|---|
| 1 | The paramedic spawned (`11120245`) and crossed the arms |
| 2 | Four reads, 157 ms (the first) then 68 to 71 ms. `face_rig`, read first, answered the skeleton; `root` and `deformations` said `same skeleton as face_rig`. 512 bones; rigs `man_base.rig` 71, the face rig (`0xD2A7FDDB49ED3AFE`) 344, `man_base_deformations.rig` 181; none in no rig. The pose moved between reads (up to 181 mm at the head tip); LeftHand at about [0.05, 0.14, 1.33], in front of the chest: the arms crossed. The helper `l_chest_front_B_top_out_JNT`'s live local differed from its bind pose |
| 3 | At 20 m the level of detail read 3/2, and the helper's live local was exactly its bind pose: past some distance the deformation graph does not run, and the helpers keep their bind pose. Sample close |
| 4 | A street person (`0xBF7667454C2B918E` face rig): the same shape, 512 bones on the same three rig sizes, 69.8 ms |
| 5 | A new Claude Code session called `world_near` (radius 10) and `world_bones` with `space: "both"`, `bind: true` on the nearest person (`10542429`, `outcast__wa_homeless_02`, 3.8 m): 69.8 ms. `face_rig` answered the skeleton (lod 1/4 at 5.0 m, 512 bones with unique names and indices 0 to 511, every parent a bone in the list, only `Root` without one, rigs of 71, 344 and 181, every bone with `model`, `local` and `bind`); `root` and `deformations` said `sameAs: "face_rig"`. 186,608 characters of compact JSON (about 364 a bone). A bone's `rig` is the first rig holding its name, so the deformation rig's copies of the 71 body bones count on the body rig: 71, 335 and 106 |
| 6 | The paramedic removed |

REDcode compared reads 1 to 4 with its own run of `man_base_deformations.animgraph` on the game's 71 body bones: 116 helpers at a median 1.6 mm and 0.01°, all 16 twist helpers exact, curves, points and set-transforms within 2 mm; left for REDcode: one wrist helper (4.3 cm) and the elbow and thumb bulges (up to 3 cm). A read of about 70 ms holds the game thread: checking the rigs once a session, not at every read, would cut it (later).

## Places by name (#63; 0.82.0)

EDGEmobile's request of 2026-11-29: every game function taking a `NodeRef` refused one, so V could not be sent to a place a quest file names, and a far place had no position at all. Built on 2026-11-30 while the owner was away from the dev PC.

### #63: what the running game said

Probed on the dev PC (game 2.5) before building:

| Question | Answer |
|---|---|
| How does the game hash a node reference? | As RED4ext's SDK does (`NodeRef(const char*)`: FNV-1a 64 without `#` and `;` segments). Codeware's `CreateNodeRef("#sq026_tr_judys_apartment")` printed back the same name as `HashToNodeRef("4637533893598725295")`, the SDK's hash. EDGEmobile's try hashed the `#` too, so it missed |
| How does the journal hash a path? | Murmur3 (32-bit) of the path with the seed `0x5EEDBA5E`: it gives 2482429015 for `points_of_interest/safehouses/judys_apartment` (the game's `GetEntryHash` answered -1812538281, the same number signed) and 866294763 for the q004 objective EDGEmobile used. So a journal path needs no game call |
| Does `GetEntryByString` need the entry's class? | It needs one: `""` answers null, the base class `gameJournalEntry` finds any entry |
| What do the cooked pin files hold? | `03_night_city.mappins`: 5,184 journal hashes with a position (no node). `03_night_city.poimappins`: points of interest with a position and `entityID`, the world node's global hash (713 of them). Phantom Liberty's archive holds the current copies; there are no others |

### #63: build

| Part | Where |
|---|---|
| A `NodeRef` from JSON: a name (`"#…"`, `"$/…"`) hashed as above, or the hash as a string | `FromJson` in `native/src/overlay/reflect.cpp` |
| The pin files read once through REDbridge (`cr2w.toJson`), the journal hash, lookups by journal path and by node | `packages/overlay/mappins.js` (in package-host.mjs's list) |
| `findPlace`: a node reference through the game's `ResolveNodeRef` (context the global root) and `GetNodeTransform` while it is streamed in, else a point of interest's pin; a journal path through the pins, the game's own place winning when its node is loaded. `teleportToPlace`: V 0.3 m above it, facing as the node faces or as before | `main.js`, host ops `world.place` and `player.teleportTo` |
| `world.place({ nodeRef } \| { journal })`, `game.player.teleport({ journal })` | `packages/rednode/src/world.ts`, `game.ts` |
| MCP `world_place` (read only), `game_teleport` with `journal` | `packages/overlay/mcp.js` |

Checked outside the game: scratchpad `n63/check.cjs` (13 checks against the real pin files, exported with REDcode, through a stand-in REDbridge). Unverified: whether `ResolveNodeRef` resolves a `#name` alias the way quests do, and whether `GetNodeTransform` finds a node that is not streamed in (EDGEmobile saw it answer false from across the city).

### #63 test

On the dev PC, REDnode 0.82.0 deployed, REDbridge installed (Get REDbridge in the Mod Manager). Claude drives steps 1 to 5 through MCP while the owner plays; steps 6 and 7 are typed in REDnode's Console.

1. Load a save with V away from Japantown (Judy's apartment is at about -895, 1860). Claude calls `world_place` with `journal: "points_of_interest/safehouses/judys_apartment"`. Expect: about (-895.13, 1859.91, 43.12), `from: "map pins"`, `loaded: false`, `node: "15490548877727168824"`.
2. Claude calls `world_place` with `nodeRef: "#sq026_tr_judys_apartment"`. Record the answer: a place, or null (the alias may resolve only near it).
3. Claude calls `game_teleport` with the same `journal` (the player is asked first). Expect: V stands in Judy's apartment.
4. Claude calls `world_place` with the `journal` again. Expect: `from: "game"`, `loaded: true`, within a metre of step 1's place, with a `yaw`.
5. Claude calls `world_place` with `nodeRef: "#sq026_tr_judys_apartment"` again, now near it. Record the answer.
6. In the Console: `await api.IsNodeRefDefined("#sq026_tr_judys_apartment")`. Expect `true` (before 0.82.0 the call was refused).
7. In the Console: `await world.place({ journal: "quests/main_quest/prologue/q004_braindance/evelyn/use_editor/editor" })`. Expect about (-1165.30, 1578.28, 19.81) from the map pins. Then `await game.player.teleport({ journal: "points_of_interest/safehouses/judys_apartment" })` from somewhere else: V goes back to Judy's apartment.

**First run**, 2026-12-01, Windows laptop, REDnode 0.83.0, steps 1 to 5 by a Claude Code session on the laptop: **failed at step 4**.

| Step | Result |
|---|---|
| 1 | **Pass**: (-895.13, 1859.91, 43.12), `from: "map pins"`, `loaded: false`, node `15490548877727168824` |
| 2 | `null` (the alias does not resolve from the global root) |
| 3 | **Pass**: `moved: true`, V in Judy's apartment |
| 4 | **Fail**: the same answer as step 1, `from: "map pins"`, no yaw. Cause: `GetNodeTransform`'s transform is an out parameter and REDnode did not ask for it (`{"$out": true}`), so the game's place was never read; REDnode 0.83.2 asks for it |
| 5 | `null` again, near it |
| 6 | **Pass**, `true`, after about 15 s with nothing in the Console to say it was still running (the cause not found: a NodeRef from a string is only a hash). REDnode 0.83.1 shows a Running… line in the Console |
| 7 | **Pass** |

**Retest of steps 4 and 5**, 2026-12-01, the laptop, REDnode 0.83.2 (from a save with V in Judy's apartment): **pass**. The teleport and `world_place` by the journal gave `from: "game"`, `loaded: true`, the same place as the pin, yaw -100. The node reference `#sq026_tr_judys_apartment` gave a place for the first time: node `16240832086154343775` at (-906.51, 1867.97, 42.25), about 14 m from the journal's node, `from: "game"`. Its null before had the same cause as step 4: the alias resolved, but its place was never read. Both nodes give yaw -99.999988, read from each node's own transform; most likely both are set square to the apartment's walls (unverified). **The #63 test is done.**

## A person speaks a line (#69): spike

EDGEdirector's request of 2026-12-08, put first by the owner the same day: can a person REDnode spawned say one of the game's own lines, voice and lips, while the body plays a written workspot, and while they walk? It is step 8 of REDcode's The Speaking Scene, from a REDnode package. The spike is built; it waits for game 2.51's frameworks (RED4ext 1.31.1 does not start on 2.51), then for its run.

### #69: what the game offers (static reading, 2026-12-08)

From the game API reference (`gameapi/2.5/rtti.json`), the decompiled scripts and REDcode's [NPC faces](https://edgemodders.github.io/REDcode/research/faces.html) research:

| Piece | What it is | For the spike |
|---|---|---|
| `gameaudioeventsDialogLine` | An event with `data: audioDialogLineEventData`: `stringId` (CRUID), `context`, `expression`, `isPlayer`, `isRewind`, `isHolocall`, `customVoEvent`, `seekTime`, `playbackSpeedParameter` | Step 1: queued on the person by `QueueEvent`. Whether it moves the lips is the question (unverified) |
| `gameaudioeventsStopDialogLine` | `stringId`, `fadeOut` | Step 5: stop part way |
| `GameObject.PlayVoiceOver(self, voName, ctx, ...)` | A bark from the person's voice set. REDcode's LS1 (2026-11-20) saw a spawned woman speak one with her lips moving | The control: lips on this person, here in a workspot |
| `entGameplayVOEvent`, `entTriggerVOEvent` | Gameplay voice by context or trigger name, not by line | Not used: no way to name a line |
| `animAnimEvent_WorkspotPlayFacialAnim` (`facialAnimName`) | A facial clip played by name from an event inside a body clip | Needs an `.anims` with events of ours: not this round |
| `entAnimationControllerComponent` | `ApplyFeature`, `SetInput*`, `PushEvent`, `PreloadAnimations`; no call that plays a clip | No script call plays a lip sync clip on a face by name |
| A line's lip sync clip | `f_<string id in hex>` in the speaker's `.anims` per scene, found through the language's `.lipmap` by scene and voice tag | A line sent with no scene may find no clip: the spike will say |

So the issue's step 2 (a line's lip sync clip on the face by name, apart from the body) has no script route; if step 1 gives the voice without the lips, a second round drives the face through REDcode's LS1 archive (the face graph's inputs, set through an anim feature) from the clip's curves.

Line used: Angie's "There you are." (`0x2CE9C077837E0000`, decimal 3236329426782126080, 1.63 s) from `mq306_04b_angie_meeting`, and her eight other lines there, spoken by Angie herself (`Character.mq306_angie`), so the voice tag matches the clip set (`...\mq306_04b_angie_meeting\angelica_whelan.anims`, on the young woman's head rig). The workspot: the women's arms-crossed idle and a gesture from `generic_female_average__stand__arms_crossed_front__01.anims`.

### #69: built

| Part | What |
|---|---|
| Sample **Speak spike** (`packages/overlay/apps/speak-spike` 0.1.1) | `api` and `world` only, no REDnode change; needs REDnode 0.88.0. Not in the player zip |
| Stand-in check | Scratchpad `s69/stand/check.mjs`, 18 checks (every button, the event's fields, the CRUID as a decimal string, the walk's place) |

Found on the way: on 2026-12-08 every REDbridge started before game 2.51 rewrote the archives read wrong files ("is not a CR2W file", "Unpacked size 0"); a REDbridge started after the update read them right (REDbridge 0.23.0, 592,108 files). Restart VS Code, or the tool that runs a bridge, after a game update.

### #69: test

Needs game 2.51 support in RED4ext, redscript and Codeware, REDnode on 2.51, and Speak spike 0.1.1 with its **bridge** and **archives** permissions allowed. Load a save outdoors, somewhere quiet. Sound on.

| Step | Do | Expect |
|---|---|---|
| 1 | Press **Write and swap**, **Spawn Angie**, then **Play** | Angie stands 2.5 m in front of V, arms crossed |
| 2 | Press **Bark "greeting" (control)** | Look: does she speak with her lips moving? |
| 3 | Press **Say the line** | Look: do you hear "There you are." from her, with her lips moving? Say too whether subtitles show |
| 4 | If step 3 was silent: set **Voice-over context** to `Vo_Context_Community`, then `Default_Vo_Context`, pressing **Say the line** after each; then the same with **As a holocall** on | Say which, if any, speaks |
| 5 | Choose the last line (9.67 s) and press **Say it, jump at 0.5 s** | Look: do the voice and the lips go on through the change to the gesture? |
| 6 | Press **Walk 4 m, say it on the way** | Look: does she speak, lips moving, while she walks? Then press **Play** |
| 7 | Press **Say the line** and walk round her, then away 10 m | Look: does the voice come from her and fade with distance? |
| 8 | With the last line, press **Say it, stop at 1 s**, then **Say it from 1 s** | Look: is the line cut at about 1 s, and does the second start part way in? |
| 9 | Watch steps 3 and 5 again closely | Say how late the lips are against the voice: none seen, a little, or clearly late |
| 10 | Press **Remove Angie** | She is gone |

### #69 test: first run (2026-12-11, dev PC, game 2.51)

REDnode 0.92.1 with REDswap 1.1.0, beside the owner's 2.51 fork frameworks; Speak spike 0.1.0, then 0.1.1. Every step ran; the owner watched and listened, Claude read the calls and logs.

| Step | What happened |
|---|---|
| 1 | 0.1.0: Angie did a quick T pose at **Play**, then stood in her own idle, not arms crossed, while the game called her in the workspot (`IsActorInWorkspot` true, `isActive` false). The game's own arms-crossed workspot played on a second Angie spawned by MCP, so the fault was ours: 0.1.0 wrote her workspot with `writeWorkspot`'s default rig, the male `man_base.rig`, and a woman's clips play only on the female rig. **0.1.1 passes `woman_base.rig`, and she crossed her arms** |
| 2 | The bark control said nothing: Angie's record has no voice tag (`Character.mq306_angie.voiceTag` is None), so she has no voice set for barks like `greeting`. A fault of the spike's design, not of REDnode; a control needs a person with a voice set |
| 3 | **Her own line plays**: "There you are.", queued as the game's dialog line event by its string id. **No lip sync and no subtitles**; a close look confirmed her face stays still |
| 4 | Skipped (step 3 was not silent) |
| 5 | The voice carries on through the jump to the gesture |
| 6 | She walks and talks; her lips could not be seen (she faced away) |
| 7 | The voice comes from her and fades with distance |
| 8 | The stop cuts the line at about 1 s; **the start at 1 s plays from the beginning** (the event's `seekTime` is ignored) |
| 9 | Not answerable: no lip sync |
| 10 | Removed |

No faults (the three swaps of the written workspot, 0 faults each); the game quit cleanly.

**What it answers for #69:** a spawned person can say one of the game's own voiced lines, positioned in the world, while she plays a written workspot, through a clip change and while she walks, and it can be stopped part way. Lip sync and subtitles do not come with the dialog line event, and a start part way in does not work through it. The lips need the face's own clip played apart from the body (the spike's notes: no script call found; REDcode's LS1 archive and the face graph's inputs are the lead), for a second round.

### #69 round 2: the lips (Speak spike 0.2.0, built 2026-12-11)

Asked for by the owner on 2026-12-11 ("the lip speaking is a much needed behavior"): can a spawned person's lips move with one of the game's own lines? Read first, then built as four tries in one session.

| Found | Where |
|---|---|
| A game bark moved a spawned NPC's lips outside a scene (REDcode's LS1, 2026-11-20), so the game's lip sync runs on spawned people for voice set lines | REDcode docs/research/lipsync.md, "Live lip sync" |
| A scene line's lip sync is looked up through `animLipsyncMapping` by the scene's path and the actor's voice tag (`sceneEntries[].actorVoiceTags`, `animSets`); a scene gives each actor a lip sync set (`scnActorDef.lipsyncAnimSet`) and each screenplay line its clip (`maleLipsyncAnimationName`, `femaleLipsyncAnimationName`). Angie spawned outside a scene has neither a scene nor a voice tag (`Character.mq306_angie.voiceTag` is None) | the game's type dump |
| Her lip sync set (`base\localization\en-us\lipsync\ep1\quest\minor_quests\mq306\scenes\mq306_04b_angie_meeting\angelica_whelan.anims`) holds 9 clips named `f_<line id>`, additive (`AdditiveFromRefPose`) on her head rig (`h0_019_wa_c__young_skeleton.rig`) | read with REDbridge from 2.51 |
| A workspot can play a face clip: `animAnimEvent_WorkspotPlayFacialAnim(facialAnimName)` in a body clip's events. In 2.51 an animation graph node (`+0x89cb40`) takes the newest such event's name (event +0x40) into its own field (+0x120), and the next step (`+0x89cc40`) looks that name up among the node's animation sets (+0x78) and plays it. Unverified: whether a written workspot's sets reach those | static reading of 2.51 |
| Subtitles come from the UI blackboard: the subtitle controller listens on `UIGameData.ShowDialogLine` (a Variant of `array<scnDialogLineData>`: id, text, type, speaker, speakerName, duration) and hides by id on `HideDialogLine` | the game's scripts (2.31 decompiled; the 2.51 blob has the same names) |
| REDcode's LS1 drove a jaw through an anim feature into a changed face graph (about 50 ms a change) | the fallback for made lines (route A there) |

The tries, each a button in section 6 of Speak spike 0.2.0 (`api`, `world`, `tweakdb`, `kernel.bridge`; no REDnode change):

| Try | What it does |
|---|---|
| A | `tweakdb.set("Character.mq306_angie.voiceTag", "angelica_whelan")`, then spawn her again and say the line |
| B | Extracts the arms-crossed set through REDbridge, renames its idle `speak69_talk`, gives it a `WorkspotPlayFacialAnim` event at frame 0 naming the chosen line's clip, writes it as `rednode\workspots\speak_spike\speak69_face.anims` into `writeWorkspot`'s own folder (packed with it), and writes the workspot with that clip (`talk`) and her lip sync set (as a clip, `lips`, so it is in the workspot's animation setup). **B: talk** jumps to `talk` and says the line |
| C | Jumps to `lips`, her face clip as a body clip, and says the line (a long shot) |
| D | Says the line and shows its subtitle through `ShowDialogLine`, hidden after the line's length |

### #69 round 2: test

Needs REDnode 0.92.1 on game 2.51 and Speak spike 0.2.0 with **bridge** and **archives** allowed. A save outdoors, sound on, subtitles on in the game's settings. Watch her face closely for each try.

| Step | Do | Look |
|---|---|---|
| 1 | **Write and swap**, **Spawn Angie**, **Play**, then **Say the line** | As round 1: arms crossed, the voice, no lips (the control) |
| 2 | **A: give her her voice tag**, then **Spawn Angie**, **Play**, **Say the line** | Do her lips move with the voice now? |
| 3 | **B: write with the face clip**, then **Spawn Angie**, **Play**, **B: talk with the face clip** | Do her lips move with the voice? Does her body stay arms crossed? |
| 4 | **C: the face clip as a workspot clip** | What do her face and body do? |
| 5 | **D: say it with a subtitle** | Does "There you are." show as a subtitle, under her name? |
| 6 | Choose the last line (9.67 s), then **B: write with the face clip** again, **Spawn Angie**, **Play**, **B: talk with the face clip** | If step 3 moved the lips: do they follow the longer line? |
| 7 | **Remove Angie** | She is gone |

### #69 round 2: results (2026-12-11, dev PC, game 2.51)

REDnode 0.92.1, Speak spike 0.2.0, copied into the running game. The owner watched; Claude read the log.

| Step | Try | Result |
|---|---|---|
| 1 | The control | As round 1: arms crossed, the voice, no lips |
| 2 | A, the voice tag as the text `angelica_whelan` | No lips. Inconclusive: the lip sync map keys voice tags by an id (below), and that text may not be the name that turns into her id |
| 3 | B, the workspot face event | The jump reached the clip carrying `WorkspotPlayFacialAnim` naming `f_2CE9C077837E0000`, the line was queued with it, the body stayed arms crossed: **no lips** |
| 4 | C, the face clip as a body clip | A T pose, no lips: an additive head-rig clip cannot play as a body clip |
| 5 | D, the subtitle through `UIGameData.ShowDialogLine` | **The subtitle showed** (she was still in step 4's T pose) |
| 6 | B with the 9.67 s line | No lips |

Also found: **B: write with the face clip** swaps the workspot archive, and REDnode respawns the spawns that use a swapped file, so pressing **Spawn Angie** after it spawns her a second time (harmless, but the spike's note should not ask for it).

**The lip sync map, read the same day** (`base\localization\en-us.lipmap`, 3,530 entries): each entry pairs a **scene path** (a hash) with **voice tag ids** (CRUIDs) and names lip sync sets. 575 entries point at voice set sets (`...\voicesets\...`): a voice set path stands where a scene would, which is how barks get lips outside scenes. Angie has three: her two scenes (`mq306_03_expo_ripper`, `mq306_04b_angie_meeting`) and her own voice set (`ep1\quest\tertiary_characters\vsets\mq306_angelica\angelica_whelan.anims`, voice tag id `2918415133783777280`).

**What it means:** a dialog line queued outside a scene likely finds no lip sync because it carries no scene path to look under. If a static reading shows what path the voice-over system looks under for such a line (none, the speaker's voice set, or another), a mod could add one entry through ArchiveXL's `lipmaps` key mapping that path and the speaker's voice tag id to the scene's lip sync set: lips with no face graph change. Not done yet. REDcode's face graph route (LS1, LS2) stays the fallback, and subtitles are solved (D).

### #69: where lip sync comes from (static reading of 2.51, 2026-12-11)

Read after round 2, to see whether a lip sync map entry added through ArchiveXL could give a line outside a scene its lips. Helpers in the scratchpad `g251/` and `s69b/`.

| Found | Where in 2.51 |
|---|---|
| The lip sync map (`<language>.lipmap`) is loaded by a lip sync manager into a resource token at manager +0x188 (the path hash at +0x180) | `+0x2f12e00`, called from `+0x2f3ebc9` with the manager at `+0x868` of its owner |
| The lookup binary-searches the map's `scenePaths` (resource +0x48, count +0x54) for a scene path hash, takes the entry at the same index in `sceneEntries` (+0x58, 0x20 bytes each), finds the actor's voice tag id in its `actorVoiceTags`, and loads the matching lip sync set into the manager's list (+0xF0) | `+0x2f13570` |
| Its only two callers are a **scene instance's preparation**: a state machine (instance +0x1584, stages 5 and 6) that, for each of the scene's actor definitions (0x1E0 bytes each) and player actor definitions (0x100), calls the lookup with the scene's own path hash (instance +0xB8) and the actor's voice tag | `+0x2f3ef1e`, `+0x2f3ef8e` |
| The manager belongs to the scene instance (+0x868); the scene's dialog line events play the lips on the actor's face from the sets it loaded | |
| The dialog line event `gameaudioeventsDialogLine` sent to an entity is handled by three registered listeners (`+0x20da370`, a voice-over handler that names the `vo` category; `+0x240dd10`, which only sets a flag; a third through a vtable); none reaches the lip sync manager | registrations at `+0x20d7c9f`, `+0x240cad6`, `+0x2d8b8f2` |

**So:** lip sync for a spoken line is part of the scene system. A line queued as a dialog line event on a person outside a scene plays its voice and nothing else, whatever the lip sync map, the voice tag or a workspot holds. Barks get their lips through the voice set system, another path. Ways to get lips on the game's own lines, then:

| Route | How | Cost |
|---|---|---|
| **A scene of our own** | A small `.scene` with the person as its actor and the line as a dialog line node (the scene loads the lip sync and shows the subtitle itself), in a quest phase added through ArchiveXL that starts when REDnode sets a fact (`game_facts_set`). Whether a scene can take a person REDnode spawned as its actor (`findActorInWorldParams`, by tag or reference) is the open question; a scene can also spawn its own actor | EDGEquest's ground (it writes scenes and phases); a spike first |
| **The face graph** (REDcode's LS1, LS2) | The line's own lip curves, sampled from its clip, driven into a changed face graph through anim features | Proven to move a jaw; heavy (a changed graph per head type, about 50 ms a change from Node) |
| Barks | Only the lines a voice set has | Not for chosen lines |

Subtitles need no scene: round 2's D shows them through `UIGameData.ShowDialogLine`.

### #69 round 3: a scene spike (plan, 2026-12-11)

Chosen by the owner on 2026-12-11: lips through a scene of our own, the face graph route kept for later. A scene loads its actors' lip sync itself, keyed by its own path and each actor's voice tag, and its dialog lines play voice, lips and subtitle together.

**What the spike builds** (a mod archive and an ArchiveXL file, made through REDbridge, with EDGEquest's knowledge of quest files; nothing of REDnode changes):

| Part | Content |
|---|---|
| A quest phase | Added under the root quest through ArchiveXL's `quest` key, as EDGEquest's template does. It waits on a fact, then plays a scene node; one fact per scene below, so each can be started again |
| Scene A, the found actor | One actor, Angie, `acquisitionPlan` `findInWorld` with `actorRef` a `gameEntityReference` of type `Tag` naming `rednode_s69_angie`; the scene's place a `scnWorldMarker` of type `Tag` naming `rednode_s69_here`. One dialog line node with her line "There you are." (`2CE9C077837E0000`), her voice tag id on the actor (`2918415133783777280`) and her lip sync set in the scene's references |
| Scene B, the spawned actor | The same, but the scene spawns its own Angie (`spawnDespawn`, `Character.mq306_angie`) at a local marker beside the scene's place: the fallback if a tag set through Codeware does not count for the scene's lookup |
| The lip sync map | An entry for each new scene's path with Angie's voice tag id and her lip sync set (`mq306_04b_angie_meeting\angelica_whelan.anims`), through ArchiveXL's `localization.lipmaps` key: the lookup is by the scene's own path, and a new scene is in no game map |
| The REDnode app | Speak spike 0.3.0's section 7: spawn Angie with the tag `rednode_s69_angie` and a marker with `rednode_s69_here` in front of V, then set the fact that starts scene A or B (`game.facts` set through `api`, as the Quest test does) |

**What it answers:** whether a scene of our own plays one of the game's lines with lips and subtitle; whether it can take a person REDnode spawned (scene A) or must spawn its own (scene B); whether a scene can be placed by an entity's tag; what a second play needs (the fact reset, the phase looping).

**Open before building:** whether REDbridge round-trips a `.scene` and a `.questphase` through JSON with their graphs intact (EDGEquest's Q2 does, on 2.5); whether 2.51 changed either format; and whether ArchiveXL's 2.51 fork takes `quest` and `lipmaps` as on 2.5.

### #69 round 3: built (2026-12-11)

- **`tools/spikes/s69-scene/make.mjs`** (`node tools/spikes/s69-scene/make.mjs <outFolder>`): starts REDbridge, makes every object from the game's type defaults (`cr2w.createInstance`) in the shapes of EDGEquest's scene and phase writers, and writes `rednode\s69\s69_found.scene`, `rednode\s69\s69_spawned.scene` and `rednode\s69\s69.questphase`, packed as `zzz_rednode_s69.archive` with `zzz_rednode_s69.archive.xl` (the phase under `cyberpunk2077.quest`). Read back through REDbridge: the actor, her voice tag id, her lip sync set, the line (`f_2CE9C077837E0000`, speaker Angie, addressee V), the graph (start, a section holding the line, end) and the phase's two loops (wait for the fact, set it to 0, play the scene at `around_player`, wait again) are as written.
- **No lip sync map entry yet:** when the map has no entry for a scene's path, the lookup (`+0x2f13758`) falls back to the lip sync sets the scene lists itself, at the actor's `lipsyncAnimSet` index, so the scenes list her set directly. The map entry through ArchiveXL's `lipmaps` is the next try if the lips do not come.
- **Speak spike 0.3.0**, section 7: **A: spawn Angie with the scene's tag** (`world.spawn` with `tags`), **A: play the scene that finds her** and **B: play the scene that spawns its own Angie** (each sets its fact through `quests.setFact`, then reads it back: 0 after 1.5 s means the phase took it).

### #69 round 3: test

Before: with the game closed, Claude copies `zzz_rednode_s69.archive` and `zzz_rednode_s69.archive.xl` into the game's `archive\pc\mod`, and Speak spike 0.3.0 into the apps folder. Subtitles on in the game's settings, sound on.

| Step | Do | Look |
|---|---|---|
| 1 | Start the game and load a save outdoors. Switch on **Speak spike**, allow **bridge** and **archives** | |
| 2 | **B: play the scene that spawns its own Angie** | The log says the fact went back to 0. Does an Angie appear near V and say "There you are." with her lips moving? Does the subtitle show? |
| 3 | **A: spawn Angie with the scene's tag**, then **A: play the scene that finds her** | Does the Angie REDnode spawned say it, lips moving, or does the fact stay at 1 (the scene did not find her)? |
| 4 | Press **B: play the scene...** again | Does the scene play a second time? |
| 5 | **Remove Angie**, then quit to the desktop | Claude reads the logs and takes the two files out of `archive\pc\mod` with your OK |

**First run (2026-12-11, dev PC, game 2.51):** ArchiveXL merged the phase at load (`[QuestPhase] Merged phase "rednode\s69\s69.questphase"`). Step 2 (scene B) **crashed the game**: a write to address 0 in the scene's lookup of the line's speaker (`+0x2f51829`, from `+0x2f52390` and the scene instance's update at `+0x2f40411`; read from the crash dump with cdbX64). When the speaker's performer is not in the scene's table, that code stores an error code through a pointer that is null there. Scene B had asked for its spawn on an empty marker name, so no Angie was spawned and the line had no speaker. Fixed in the generator the same day: scene B spawns her on a local marker of its own (`rednode_s69_spot`, 2 m from where the scene plays, turned to face back). The same crash will follow any scene line whose speaker was not acquired, so scene A (found by tag) crashes the game if the tag does not reach the scene's lookup: no script call resolves an entity reference by tag to check it first. Run A only after B works, after a save.

**Second run (2026-12-11): step 2 crashed again**, at the same place. The dump shows the line asked for its speaker (actor 1, Angie) and addressee (actor 0, V), and the scene's actor table held only V: the scene still spawned no one. Asked by the owner the same day, and the likely root: **a game scene's people are in the world before it plays.** The game's own phase for Angie's meeting (`mq306_04b_angie_meeting.questphase`, read with EDGEquest) activates the scene's community entries (`angie (04b_meeting)` in `#mq306_com_animals_end` and the rest), switches world variants, sets attitudes, waits until V is in `#mq306_tr_boxing_ring_area`, saves, and only then plays the scene at its marker, which finds her in the community. Scenes trust the phase and do not check.

**Third build (2026-12-11):** scene B's spawn gets what every spawn of the game's own scenes has, a unique spawn name (`p_<variant>_angie`) and an appearance (`woman_average__mq306__angie_default`); and **probe scenes**, the same two scenes with no event (15 s), which a missing actor cannot crash. Speak spike 0.3.1 plays a probe first and looks for her: for B, a new Angie near V and in the scene (`scnScriptInterface.IsEntityInScene`); for A, REDnode's Angie in the scene. A scene with her line plays only after its probe found her.

**Third run (2026-12-11):** **probe B spawned her**: "1 new Angie near V (2.0 m), 1 of them in the scene", and the owner saw her. About 20 s after the probe started, just after its 15 s section ended, the game crashed with no button pressed: a table lookup with the key `0xFFFFFFFF` found nothing and read through null (`+0x2dbee13`, from `+0x2f0cd67`). That key was the spawn's `itemOwnerId`: the game's own scene spawns write `4294967040` (`0xFFFFFF00`) there for "no owner", and the generator wrote `0xFFFFFFFF`, taken for a performer when the scene ends. Fixed the same day (fourth build).

**Fourth run (2026-12-11):** probe B spawned her again ("1 new Angie near V (2.0 m), 1 of them in the scene"); about 16 s after the scene started the game crashed at the same place as the third run, the key again `0xFFFFFFFF`. The owner was walking up to her each time and suspected a bark; the timing points at the scene's end (its section is 15 s). The callers say the same: `+0x2f49969` is the scene instance's teardown, and `+0x2f0cd62` despawns each person the scene spawned by an id recorded with the spawn (entry +0x28, entries of 0xB0 bytes), which for Angie was never set. The spawn's settings still differed from the game's own scene spawns in `validateSpawnPostion` (1 there, 0 here) and `prefetchAppearance` (0 there, 1 here); the fifth build matches both. Unverified which, if either, leaves the id unset.

**Fifth run (2026-12-11):** probe B spawned her again; **B: with her line** was pressed about 9 s later, before the probe ended, and the game crashed at the speaker lookup (`+0x2f51829`): the line scene spawns its own Angie, which takes 3 to 4 s, and its line started at 0.5 s. The sixth build starts the line 5 s into the scene, and Speak spike 0.3.2 starts no scene while a probe scene is still playing (20 s), so the probe's end can be watched alone.

**Sixth run (2026-12-11):** probe B, then standing still: **the game crashed as the probe ended**, so matching `validateSpawnPostion` and `prefetchAppearance` did not keep the scene's end from despawning her through an unrecorded id. The spawn manager records that id in several places (`+0x2f0d0cc`, `+0x2f0d28a`, `+0x2f0d84a` and others), each on a different spawn path; which one a scene's own spawn takes is not read yet. **Seventh build:** the lips do not need a scene to end, so every scene stays up 10 minutes after its line (a probe from its start), and the spawn sets `keepAlive` (a guess at the end, unverified); Speak spike 0.3.3 drops 0.3.2's wait. The end of a scene with its own spawn stays open.

**Seventh and eighth runs (2026-12-11, seventh build):** probe B, then B with her line: the line scene's own Angie **was spawned** and seen about 4 s after the scene started, and the game crashed at the speaker lookup when her line began at 5 s. So a scene's own spawn appears in the world (and `IsEntityInScene` is true for it) but is never linked to its actor slot: the same unrecorded id as the crash at the scene's end. Route B is set aside. In the eighth run B's buttons were pressed after A's spawn by mistake (B's row sat above A's), so route A is still untried; Speak spike 0.3.4 puts A first, numbered (A1 spawn, A2 probe, A3 her line), and marks B's as crashing.

**Ninth run (2026-12-11, Speak spike 0.3.4):** route A: **probe A found REDnode's Angie in the scene** (`IsEntityInScene` true: a scene can take a person REDnode spawned, by an entity tag set through REDnode's spawn). A3, the scene with her line, crashed at the speaker lookup. Likely cause: the seventh build's 10-minute hold kept the probe scene holding her, and a person is in one scene at a time, so the line scene could not get her. **Eighth build:** probe A lasts 5 s (a scene that found her has no spawn to despawn at its end), and Speak spike 0.3.5 makes A3 wait until the probe has let her go.

**Tenth run (2026-12-11, eighth build):** A1, then A2: probe A found her in the scene again, and **the game crashed as the 5 s probe ended**, at the same release as route B's ends (`+0x2dbee13` from `+0x2f0cd67`, the key `0xFFFFFFFF`). So every scene of ours with Angie crashes at its end, found or spawned: the fault is in how the scene defines its actor, not in spawning. Compared field by field with her actor in the game's meeting scene, ours lists no cinematic animation sets (hers lists six, `bodyCinematicAnimSets` 2 to 7). **Ninth build:** the generator reads her actor from the game's meeting scene on the PC and copies those six sets into each scene (`resouresReferences.cinematicAnimSets`, `bodyCinematicAnimSets`). Unverified that this is what the scene's end releases.

**Eleventh run (2026-12-11, ninth build):** the probe's end crashed again. **The cause, read the same night:** the scene's per-actor preparation (`+0x2f0cdc0`) and its end (`+0x2f0cc90`) use an actor's id as an index: ids below the number of the scene's own actors pick that actor, the rest pick a player actor (id minus that number). The game's scenes number their own actors from 0 and V after them (the meeting scene: Aaron 0, Angie 1, animals 2 and 3, V 4); ours had Angie 1 and V 0. So Angie's slot was never prepared: registration (`+0x2dbec90`) always issues an id (a counter at +0x31C), but her slot never reached it and kept the empty id `0xFFFFFFFF`. Her line found no speaker, and every scene's end crashed releasing her slot. EDGEquest's scenes have V alone, at id 0, so they never met it. **Tenth build:** Angie 0, V 1 (performers 1 and 257). The earlier guesses (the no-owner value, the spawn's settings, `keepAlive`, her cinematic sets, the 10-minute hold) stay in for now.

**Twelfth run (2026-12-11, tenth build): no crash. A1, A2 (probe found her, and its end passed), A3: the line played from REDnode's Angie in our scene and its subtitle showed**, the scene's own: **a scene of ours can cast a person REDnode spawned and play one of the game's lines with its subtitle.** The lips did not follow the line, and her mouth hung wide open most of the time; afterwards, with the line scene still held, she stood frozen (two bone reads 0.1 s apart identical) with her mouth open (seen in `game_image`). Likely: nothing drove her face, so it sat in its rig's reference pose, and the lip sync clip is additive. The meeting scene gives her a facial idle before her line (a `scnChangeIdleAnimEvent` on `head`, `idle__joy__female`, facial key `idle__joy__female__fake_smile`). **Eleventh build:** the generator copies that event from the meeting scene (her performer there is 257) into each line scene at 0 s; swapped into the running game through REDswap (96 ms).

**No saves in these tests** (the owner asked why, 2026-12-11): the setup takes seconds, and a save made while a scene of ours plays can carry that scene and the actor it holds into the next run. Load the same save from before the tests for each run.

### #69 round 3: test (third build, Speak spike 0.3.1)

| Step | Do | Look |
|---|---|---|
| 1 | Load a save outdoors, subtitles on. Switch on **Speak spike (#69)**, allow **bridge** and **archives** | |
| 2 | **B: probe (no line)** | The log says whether a new Angie appeared near V and is in the scene. Do you see her? |
| 3 | Only if step 2 found her: **B: with her line** | Does she say "There you are." with her lips moving and a subtitle? |
| 4 | **A: spawn Angie with the scene's tag**, then **A: probe (no line)** | The log says whether REDnode's Angie is in the scene |
| 5 | Only if step 4 found her: **A: with her line** | As step 3 |
| 6 | **Remove Angie**, then quit | Claude reads the logs |

### #69 round 3: the open jaw (2026-12-11, dev PC, game 2.51)

The twelfth run (actors numbered Angie 0, V 1) was the first with no crash: REDnode's Angie, found by the scene's tag, said her line with its subtitle. Her lips did not follow it and her jaw hung open. The thirteenth (her facial idle copied from the meeting scene) showed the lips trying to sync, with the jaw still open. A body idle (the arms-crossed stand) is in the twelfth build of `make.mjs`, but the owner saw that her body was already moving in a standing idle: the body was never the cause.

Bone reads with `world_bones` (`mid_J_jaw_JNT`, bind pose 0°):

| Person | Jaw | Face bones turned more than 1° |
|---|---|---|
| REDnode's Angie inside our scene | 20.0° open, 1 cm down | |
| REDnode's Angie after **A1** alone, no scene | 20.0° | |
| Angie spawned with a workspot (section 1's Spawn) | 13.8°, moving | |
| A homeless woman spawned by MCP `world_spawn` from her record id (no hold command, no attitude change) | 20.0° | 234 of 335, lower lip 53°, throat 27° |
| The game's own copy of that woman, and a game man at 0.7 m (full level of detail) | 0.2° | 222 of 335, a few degrees each |

So **every person REDnode spawns wears a strong open-mouthed expression**, not only Angie, and not because of our scene: the owner saw the workspot Angie appear with a relaxed mouth that opened at once. The face is live (the lip clip's override tracks pull against the expression, so the mouth "closes a little" during a line), but held under that pose. The lip sync is playing; the expression underneath hides it.

Ruled out: REDnode's after-spawn steps (the record-id spawn got none), the game's `FacialReaction` anim feature (the reaction component's `ResetFacial(0)` and `TriggerFacialLookAtReaction` called on the woman left her jaw at 20°), and our scene. The game's scripts (2.51, decompiled with redscript-cli) apply no other face feature (`FacialReaction`, `Undead`, `ragdollState`, `SceneGameplayOverrides` are all the anim features they name), so the expression is set natively.

Next: find what native step the game's own spawns get and Codeware's `DynamicEntitySystem` spawns do not, starting with the spawn-route comparison below.

### #69: faces by spawn route (Speak spike 0.4.0, built 2026-12-11)

Section 8 of the Speak spike spawns the same Angie by each route the game offers and reads her face with `world.bones` at 0.1, 0.5, 1, 2 and 4 s after she appears: the jaw (`mid_J_jaw_JNT`) and a lower lip (`l_J_mug_lip_dn_3_JNT`), in degrees from their bind pose. An open face reads about 20° and 53°; the game's people read under 1° and about 8°.

| Route | How |
|---|---|
| R1 | `world.spawn` by record, as A1 (Codeware's `DynamicEntitySystem`) |
| R2 | `world.spawn` by her entity template, `ep1\quest\minor_quests\mq306\characters\mq306_angie.ent`, with no record (`DynamicEntitySystem` too) |
| R3 | The game's own native spawner, `PreventionSpawnSystem.RequestUnitSpawn` (the police system's; experimental: the police system is told of the unit) |
| R4 | The scene's own spawn (B probe's scene, `spawnDespawn`). Last, since its line and end crashed before the actors were numbered as the game does; it holds her 10 minutes |

**Read faces near V** reads every person within 6 m, the game's own people included, as the control. Stand-in check: scratchpad `s69b/face/run.mjs`.

### #69: faces by spawn route: test

Needs the scene spike's `zzz_rednode_s69.archive` and its `.xl` (in the game's `archive\pc\mod` since round 3) for R4 only.

| Step | Do | Look |
|---|---|---|
| 1 | Load the save from before these tests. Switch on **Speak spike (#69)** 0.4.0, allow **bridge** and **archives** | |
| 2 | **R1: by record**. Wait for the log's "read above" | Look: does her mouth open after she appears? |
| 3 | **R2: by template** | Look: does her mouth open? |
| 4 | **R3: game's spawner** | Look: does an Angie appear, and does her mouth open? |
| 5 | Walk V up to one of the game's own people (within 2 m) and press **Read faces near V** | Claude reads the log |
| 6 | **R4: the scene's spawn** | Look: does her mouth open? |
| 7 | Load a save (ends R4's scene), then quit | Claude reads the logs |

### #69: faces by spawn route: results (2026-12-11, dev PC, game 2.51)

Every route opened her mouth: R1, R2 and R3 read 0° at 0.1 s (her face not yet at full detail, LOD 2), then jaw 20.0° and lower lip 53° to 62° from 0.5 s; R4, the scene's own Angie, 20.0° and about 37° from the start. The owner saw R3's and R4's Angie appear with a closed mouth that then opened. **Read faces near V** gave the answer: two game men read 0.0° and 0.7°, but a game woman (`citizen__workout_wa_jock_wa_04`) read 20.0° and 54.6°, and another (`queen_of_the_stoop_wa_04`) 20.0°. The open jaw is every woman's on this install, not the spawn's.

The cause: `edgefab_ls2_shapes.archive` in the game's `archive\pc\mod` (since 2026-11-20), REDcode's lip sync test LS2, which replaces `base\animations\facial\_facial_graphs\woman_average_sermo.animgraph`, the women's face graph, with a copy holding 13 hand-made mouth shapes (REDcode docs/testing.md, LS2; its docs/design/lipsync.md says to remove it once LS2 has run, or before playing normally). Men use another graph. The copy was made from game 2.5's graph; whether it is broken on 2.51 or holds its shapes open on any version is unverified. Found by matching the file tables of the 39 archives in `archive\pc\mod` against the path hashes the women's entities use (scratchpad `s69b/face/mods.cjs`).

So every lip test with Angie since 2026-11-20 ran on a held-open face: round 1 and 2's "no lips" and round 3's "lips under an open jaw" must be run again without the archive.

### #69 round 3: passed (2026-12-12, dev PC, game 2.51)

With the game closed, REDcode's test archives that replace game files were taken out of `archive\pc\mod` at the owner's OK (moved, not deleted, to `E:\Modding\Cyberpunk 2077\Projects\Removed from game\2026-12-11\`): `edgefab_ls2_shapes`, `REDcode_Tests` (the sound index and two sound paks, from 2.5) and `PhoneProbe`, and `AnimProbeD` switched off in EDGEdeck (its deploy put back an older hand-placed copy, moved out too). Then, on the save from before the tests, Speak spike 0.4.0 and the scene spike's twelfth build:

| Step | Result |
|---|---|
| **R1: by record**, then **Read faces near V** | Her mouth stayed closed (the owner). Jaw 0.0° and lower lip 0.0 to 0.2° from 0.5 s to 4 s at full detail; a later read at 0.4 m, jaw 0.2° and lower lip 17°, her own idle face |
| **A1**, **A2**, wait, **A3** | **Her lips moved with the line**, and she crossed her arms (the twelfth build's body idle). The log: the probe found REDnode's Angie in the scene, the line scene started; no crash |

**#69 round 3 passed: a person REDnode spawns speaks one of the game's lines, with voice, lips and subtitle, through a scene of our own that finds her by an entity tag.** What it took: actors numbered as the game's scenes number them (the scene's own actors from 0, V after them), her lip sync set listed in the scene (no lip sync map entry needed), her facial idle from the game's meeting scene, and a face graph no mod replaces. Round 1 and 2's routes (the face graph without a scene) were never tried on a clean face and stay untested; the scene route is the one to build on.

**Round 2 again, on the clean face (2026-12-12, Speak spike 0.4.0):** Angie in a written workspot, the line queued as a `gameaudioeventsDialogLine`: the control (voice only), **A** (her voice tag set on her record), **B** (a face event in the workspot naming the line's lip clip) and **C** (the lip clip as a body clip) all gave her voice and **no lip movement**. So round 2's answers stand on a clean face: outside a scene, none of these routes drives the lips. The scene is the route.

**A scene holding her is not enough (2026-12-12, Speak spike 0.4.1):** after A3's line (lips moved), with the line scene still holding her, a second line from the same lip sync set (`2DA354B50B555000`, 9.67 s) queued as a `gameaudioeventsDialogLine` played her voice with **no lips**. So the lips belong to a line node playing inside the scene, not to the person being held by a scene with her set loaded. Ways left to trigger lips for a chosen line: a scene written for that line and swapped in live (as `world.writeWorkspot` writes and swaps a workspot; unverified that a swapped `.scene` is read again rather than kept cached), the bark route through voice sets (needs a static reading), or the plugin calling the lip sync manager itself.

**Lips with a workspot, and a scene swapped live (2026-12-12, Speak spike 0.4.1, the thirteenth build):** with the twelfth build in the game, A1w (the tagged Angie spawned in the written workspot), A2, A3 gave her lips, but **Jump to gesture** showed nothing although the workspot system said she was still in it, active: the scene's body idle held her body. The thirteenth build (`make.mjs --line 2D7E88583D555000 --ms 2900 --no-body-idle`: no body idle, and another of her meeting lines, its text read from the meeting scene's own text store) was swapped into the running game through REDswap (108 ms) after a save load. Then A1w, A2, A3:

| Look | Result |
|---|---|
| Which line? | **The new one**, "Scratch you were promised, here.": the game reads a swapped scene again |
| Lips | **Moved with the line** |
| Jump to gesture while she speaks | **She played the gesture** (hand and arm, leaning forward); a second run on a reloaded save without the jump showed no gesture |

**So:** a scene of ours gives lips to any line we write into it, and a scene with no body event leaves her body to the workspot. **#69's ask works: a person REDnode spawned plays a written workspot and speaks one of the game's lines with voice, lips and subtitle.** The way to trigger it from code: write the scene for the line, swap it in (about 100 ms), set the fact that starts it.

Still open for a call: writing the scene in the host rather than a tool (finding a line's lip sync set and its text for any speaker: the lip sync map pairs scene paths with voice tag ids), the quest phase merged only at a load (so it must ship installed), one scene per speaker or per line at a time, the scene's end, the 10-minute hold and the other guesses still in the build (no-owner value, spawn settings, `keepAlive`, her cinematic sets), and a scene's own spawn (route B), which is never linked to its actor slot.

**A written set, a scene that ends, and a replay (2026-12-12, Speak spike 0.4.1, the fourteenth build):** Angie's lip sync set exported to GLB and imported back through REDbridge 0.23.0 (all 414 tracks, 1,581 float keys and 315 constant keys kept, the same values; 50 frames became 49) was packed at a mod path, `rednode\s69\angie_written.anims`, and listed in the scene in place of the game's set (`make.mjs --no-body-idle --hold 3000 --lipsync-file <set>`). After a save load and the swap: A1w, A2, A3.

| Look | Result |
|---|---|
| Lips, from the written set | **Moved with the line** |
| About 10 s after the line: Workspot state, Jump to gesture | **She played the gesture**; the log: still in the workspot, **in a scene: false**. S1 answered: a scene that found its person ends after the line (3 s hold) and gives her back to the workspot |
| A3 again, no new probe | **She said the line again**, lips moving: a scene plays again once it has ended |

**P-line: a made line speaks (2026-12-12, Speak spike 0.4.2, the fifteenth and sixteenth builds).** REDcode's first made lip sync clip (REDcode #51: Judy's EDGEwave take "Home. Something definitely feels different.", 3.92 s, its mouth tracks made from EDGEwave's letter timings, written through REDbridge as the set `lipsyncprobe\lipsync\en-us\judy.anims`) as Angie's line in our scene:

| Build | The line's string id | Result |
|---|---|---|
| Fifteenth, with the take's WAV played by REDnode at the line's start | A stand-in (FNV-1a 64 of the words), registered nowhere | The WAV played and the subtitle showed the speaker's name, "Angie:", but **no text and no lips** |
| Sixteenth | `5175555721589678908` (`47D34481EC97E33C`), V's line "Home. Something feels different." in EDGEquest's test quest (EDGEquest_Q2, in the game: its `.wem` made by EDGEwave through Wwise, its voice-over map and subtitle map through ArchiveXL). REDcode's clip renamed to `f_47D34481EC97E33C` | **The voice (V's take) and the subtitle played, and her lips moved** |

**So a line's lips and subtitle text follow its string id being registered** (a voice-over map entry and a subtitle entry). The text embedded in the scene's own store is not what shows: the game's lines took theirs from the game's subtitle files. With the line registered, a made clip plays its lips like a game clip. **The whole chain works for a line that is not the game's:** EDGEwave's voice and `.wem`, EDGEquest's registration, REDcode's made clip through REDbridge, our scene, and REDnode's spawn and start. The clip was made from another take of the line, so its timing was not matched; a clip made from the registered take is next (REDcode). The owner's look: "not perfect, but not bad", and the curves can be tuned in REDcode's Lip Sync editor (L2, not built). **The voice is placed at her** (the same day, A3 twice): it came from her, panned as V turned, and faded as V walked away.

### #69 next: scenes that ship with their mods (plan, 2026-12-12)

The owner's direction (2026-12-12): EDGEdirector and EDGEquest define their scenes ahead of time, and the scenes are in the game before they are needed, so playing a line has no swap in its way. So:

- **For players, the scenes are baked into the mod.** A mod's scenes and one quest phase go into its own archive, with the phase added through ArchiveXL's `quest` key (merged when a save loads, as the spike's was). A line starts at once when its fact is set.
- **While authoring, a scene is swapped in when it is edited, not when it plays.** The tool rewrites the scene and swaps it through REDswap (about 100 ms) right after the change; Play then starts it. Only swap a scene that is not playing (the spike loaded a save before each swap; a swap during play is untested).

**What a scene must have** (learned in round 3; EDGEquest's writer should hold to it):

| Rule | Why |
|---|---|
| The scene's own actors numbered from 0, V and other player actors after them | With V at 0 every line and every scene end crashed: the scene indexes its actors by id |
| A person REDnode spawned is found by an entity tag (`findInWorld`, a `gameEntityReference` of type `Tag`) set by `world.spawn({ tags })` | Proven in round 3 |
| Never a line whose speaker the scene has not got | The game writes through null (`+0x2f51829` on 2.51): a crash, not an error |
| No scene spawns of its own (`spawnDespawn`) for now | Their person is never linked to the actor slot: their lines and their end crash |
| Each speaking actor's lip sync set listed in the scene | The lookup falls back to the scene's own list when the lip sync map has no entry for the scene; no `.lipmap` needed for the game's lines |
| A facial idle on the head; **no body idle** when a workspot drives the body | A body event in the scene takes the body from the workspot |
| Each line's string id registered: a voice-over map entry (its `.wem`) and a subtitle entry, through ArchiveXL's `localization` keys, as EDGEquest writes them | Without them a line plays the speaker's name only: no voice, no subtitle text, **no lips** (P-line, 2026-12-12). The text in the scene's own store is not what shows |

**Who does what (proposed):**

| Tool | Part |
|---|---|
| EDGEquest | Writes the scenes and the phase to these rules, as an API other tools call: a scene from a list of actors (found by tag) and lines (a game line by its string id, its set read from the game; later a made line from REDcode), and a phase that starts each scene on its fact and sets a second fact when it ends |
| EDGEdirector | Puts lines on its timeline beside the workspot clips, asks EDGEquest for the scene, swaps it in on edit, and bakes it into the export |
| REDcode | Made lines (below) |
| REDnode | The runtime: `world.spawn` with tags (built); starting a scene by its fact and telling when it ends; **refusing to start a scene whose tagged people are not in the world**, since that crashes the game; the swap while authoring (built) |

Filed on 2026-12-12: [EDGEquest #12](https://github.com/Edgemodders/EDGEquest/issues/12) (the scene writer) and [EDGEdirector #4](https://github.com/Edgemodders/EDGEdirector/issues/4) (lines on its timeline, baked, swapped on edit).

**`scenes.play` (built 2026-12-12 in REDnode 0.92.3, the owner's yes the same day; not run in the game):** `scenes.play(fact, { people, timeoutMs = 120000, startMs = 3000 })` in `packages/rednode/src/scenes.ts`. It refuses when a person in `people` is not in the world (`world.entity`), or when the same fact is still playing from the package; sets `<fact>_done` to 0, watches it (`quests.watch`, game events), sets the fact, and refuses (setting the fact back) when no phase takes it within `startMs`; it resolves `{ ended: true, ms }` when the phase sets `<fact>_done` to 1, or `{ ended: false, why: "timeout" }`. The phase's part, written by the scene spike's generator from its eighteenth build and asked of EDGEquest's writer: after the scene node, a fact node setting `<fact>_done` to 1, then back to the wait. Stand-in check: scratchpad `scenes-check/check.mjs` (8). Speak spike 0.4.3 has **A3 by scenes.play**. A changed phase is read at a save load, so the eighteenth build needs one.

**`scenes.play` and the matched clip: test.** Before: with the game closed and the owner's go, Claude deploys REDnode 0.92.3 (built on the SDK fork's e40ca883) and copies Speak spike 0.4.3 in; with the game running, Claude swaps in the scene spike's eighteenth build (REDcode's clip `f_47D34481EC97E33C` made from V's registered take, and the phase that sets `<fact>_done`).

| Step | Do | Look |
|---|---|---|
| 1 | Load the save from before the tests (the new phase is read at the load) | |
| 2 | **Write and swap**, **A1w**, **A2**, wait about 7 s, **A3 by scenes.play (0.92.3)** | Look: do her lips follow V's take of "Home. Something feels different." more closely than last time? The log says when the scene ended |
| 3 | **Remove Angie**, then **A3 by scenes.play (0.92.3)** | The log refuses: she is not in the world, and nothing starts |

**The try-id spike, TR1 (built 2026-12-12, the owner's yes the same day; not run).** For REDcode's Try in Game (REDcode #51, its W3): can a made line be tried in the running game with no restart? The game reads its voice-over and subtitle maps at its start (unverified for ArchiveXL's merge), so a brand-new id would need a restart. `tools/spikes/s69-scene/try-ids.mjs` writes `zzz_rednode_try.archive` with its `.xl`: two try ids (FNV-1a 64 of `rednode_try_<n>`, top bit clear: `686EAD16975BECB6` and `686EAC16975BEB03`), each with a fixed voice file path (`mod\rednode\try\vo\try_<n>_<f|m>.wem`), a lip sync set holding REDcode's made clip under its id, and a scene and phase slot from EDGEquest's writer (facts `rednode_try_1`, `rednode_try_2`). Version 1 (installed before the start): try 1 registered with V's take "Home. Something feels different."; try 2 has its scene but no registration. Version 2 (swapped in while playing): try 1's voice file holds "Long day. Not now." at the same path; try 2 registered with "Was the door always this color?". Speak spike 0.4.5's **TRY 1** and **TRY 2** play them through `scenes.play`. The subtitle reads "REDnode try line 1" or "2" (a fixed text per id; REDnode can show the real one through `ShowDialogLine` later).

| Step | Do | Look |
|---|---|---|
| 1 | After the combined test, with Angie from **A1w**: **TRY 1** | Look: does she say "Home. Something feels different." with subtitle and lips? |
| 2 | **TRY 2** | Look: only the speaker's name (expected, not registered yet)? |
| 3 | Claude swaps in version 2. **TRY 1** | Look: does she now say "Long day. Not now."? (Yes: a swapped voice file plays its new audio) |
| 4 | **TRY 2** | Look: does she say "Was the door always this color?" (Yes: a registration added mid-game is read with no restart) |
| 5 | If step 4 was no: load a save, then **A1w** and **TRY 2** again | Look: does she say it now? (Yes: a save load is enough; no: a game restart is needed) |
| 6 | Claude swaps in the scene spike's nineteenth build: the same line and timing, its clip on Jackie's head rig (REDcode's `jackie_rig.anims`, `h0_001_mb_c__jackie_welles_skeleton.rig`) in place of Judy's. **A1w**, **A2**, **A3 by scenes.play** | Look: do her lips still move? (A set on another woman's head rig played on Angie in P-line; a man's is the question) |

**Results, 2026-12-12 (dev PC, game 2.51; REDnode 0.92.3 on SDK e40ca883 and the frameworks' 2.51 fork builds on the same SDK, deployed by EDGEdeck at 07:30, their first run; Speak spike 0.4.5):**

| Test | Result |
|---|---|
| Our s69 phase (eighteenth build) | **Took no fact** in two loads, while EDGEquest's and the try-id phases (merged in the same load) worked. ArchiveXL merged all four. Its structure matches EDGEquest's node for node (scratchpad `phasecmp.mjs`). Likely, unverified: the save loaded was made while an older s69 scene held Angie, so the phase resumed inside that scene. Its steps were run through EDGEquest's phase instead; a new phase path is the fix |
| EDGEquest's test 13 (EDGEquest #12's writer) | **Passed:** T13 a, Angie's game line, with voice, subtitle and lips, back in her workspot after (5.6 s from the call to the end), and again; T13 b, V's registered line with REDcode's clip made from V's own take, lips moving |
| RN34, `scenes.play` | **Passed, through EDGEquest's phase**: each play answered at the scene's end (`<fact>_done`); with Angie removed, T13 a refused with nothing started |
| TR1, a swapped voice file | **Passed:** after version 2 was swapped in (109 ms), TRY 1 said the new take, "Long day. Not now.", under the same id |
| TR1, a registration added mid-game | **Not read:** TRY 2 showed the speaker's name and no text and played no audio, before and after a save load. A new id needs a game restart (the game reads the voice-over and subtitle maps at its start; ArchiveXL's log shows them merged once) |
| A clip made on a man's head rig on Angie | **Lips moved**: REDcode's `jackie_rig.anims` (`h0_001_mb_c__jackie_welles_skeleton.rig`), same line and timing, swapped into EDGEquest's scene b live |

**So the try-now path works:** a few ids registered once, each with a fixed voice file; a made line is tried by swapping its audio, its clip (under that id, on any head) and its scene in, with no restart. The subtitle text stays the one registered for the id. A line given a new id needs a restart before it speaks. The new frameworks ran this session with no fault seen.

**`world.speak` (built 2026-12-12 in REDnode 0.92.4 at the owner's word, on TR1's results; not run in the game).** `packages/rednode/src/speak.ts`, as `world.speakSetup(options)` and `world.speak(person, line, options)`:

| Part | What it does |
|---|---|
| `world.speakSetup({ slots = 4, from, line })` | Writes, on the player's PC through REDbridge, REDnode's speaking archive `zzz_rednode_speak.archive` with its `.xl` into the calling package's data folder, and installs both through `archives.reload`: a phase with one slot per id (FNV-1a 64 of `rednode_speak_<n>`, top bit clear; wait for `rednode_speak_<n>`, set it back, play `mod\rednode\speak\slot_<n>.scene`, set `<fact>_done`), a voice-over map giving each id the fixed paths `mod\rednode\speak\vo\slot_<n>_<f|m>.wem`, and a subtitle "…" per id. `from` names a game scene and a speaking character in it, whose facial idle and cinematic sets every slot scene copies (default Angie in `mq306_04b_angie_meeting`). `line` (added 2026-12-13, after EDGEdirector's design showed the gap) fills every slot at setup with that line's scene (finding nobody, tag `rednode_p_none`), set and voice, so each later line only replaces files the game had at its start, as TR1's passing case did; without it, a slot's files first come with its first line (unverified). Answers `restart: true`: the ids are read at the game's start |
| `world.speak(person, { set, clip, wem, wemMale, seconds }, { slot, tag, holdMs, timeoutMs })` | Picks a slot not playing; writes the line's clip, renamed `f_<slot hex>` and alone, as the slot's set; copies the `.wem` to the slot's paths; writes the slot's scene (the person found by their tag, numbered 0, V 1, the facial idle, the line at 1000 ms, no body event, ended `holdMs` after the line); packs the whole archive and swaps it in; then `scenes.play` on the slot's fact. Writes and swaps one at a time. Refuses a person with no tag, a missing file, a set of several clips with no clip named, a slot still playing |
| `world.spawn` | Every person it makes carries a tag of its own, `rednode_p_<16 hex>`, kept across respawns in its options; `world.speak` finds it (`personTagOf`) |

Offline check (real REDbridge, the host's parts stood in): scratchpad `speak-check/check.mjs`, 18 of 18; writing and packing a slot took 87 ms; with setup's `line`, `tools/spikes/s69-scene/speak-check.mjs`, 22 of 22 (2026-12-13). Speak spike 0.4.7 (setup with the made line in every slot) has **Speak setup (then restart)** and **Speak: the made line** (REDcode's clip of V's line on Judy's head and EDGEquest_Q2's `.wem` of the same take). Unverified: a slot scene with the generic actor name "Speaker", and a slot swap while another slot plays.

**`world.speak`: test.** Before: with the game closed and the owner's go, Claude deploys REDnode 0.92.4 (with REDswap 1.1.2, both on the SDK fork's ccc12ca3) and Speak spike 0.4.7.

| Step | Do | Look |
|---|---|---|
| 1 | Start the game, load a save. **Speak setup (then restart)** | The log lists 4 slots installed |
| 2 | Quit and start the game again, then load a save | |
| 3 | **Write and swap**, **A1w**, **Speak: the made line** | Look: does Angie say "Home. Something feels different." with lips, about a second after the press? The subtitle should show "…" |
| 4 | **Speak: the made line** again (the next slot) | Look: the same again? |

**`world.speak`: results (2026-12-13, dev PC, game 2.51).** **Passed** on REDnode 0.93.0 (which carries 0.92.4's `world.speak`) with Speak spike 0.4.7, the first run on the framework builds on SDK ccc12ca3: after the setup and a restart, Angie said and mouthed "Home. Something feels different." both times (the owner).

**Spikes before anyone builds on it:**

| Spike | Question |
|---|---|
| S1 | A scene that ends after its line and lets her go, in place of the spike's 10-minute hold (probe A's 5 s end passed once the actors were numbered) |
| S2 | A speaker other than Angie: a man, another set |
| S3 | Lines from two of the game's scenes in one of ours (each line's lip clip is in its own scene's set; an actor names one set) |
| S4 | A made line (REDcode's P-line probe, once REDcode's Lip Sync L2 writes one) |

**Made lines.** A line that is not the game's (words typed in EDGEquest, a voice from EDGEwave) gets its lips from REDcode's Lip Sync editor (REDcode docs/design/lipsync.md): EDGEwave's `speakLine` voices it through ElevenLabs and gives each letter's time; REDcode makes the clip from the letters (`speech.ts`, built) or from the audio through NVIDIA's Audio2Face-3D (the owner found it read better than the game's clip; REDcode's L3); L2 writes it as the game's `.anims` (waiting on REDbridge #14 to import float tracks) and EDGEwave makes the `.wem` (its Wwise route, spiked). Round 3 means such a line needs no new runtime: listed in our scene's lip sync sets like a game line's, it should play its lips the same way. Unverified until S4.

## Game 2.51: the static reading (2026-12-10 and 11)

Game 2.51 came on 2026-12-08. Before RED4ext supports it, its exe was read beside 2.5's (the 2.5 exe kept in `Cyberpunk 2077.bak`) for every place REDnode finds by pattern or by RED4ext's address hash. The helpers are in this session's scratchpad (`g251/`: `pe.py`, `dis.sh` through cdbX64 `-z`, `xref.py`, `calls.py`, `path.py`, `strref.py`, `hashes.py`, `syms.py`); no game code is kept. The address lists the game ships (`bin\x64\cyberpunk2077_addresses.json`) give offsets from the code section, which starts at +0x1000.

| Part | 2.5 | 2.51 | State |
|---|---|---|---|
| `world.bones` | model read +0xbf1ec4, live read +0x32b1e8, local read +0xbf1f78 | model read +0x183a850, the live read inlined at +0x183b06b, the local read +0x183a730 with the name search and the buffer read in it; lookup +0x1898f30 | **Found.** Every offset the same as 2.5's (pose +0x18, object +0x178, registry +0x168, meta rig +0x08, names +0x20, parents +0x10, parts +0x60, part +0x40, next +0x08, part names +0xD8, buffers +0x48/+0xB8, counts +0x5C/+0xC4). `ReadLayout251` in bones.hpp, tried when 2.5's forms are not there; made-up-code test and the exe check in `bones_test` |
| Sound tables, `opus.state`, the Sound Tracer | loader +0x78c520, lookup +0x78bde8, PostEvent +0x1b30e90 | loader +0x38c6460 (index count +0x55a735c, index +0x55a7370, pak count +0x55a7368, paks +0x54ad140, path hash +0x54acfb8), lookup +0x38c7900, PostEvent +0x3c90230 (its 2.5 pattern still matches) | **Found, read only.** `LocateOpus251` in opus.cpp; the entries keep their layout (index 0x60 bytes, paks 0x70 with the pak number at +4) |
| Sound archive swaps (`opus.reload`) | the loader loads the index once; paks open on demand in the lookup | the loader opens **every pak** of the index as it loads it, counting them in the pak table | **Refused on 2.51.** H1c-2's reload (retire the paks, run the loader again) would open a second set. `canReload` false: `opus.park` and `opus.reload` refuse, `opus.state` answers `canReload: false`, and the host refuses a sound archive's swap with the reason. A reload for 2.51 needs its own reading. The held sounds table is not found on 2.51 (optional) |
| REDswap (archive hot swap) | archive loader under hash 3573367139 | in 2.51's list, but its start changed (`48 8B C4 48 89 48 08 55 ...`: no fourth argument saved), so REDswap's start check refuses it | **Read and ported in REDswap 1.1.0 (REDnode 0.92.1)**: see "REDswap on 2.51" below. The left paths' reload (#29) had its hash removed in 2.51 (`IssueLoadingRequestByPath`); REDswap now falls back to `IssueLoadingRequest` with the SDK's default `ResourceRequest`, which 2.5's by-path call built itself (checked in its code). The 2.51 SDK's `LoadAsync(path)` does the same |
| World node registry (#24) | seven hashes | `StreamingSector_dtor`, `WorldNodeInstance_Attach` and `RenderProxy_SetScanningState` are not in 2.51's list; OnReady, Initialize, SetVisibility and SetHighlightParams are | **Found (REDnode 0.93.0, 2026-12-13), untested in game.** The destructor: 2.51 builds it into the sector's deleting destructor, slot 3 of the sector's vtable (+0x45654a8), at +0xe68110; OnReady is slot 5 of the same vtable on 2.5 and 2.51, so the plugin finds the vtable by OnReady's address in `.rdata` and hooks slot 3 (`native/src/overlay/vtable.hpp`; `REDnode_vtable_tests` with `REDNODE_GAME_EXE` finds +0xe68110 in 2.51 and +0xcbcf08, the deleting destructor, in 2.5). Attach: 2.51 builds it into the two streaming jobs that attach a sector's instances (+0xe9fad0 and +0xe9fbd0: `or byte [rdi+8Ch],84h`, the instance's virtual at +0x168, the state bits at +0x8C as on 2.5), so there is nothing to hook; with no attach hook, `UpdateWorldNodes` checks the hidden list each frame and hides again a node whose state reads attached and visible. Scan state: not found (its 2.5 shape and callers are gone); it was only an extra for the outline, which keeps SetHighlightParams |
| Weather | read from code at run time | | Off on 2.51 until REDnode 0.98.1: the plugin logged "Weather: not available: the node's code is not as on game 2.5: the node does not read a weather system from its context" at start (2026-12-11, 0.92.1). **Found on 2026-12-14** (docs/world.md, "Weather on game 2.51"): the same node compiled again, the weather system in rdi rather than rbx; 0.98.1 reads either |
| Fault watch | read from code at run time | | Its test passes on 2.51's exe |

**Built for 2.51 (REDnode 0.92.0, 2026-12-11).** REDnode and REDswap build against RED4ext.SDK's 2.51 work: wopss/RED4ext.SDK pull request #241, in review, taken from the owner's fork (https://github.com/CyberbuildsAI/RED4ext.SDK, branch `patch-2.51`, d2317b4f, with two fixes of the fork's), which the owner's 2.51 builds of RED4ext, Codeware, ArchiveXL and TweakXL use too. They declare runtime 2.51, so RED4ext loads them on 2.51 only; RED4ext 1.31's check loads a plugin only when its runtime equals the game's, so the 2.5 builds are skipped on 2.51 with a warning in RED4ext's log, and their scripts (added by the plugin) are not compiled, so they cannot stop the game. The SDK's changes REDnode needed: a native function's last parameter is `const rtti::IType*`, and the resource loader's field at +0x48 is `bank`. Every address hash in the two DLLs was checked against 2.51's list (the method of the owner's `Frameworks\check-dll-hashes.py`; scratchpad `g251/dllhashes.py`): the only ones missing are the world node registry's three and REDswap's by-path load, all looked up through `RED4ext_ResolveAddress`, which answers 0 for a missing hash instead of closing the game. Move the pin back to WopsS's repository once #241 is merged.

**G2 passed in game on 2026-12-11** (dev PC, REDnode 0.92.0 beside the owner's 2.51 fork frameworks; docs/testing.md, "G2: results"): `world.bones` and the Sound Tracer work at 2.51's places, and the swap and the node registry refuse with their reasons.

### REDswap on 2.51 (static reading, 2026-12-11)

Read from the 2.51 exe beside 2.5's (`Cyberpunk 2077.bak`), with the helpers in the scratchpad `g251/` and `swap251/`. Built in REDswap 1.1.0 (REDnode 0.92.1); **G3 passed in game on 2026-12-11** (four swaps, added and replaced, with the inventory open and closed, 82 to 91 ms, 0 faults; docs/testing.md, "G3: results").

| What | 2.5 | 2.51 |
|---|---|---|
| The archive loader (hash 3573367139) | +0x22d7bd0 | +0x38357e0. Starts `48 8B C4 48 89 48 08 55 53 57 41 55 41 57`: r9 is kept in r13 rather than its home slot, which is why 1.0.3's start check refused it |
| Its arguments | depot (unused), group, paths (CString list, 0x20 each), loaded paths, memory resident (int, `[rbp+77h]`), mode (byte, `[rbp+7Fh]`) | the same six, at `[rbp+80h]` and `[rbp+88h]` in its larger frame; the depot argument is overwritten before use, so REDswap's null is fine |
| The archive record | 0x50 bytes: instance +0x00, async handle +0x08, path +0x10, a buffer +0x30 | the same offsets and size; the buffer at +0x30 is now a ptr, count, capacity and an allocator (+0x40), filled only for memory-resident archives |
| Adding a record to a group | `+0x682794`, a move into the group's list | `+0x3837bb0`, the same move (source handle set to -1, buffer emptied); no index is updated |
| Mod groups | scope 6 | scope 6 (the two mod group builders, `+0x3833f00` and `+0x3834c60`); patch archives are scope 5, base content scope 1 |
| The depot's lock | none known | a spin lock at depot +0xC0 (RED4ext.SDK's 2.51 `ResourceDepot::lock`), held by the depot's archive loading (`+0x3835da0`) from its start to its end |

So REDswap 1.1.0 accepts either start, and holds the depot's lock while it puts the loaded archives into the mod group (the loader itself runs outside the lock, into REDswap's own group, as before). Whether 2.51's resource lookup keeps an index of the groups' archives that a swap would leave stale (the depot gained four unnamed lists, +0x28 to +0x58, and the mods list at +0xB0) was the open question; G3 answered it: each swapped version showed at once, so none does for these swaps. A swap that only replaces archives already in the mod group changes no list length; an added archive grows the list.

## Effects on a person or at a place (#76; REDnode 0.103.0)

Asked for by EDGEhack on 2026-12-24 for its Visuals (H7.3), and for EDGEfx's own app: one call that plays an `.effect` on a person or at a place, keeps its handle and ends it, so each mod EDGEhack writes does not carry its own copy of that code and its clean-up. Built on 2026-12-24 in EDGEweb's nightly run, from EDGEhack's H7.1 spike (passed in the game on 2026-12-23, all 12 steps; EDGEhack's docs/testing.md, "H7.1 Visuals spike"), whose code worked for every part. Not yet run in the game.

| Part | What it does |
|---|---|
| `world.playEffect(path, options)` | `packages/rednode/src/effects.ts`. Spawns the empty, invisible `mq061_empty_entity.ent` at the place (one of the package's own spawns), makes a `PlayEffectDeviceOperation` with the effect in its `VFXs`, `Execute(owner)`, and keeps the handle from `GetFxInstance(name)` (a handle the effects system gives directly is lost before the next call, EDGEfx's finding). Answers `{ path, stop(), ended }`, or rejects with the reason (no such entity, no handle for the path) after removing its owner |
| `on` and `where` | On an entity: `where: "target"` (the default) attaches it with `AttachToSlot(entity, "Transform", slot)`, `"Chest"` by default (the only slot tried in the game), so it moves with them; `"spot"` plays it where they stood, `height` metres up (1 by default) |
| `at` | A place, `height` metres up (0 by default) |
| `until` | `"own"` (its own length, ended after 30 s in case it loops; the default), `{ seconds }`, or a status effect's tag (`"Overheat"`: ended when `StatusEffectSystem.ObjectHasStatusEffectWithTag` turns false) |
| `atDeath` | With `on`: seconds it plays on after `IsDead()` (at least 1; 1 by default), or `"on"` to keep its other ending |
| Watching | Four times a second for `on`: a person not found for a whole second has left the world (the game's lookup once missed a person for a moment, in the spike) |
| Clean-up | Each end kills the effect and removes its owner. A save load ends them all (the spike saw nothing left). When the package stops, REDnode removes its spawns, the owners included; whether that also ends an effect still playing is unverified (step 5 below) |
| `target.playEffect(path, options)` | In a quickhack's `onLand`: the same with `on` set to the target |

Check: scratchpad `fx76/check.mjs` (17, the module bundled with stand-ins for `world` and `api`: the refusals, a set time, stop() twice, a spot, a status tag going, a death a second later, a short miss and a second of misses, a failed start removing its owner, stopping all).

### Effects: test

REDnode 0.103.0, in the game, in REDnode's Console (F10, the launcher's **Console**). The effect is the base game's `base\fx\_library\fire\lib_fire_small.effect`.

1. `const fx = await world.playEffect("base\\fx\\_library\\fire\\lib_fire_small.effect", { at: await game.player.position(), until: { seconds: 5 } })`. A small fire at V's feet; five seconds later it goes. `await fx.ended` answers `"time"`.
2. `const v0 = await game.player.position(); const p = await world.spawn({ record: "Character.CitizenRichFemale", position: { x: v0.x + 2, y: v0.y, z: v0.z } })`, then `const f2 = await world.playEffect("base\\fx\\_library\\fire\\lib_fire_small.effect", { on: p.id })`. The fire on her chest. **Look:** is it on her, not at her feet?
3. `const v = await game.player.position(); await world.move(p.id, { x: v.x + 4, y: v.y, z: v.z })`. **Look:** does the fire go with her?
4. `await f2.stop()`. The fire goes at once.
5. A fire with no end: `await world.playEffect("base\\fx\\_library\\fire\\lib_fire_small.effect", { at: await game.player.position() })`, then press the Console's **Stop** (it restarts the Console's mod, as a package stopping). **Look:** does the fire go?
6. `await world.spawn({ template: "base\\vehicles\\sport\\v_sport1_quadra_turbo__basic_01.ent" })`. Refused with a message to spawn the vehicle by its record (#72); the game goes on.

**Second run (2026-12-27, REDnode 0.105.1, RN51c): passed, all 6 steps.** The fire on the person burns on her whole body, not at her feet; it follows her when moved; `stop()` ends it; a fire with no end goes when the Console stops; a vehicle's template is refused. #76 and #72 closed.

**First run (2026-12-27, REDnode 0.104.0, RN51c):** steps 1, 3, 4 and 6 passed; step 2's first line left out the position (corrected above; the fire then burned from her head down to her ankles); **step 5 failed: the fire stayed after the Console's Stop.** Removing the empty object that owns the effect does not end it. Fixed in 0.105.1: `world.playEffect` tells the host each effect as it starts (`fx.track`, with its operation's handle) and when it ends (`fx.untrack`), and the host kills a stopped package's effects through that handle (`effectsGone` in main.js); a save load only lets the handles go, as it ends the effects itself. Checks: scratchpad `fx76/check.mjs` (19, with the host told) and `fxm/run.sh` (5, the mock game: asked for and killed when the package stops, not while it runs, nor one already ended, the handles let go).

After: `await world.remove(p.id)`. EDGEhack's own Visuals test covers the status tag and a death on a quickhack's target.

## A vehicle's template refused (#72; REDnode 0.103.0)

REDcode's session saw `world_spawn` with `base\vehicles\sport\v_sport1_quadra_turbo__basic_01.ent` crash the game on 2026-12-16 (an access violation the same second its `vehicleCarBaseObject` initialised; seen once). The likely cause, unverified: a vehicle made from its template alone has no TweakDB record, which its vehicle code reads as it starts. Since 0.103.0, `world.spawn` (world.ts) and the MCP tool's `spawnForAgent` (main.js) refuse an `.ent` under a `vehicles` folder (where the game's own vehicles live) with a message to spawn the vehicle by its `Vehicle.*` record; `world_spawn`'s description says the same. A mod's vehicle template stored elsewhere is not caught. Whether a record spawn of a car is safe is unverified; its test is step 6 above plus a record spawn when someone needs one.

### world.speak with its slots gone from the game (2026-12-29)

EDGEweb's run (REDnode 0.106.1): REDcode's Try in Game got "scenes.play: no phase took rednode_speak_1 within 3000 ms". `archive\pc\mod\zzz_rednode_speak.archive` was there (world.speak rewrote it at 15:56), but `zzz_rednode_speak.archive.xl` was not, likely since the game folder was emptied on 2026-12-20: without it ArchiveXL never adds the slots' quest phase, so no slot can answer. Since REDnode 0.106.3, `world.speak` asks the host (`archives.installed`, names only) whether both files are in `archive\pc\mod` before it swaps, and refuses with "REDnode's speaking slots are not installed in the game ... run world.speakSetup() again, then restart the game". Installing them again (`world.speakSetup`, which writes both files into the game) is the owner's to allow.

**Installed again on 2026-12-29** at the owner's yes (given to EDGEweb about 16:18): EDGEweb pressed REDcode's Install Slots (04e6148) at 16:21 with REDnode 0.106.1 and the game running; `world.speakSetup` took 6 s for 4 slots, and `zzz_rednode_speak.archive.xl` (331 bytes) is back in `archive\pc\mod` beside the archive, nothing else there changed. The slots work after the game's next start.

### Next build's list from EDGEweb's runs (2026-12-29, REDnode 0.106.3)

| Found | Measured | What to do |
|---|---|---|
| ~~`world.bones` holds the game thread about 0.2 s a call~~ **Built in REDnode 0.107.0, to measure:** `Readable()` keeps the regions VirtualQuery found readable for a second (64 at most, bones.cpp), and the answer's `checks` gives the queries made, the ones a kept region answered and the queries' time, so the next measurement shows whether the checks were the cost; `world_bones`' description states the cost. Resolving only the asked bones was already so (the transforms are a copy and a filter); a layout cached per object waits for the measurement | On Judy (judy_default, 3 m, 69 fps): all components 272 ms (the answer's `ms`), one component and one bone 212 ms, three calls at once 217 ms each, one after another. This page had 68 to 71 ms for a person in November. The time does not fall with fewer bones, so the cost is likely in finding and checking (the VirtualQuery checks, the name lookup), not in the transforms (unverified). Polled in a loop it freezes the game in steps | A layout cached per animated object, resolving only the asked bones, and the cost stated in `world_bones`' description |
| ~~`scenes.play` can miss a scene's end after such a freeze~~ (#81) | **Not REDnode's, measured by EDGEweb the same evening:** six loops, `<fact>_done` read every 0.15 s beside `quests.watch`, a 0.24 s freeze in every other loop: the fact came about 0.2 s later in the frozen loops (7.86 s against 7.68 s), and the watch fired at the same moment each time. The next line was left out because EDGEdirector's scene holds the speaker 3 s after the words, leaving 0.23 s of room. The earlier timeouts came from the dense bone reading alone. Seen on the way: `quests.watch` calls its handler twice for each `done = 1` (same moment, same value), once for other changes; harmless, perhaps the phase sets it twice | No change needed in `scenes.play`; the backstop read proposed on #81 is not built |
| ~~`window_input` inside an iframe~~ **Built in REDnode 0.107.0** (docs/game-tests.md, "Mods' tools, frames and the TEST line: built") | Still nothing on 0.106.3 (EDGEphone's screen; EDGEmobile's MB9 steps 2 to 7 wait for it). EDGEweb found the cause (2026-12-30): the player's input goes `onInput` > `frameRouter(w)` > `router.mouse` (frames.js, #31), which dispatches into a frame in another process, while window-input.js sends with `wc.sendInputEvent` straight, so a click stops at the `<iframe>`; keys reach the inner page only once after a click on it | Send window_input's mouse, wheel, drags and keys through the same path (`inputTo` with the window's router). Keep in mind: `resolve()` and the page guard see only the `<iframe>` element, so a guarded control in an inner page is not seen by the box check (REDnode's own windows hold no iframes); `window_controls` lists nothing inside a frame, so tests use points from the picture |
| ~~The launcher's TEST line~~ **Built in REDnode 0.107.0** | Cut off after a long assistant name | The time, calls and boxes first, the name last, with a working tooltip |
| ~~`game_input` and the game's menu cursor~~ **Built in REDnode 0.107.0** (docs/game-tests.md, "The game's menu cursor: built"): the game reads it with `GetCursorPos`, and on raw mouse movement with `GetMessagePos` (found on 0.107.0's first run, mended in 0.107.1), so a `point` step answers both through the exe's own import slots; the owner's pointer never moves | Mouse moves do not move it; seen again on 0.106.3 with the game on another desktop: the menu cursor follows the real Windows pointer. It would free most of what a game session still leaves for the owner: seven of MP13's map clicks, RN20's hover, main menu steps, wardrobe and vendor screens (EDGEweb, 2026-12-30) | A `point` step that **must not move the owner's own pointer** (they work on Desktop 1 while the game runs on Desktop 2): so no SetCursorPos; likely the game's read of the pointer answered by REDnode while a play runs (a hook on its cursor read, or mouse messages to the game's window), to find by a static reading first |
| ~~`test_call` and mods' own tools~~ **Built in REDnode 0.107.0**, through the tools box (the owner's choice, 2026-12-30) | It refuses a mod's tool by name (`edgefx__swap`: "No REDnode tool ... is offered now"), as docs/mcp.md says; the owner said yes on 2026-12-29 (to EDGEweb) to EDGEfx playing, stopping and swapping its own archive in a granted session, and to Shadow Box, but neither has a route (the direct tools carry the ask flag). EDGEfx's FX34 waits on it | **Decided by the owner on 2026-12-30:** through the tools box, renamed "Tools and assistants call mods": while it is ticked, `test_call` runs any running mod's `@tool` functions by name, as the editor channel's calls go through |

### A swap's respawn beside a package's own (REDnode 0.107.1, 2026-12-30)

EDGEweb's run on 0.107.0: Shadow Box's show right after `archives_reload` with refresh left two copies of the object in one place (seen as thick eyebrows: see-through parts drawn twice). The swap's refresh respawns a package's spawns that use a swapped file inside the package (world.ts `respawn`); Shadow Box's show removed the old id and spawned its own meanwhile, and the respawn's copy reached `onRespawn` after Shadow Box had replaced its entry, so nobody removed it. **Mended in world.ts:** a package's `world.remove` of an id under respawn cancels it (its new copy goes at once, no handler is told), and a remove of an id respawned in the last 10 s takes the new copy with it (noted after the handlers run, so a handler that tidies up keeps it). Stand-in check: scratchpad `t107/respawn-check.mjs` (6). EDGEfab can mend its own side too (in `onRespawn`, remove `after` when it owns no `before`).

### Instanced meshes (#74, EDGEbuilder): the static reading so far (2026-12-30)

EDGEbuilder's #74: an instanced mesh (`worldInstancedMeshNode`, several copies of one mesh in one node entry, such as three trash cans in `exterior_-23_18_0_0`, entry 3232) cannot be hidden, outlined or picked live. Read so far, from the code only (no game run):

| Part | What is known | Source |
|---|---|---|
| Why hide and outline miss it | `ProxyOf` (worldnodes.cpp) knows render proxies for bent meshes, decals, instanced destructibles and the mesh family. `worldInstancedMeshNodeInstance` is not a `worldMeshNodeInstance`, so it gets none: `setVisible` only notes it hidden, and `highlight` refuses | REDnode |
| Where its proxies are | Not one proxy but a list: `DynArray<SharedPtr<RenderProxy>>` at +0xE8 of the node instance (its mesh at +0xB8). These are RED Hot Tools' offsets from before 2.5. An instanced destructible's moved between 2.31 and 2.5 (RHT +0x190, REDnode found +0xC8 on 2.5), so 2.51's must be read in the game | RED Hot Tools (MIT), `src/Red/WorldNode.hpp` |
| One copy | Unverified whether the list holds one proxy per copy, or per mesh part with the copies in one instance buffer. If per copy, hiding one copy is one proxy's visibility | Not read yet |
| The copies' places | `worldInstancedMeshNode` keeps one box per copy at +0x50 (`DynArray<Box>`, RHT, before 2.5); its RTTI also holds the copies' transforms buffer. REDbridge's `sector.nodes` reads the copies offline already (EDGEbuilder uses it) | RED Hot Tools; REDbridge |

**Plan (proposed):** one diagnostic build that logs `worldInstancedMeshNodeInstance`'s fields once (the class line `LogInstanceClass` has, switched on for that class only) and, at a pick of entry 3232, the length of the list near +0xE8 and each entry's vtable. One run in the game, then: (1) hide and outline the whole entry through every proxy in the list; (2) `instances` in `world.node` from the node's boxes, and picks against them; (3) one copy, if the list turns out per copy. Each step stops for its own test. Its place in the order is the owner's.

### A swap reset what V wears, and a mod's items vanished (REDnode 0.107.5, 2027-01-01)

EDGEweb's run on 0.107.4 (10:51 to 11:09, AutoSave-15): V wore EDGEfab's test watch, ring and pouch through Equipment-EX (WristLeft, FingersLeft, Waist). EDGEdirector swapped its scene's workspot archive (`zzz_rednode_ws_edgedirector.archive`), and the host reset every worn item ("refreshed what V wears (OutfitSlots.Head, Glasses, TorsoMiddle, Waist, WristLeft, FingersLeft, LegsMiddle, Feet, BodyUnder)"); the three vanished from V's body in the world while still equipped and shown in the inventory's preview, and taking them off and on again did not bring them back; only a load did. The game's own clothes stayed.

**Mended on main (the next build):** `refreshWorn(swapped)` resets only the worn items whose entity uses one of the swapped files (`world.files` on each item's entity against the swapped path hashes, as the world refresh does), and the inventory's preview only when one did. Left as before, to be safe: every item when the swapped files are not known (RED Hot Tools), when V's own entity uses a swapped file, or when no files are read for an item. The log says how many were left alone. Unverified until a game run: that a worn item's entity lists its meshes (EDGEweb can run it again: the same workspot swap with the three items on). Why a reset makes EDGEfab's items vanish at all is not known yet; a swap of EDGEfab's own archive would still reset them (EDGEfab's session may look at how its items' appearances are made).

**Narrowed by EDGEweb (2027-01-01, fresh loads, REDnode 0.107.4):** one `ResetItemAppearance` on the worn watch never makes it vanish, nor a swap with `refresh: false`, nor both; a swap with the refresh (nine resets of V's items in one frame, then the preview's nine) does. So it is the resets together, or the preview's resets, not the swap and not the item. In 0.107.5 the resets go one after another, 50 ms apart, V's then the preview's, and `archives.reload` (and MCP `archives_reload`) take `preview: false` to leave the preview alone, so a run can tell the two apart.

**Run on 0.107.5 (2027-01-01, 14:15 to 14:35, EDGEweb, ManualSave-1611; EDGEfab's watch, pouch, shades and ring through Equipment-EX):** the filter left all 8 worn items alone on a swap of an archive nobody wears ("8 left alone"); a swap of `edgefab_worn.archive` kept all four on V in the inventory, but the ring was gone in first person (the revolver's first-draw flourish, twice), with `preview: false` too, so the preview is not the cause; a load brought it back. That swap refreshed all 8, the game's own clothes too: V's own entity lists the garments' meshes, so the fallback "V uses a swapped file: every item" matched any worn item's swap. **Mended on main (92a8216):** decided per item always; V's files count only for an item whose own files cannot be read. **Open:** whether the swap itself or the reset loses the ring's first-person version; EDGEweb was asked for a swap with `refresh: false` and then a reset of the ring alone, each looked at in first person.

**Narrowed to the shades (2027-01-01, EDGEweb, fresh loads, `refresh: false` swaps then resets by `api_call`, the first-draw flourish filmed at 0.25 speed):** the swap alone, and one reset of the ring alone, leave the ring in first person; a reset of the item in `OutfitSlots.Glasses` (EDGEfab's night shades, whose first-person appearance draws nothing) makes the ring vanish in first person, alone or with others, with 1.2 s and more between resets or none, and a reset of the ring after it does not bring it back; watch then ring leaves it. Likely (unverified): resetting a face item re-runs the game's first-person hiding for V, which takes the ring with it, through the shades' FPP appearance or the ring component's name. Asked of EDGEweb: the game's own glasses reset alone (whose it is), and the shades off and on again after the reset (whether the ring comes back).

**Settled as EDGEfab's shades (2027-01-01, EDGEweb):** the ring goes in first person whenever EDGEfab's shades are reset or taken off (putting the game's own glasses on through Equipment-EX takes the shades off, and that alone drops it); the game's vest reset alone leaves the ring, so `ResetItemAppearance` as such is fine. An EDGEfab archive with an id of its own for each item's part did not change it, so EDGEfab is looking for what else the items share. Nothing for REDnode to change on this evidence; 92a8216's per-item rule already leaves the items alone when their own files are not swapped. Noted too: for 10 to 20 s after a load the outfit slots read empty and a reset does nothing, so the earlier "ring reset alone: there" and "watch then ring: there" may have been such empty resets; the "gone" results stand, and a swap's refresh in those seconds finds nothing to refresh.

**Passed on REDnode 0.107.6 (2027-01-01, 16:01, EDGEweb, ManualSave-1611, V wearing 10 outfit items: 6 of EDGEfab's, 4 of the game's):** a swap of `edge_ad_test.archive`, which none of V's items use, refreshed nothing ("10 left alone"); a swap of `edgefab_worn.archive` refreshed only EDGEfab's 6 (Mask, Glasses, Waist, WristLeft, FingersLeft, FingersRight) and left the game's vest, trousers, shoes and jumpsuit alone; the inventory's preview of V refreshed all 10, as designed (the preview is a second character, not V in the world); no crash, nothing in the faults log. **The ring in first person, answered:** the game hides an item built on a face-clothing record in first person as soon as any face-record item is put on or reset; a ring built on an outer chest record stays drawn through everything, the refresh included. The game's rule, not the refresh's, and EDGEfab's to choose the record.

**Closed (2027-01-01, EDGEweb):** EDGEfab found the ring's record was its own and mended it on its side. Nothing open for REDnode.

## Drone navigation spike: 3D voxels (built 2027-01-02)

Asked for by the owner on 2027-01-02, after the write-up on NPC navigation in 3D space (a shared doc): a test of a 3D voxel navmesh, with an enemy drone that flies round and enters combat under a simple behaviour script that controls its movement. The game's own navmesh covers walkable surfaces only (agent sizes `Human` and `Vehicle` in `NavGenAgentSize`), so free flight needs a navigation of our own. Through api and world only, no REDnode change: the **Drone navigation spike** (`apps/drone-nav-spike` 0.1.0, not in the player zip), on REDnode 0.88.0 or later.

| Part | What it does |
|---|---|
| The grid | Cells of 1.5 to 3 m in a box round V (16 to 40 m across, 10 to 24 m above V's feet, 4 m below). The edge between each pair of neighbouring cell centres is cast both ways with `world.ray` (a ray that starts inside a mesh may not hit it), over Static and Terrain, Dynamic with the switch; 128 rays in flight, since the bridge answers 256 calls a frame. A cell with no blocked edge is safe, which keeps a cell's width between the drone and anything solid; the safe cells reachable from the air 4 m above V are the graph |
| Paths | A* over the graph with six neighbours, then straightened wherever every point of the line lies in a reachable cell, each straight leg checked with a real ray (a blocked one keeps the grid's steps) |
| The drone | A drone record spawned in the air with `npc: false` (no hold, not made friendly), then `SetAttitudeTowards(V, AIA_Hostile)` with the switch. Records: Arasaka Wyvern and Octant, Militech Griffin, a friendly Phantom Liberty Wyvern |
| The behaviour script | Decides every 0.5 s: **patrol** (random reachable cells near home) until it sees V within 25 m, is in combat or is hit; **combat** (a spot 8 to 14 m from V, 2 to 9 m above V's feet, the clearest line to V of six, a new spot every 4 s, `AIShootCommand` every 2.5 s while it sees V); **evade** (when its health falls below 35 %: climb to a far, high cell out of V's sight, 5 s); back to patrol after 8 s with V more than 30 m away and out of combat |
| Moving it | Ten times a second along the path, by one of three ways: **Transform** (`world.move`, Codeware's `SetWorldTransform`), **the AI's teleport** (`AITeleportCommand`, 5 a second), **the AI's move command** (`AIMoveToCommand` to the path's next waypoint, `ignoreNavigation` on, the next once within 2.5 m). For the first two it sends a hold command first (switch) |
| What it logs | Every 2 s: the state, how far the drone was from where the last move sent it (average and most), its height above V, whether it sees V, whether the game has it in combat, its high-level state and health. Each state change, path (cells, searched, legs, length, time), hit, and its death |

Stand-in check: scratchpad `drone/check.mjs` (13: a flat ground and a building taller than the grid; the grid's rays, each way of moving never within 0.5 m of the building or below 1 m, the hold and the shot orders, a path from behind the building round it to above V, evasion at low health).

Questions the run answers: does a drone stay where a transform puts it, or does its AI or movement put it back (people: put back within 0.3 s, 2026-12-06)? Does the AI's teleport hold on a drone, and does it look smooth at 5 a second? Does a drone follow `AIMoveToCommand` with `ignoreNavigation` off its navmesh, in the air? Does the hold command stop it shooting? Does `AIShootCommand` make it fire? How long does the grid take in the real game, and does it match the buildings?

### Drone navigation spike: test

REDnode 0.88.0 or later, Drone navigation spike 0.1.0, game 2.51. Before: in the launcher switch on **Drone navigation spike (3D voxels)**; load a save; stand V in an open street with buildings round and room above; keep V's weapon holstered until step 5.

| Step | Do | Should see |
|---|---|---|
| 1 | Press **Build the grid here** (24 m, 2 m, 16 m) | The status counts up to 100 %. The log gives the rays, seconds and the reachable cells: note the time, and whether the frame rate dipped |
| 2 | Press **Spawn the drone** (Arasaka Wyvern, hostile on) | A drone appears about 8 m ahead and 5 m up, with a pink **Drone** pin. The log says hostile (set) |
| 3 | **Move by: Transform**, press **Start** | The drone flies to spots round V along cyan pins, round buildings rather than through them. **Look:** does it glide smoothly, or jump back and forth? Note the log's "off by" numbers |
| 4 | Press **Stop**, set **Move by: The AI's teleport**, **Start** | **Look:** does it move smoothly, in steps, or not at all? Note "off by" |
| 5 | Press **Stop**, set **Move by: The AI's move command to each waypoint**, **Start** | The log gives the command's state and the distance to each waypoint. **Look:** does the drone fly to the waypoints through the air, or stay, or go its own way? |
| 6 | With one of the ways that moved it, draw a weapon and shoot the drone | The log shows "drone hit", then **evade** below 35 %: it climbs away out of sight, then comes back. **Look:** does it fire at V in combat? |
| 7 | Press **Stop**, set **Pilot: The game's own AI**, **Start**, then let it fight | Nothing is moved; the log says what the drone does on its own (height, combat state): the comparison |
| 8 | Press **Remove the drone**, then switch the app off | The drone and the pins are gone |

### Drone navigation spike: first run (2027-01-02, dev PC, REDnode 0.107.7, spike 0.1.0)

**Partly run, to step 3, with the owner's notes.** Read from `rednode-mods.log`:

| Question | Answer |
|---|---|
| The grid | 25 x 25 x 11 cells of 2 m (6,875): 37,423 rays in 9.9 s (about 3,800 a second, with about 50 other mods running), 1,477 edges blocked, 4,783 cells reachable from above V |
| Transform holds? | **No.** With the hold command sent, the drone sat 0.4 to 2.1 m on average (up to 3.1 m) from where each move sent it: the game puts it back, as with people |
| Moves a second | 2 to 3.5, not 10: each tick made its calls one after another, and the decisions ran inside the tick |
| Health | Not read (`?`): the stat calls take a StatsObjectID (`Cast;EntityID;StatsObjectID`), not an entity id |
| The fight | The drone saw V at 9 m and went into combat; V killed it 11 s after the start. The second drone's script was never started, so the hovering the owner saw then was the game's own AI |
| Pins | None seen: the owner's Pins window likely had **Hide all** on |

The owner's notes: the drone dies too quickly; it mostly hovered and bobbed a little; the script should fly it close to the ground in front of V and shoot, escape up and away along a path that looks natural (not a straight line back and forth) when hit, and fly round by itself, high and low, out of combat; draw the grid's box in bright green lines with a switch.

### Drone navigation spike 0.2.0 and world lines (REDnode 0.108.0, built 2027-01-02)

**World lines**, a new call for the owner's green box (and any modder's debug drawing): `world.drawLines(segments, { color, width })`, `world.drawBox(min, max, options)` and `world.clearLines(id?)` in the package, the host's `pins.lines` and `pins.clearLines` (pins.js keeps line sets per package, gone when it stops, with the pins' solo rule and not under Hide all), the atlas page draws a solid 16 px swatch per line colour, and the plugin draws each segment as a thin screen-space quad sampling that swatch (pins.cpp, the compositor's pin loop with `quad`), clipped where it passes behind the camera (`pins::SegmentOnScreen`, four new checks in `REDnode_pins_tests`). At most 4096 segments at once. No shader change: the quad draw already took a texture region.

**Spike 0.2.0:**

| Part | Change |
|---|---|
| Speed | A mover at 20 a second (its read and its move sent together) and the brain apart, four times a second, with the player's and the drone's references kept between calls |
| Toughness | Health x1, x5 (default) or x20: `RPGManager.CreateStatModifier('Health', 'Multiplier', n)` added through the stats system, then the pool filled |
| Health | Read through the StatsObjectID; a drop of more than 1 % is a hit |
| Roam | Out of combat, it flies by itself to high cells (the top third of the reachable heights) and low cells (reachable, with the cell below not) in turn, lingers 1.5 to 3.5 s and looks round |
| Attack | Low (the low cells, at most 4 m above V's feet), in front of V (50 degrees each side of V's facing, 5 to 9 m out), strafing to the other side every 2 to 3 s (a side a wall fills gives way to the other, then a cone of 90 degrees), facing V, a shot order every 2 s while it sees V |
| Escape | On a hit (at most every 5 s): to a high cell 12 to 20 m from V, swerving 35 to 75 degrees to one side, out of V's sight if one is, at 1.4 times the fighting speed with a quick start; then hovers facing V 2 to 4 s (7 s below 35 % health) and attacks from another side |
| Flight | The path's corners made a centripetal Catmull-Rom curve sampled every 0.5 m (a stretch that leaves the reachable cells stays straight), speed that builds and eases and slows for bends, a turn rate of 150 degrees a second, banking into turns and pitching with speed (the orientation given to `world.move` as a quaternion), a 12 cm hover bob |
| Ways to move | Also **Transform, its own AI off** (`AIHumanComponent.Toggle(false)`, back on at Stop; it cannot shoot then). The hold command is now off by default |
| Drawing | The grid's box in green (`#39ff14`, 3 px) and the path as a cyan line, with REDnode 0.108.0; on an older REDnode the path shows as pins and the box not at all |

Stand-in check: scratchpad `drone/check2.mjs` (15: the green box, toughness, about 16 moves a second, roaming over 8 m of height, unit quaternions with banking, attacks in front of V and low, shots, escape up and away, never within 0.5 m of the building, the AI off and on, steering); the host's lines `drone/lines-host.cjs` (10).

### Drone navigation spike 0.2.0: test

REDnode 0.108.0, Drone navigation spike 0.2.0, game 2.51. Before: switch on **Drone navigation spike (3D voxels)** in the launcher; in the Pins window, **Hide all** off; load a save; stand V in an open street with buildings round and room above.

| Step | Do | Should see |
|---|---|---|
| 1 | Press **Build the grid here** | **Look:** is the grid's box drawn in bright green lines round V, staying put as you turn the camera? |
| 2 | Switch **Show the grid's box in green lines** off, then on | The box goes, then comes back |
| 3 | **Make it hostile to V** off; **Spawn the drone**; **Start** (Move by: Transform) | It roams by itself, high then low, with a cyan line ahead of it. **Look:** does it fly smoothly round the grid, banking into turns, rather than jumping back? Note the log's moves a second and off by |
| 4 | **Stop**, **Move by: Transform, its own AI off**, **Start** | **Look:** does it now fly the path with no pull back (off by near 0)? |
| 5 | **Stop**, **Move by: The AI's teleport**, **Start**; then the same with **The AI's move command along the path** | Note off by, and whether it moves |
| 6 | With the way that flew best: **Remove the drone**, **Make it hostile to V** on, **Spawn the drone** (Health x5), **Start** | It attacks low in front of V, strafing side to side. **Look:** does it fire at V? |
| 7 | Shoot it | "drone hit" in the log, then **escape**: **Look:** does it swerve up and away along a curve, hover watching V, then come back from another side? |
| 8 | **Pilot: The game's own AI**, **Start**, and let it fight | Nothing moved by the script: the comparison |
| 9 | Load a save, then switch the app off | The drone, the line and the box are gone |

### Drone navigation spike 0.2.0: results (2027-01-02, dev PC, REDnode 0.108.0)

**Partly run** (the owner's notes on the Current Tests page, and `rednode-mods.log`). The first start crashed in RenoDX's DLSS 5 add-on (`renodx_dlss5+0x32391d`, as the quit before it on 0.107.7), not REDnode.

| Step | Result |
|---|---|
| 1, 2 | Passed: the green box drew and went with its switch. The plugin drew 42 to 80 parts a frame (box and path). The owner saw it "follow V"; unconfirmed (from inside a 50 m box the edges barely move), to look at again |
| 3 Transform | **Fails on a drone:** it hovered in place. The read-back followed the script at first, then sat 8 to 28 m from where it was sent |
| 4 Transform, its AI off | Does not move either (`AIHumanComponent.Toggle(false)` frees nothing) |
| 5 Teleport; move command | The AI's teleport holds (0.1 to 0.7 m off) but is jumpy at 5 a second. **The AI's move command (`AIMoveToCommand`, `ignoreNavigation`) flies it smoothly in 3D**: it climbed from 1 m to 16 m above V along the path |
| 6 Attack | Failed as designed: it stayed 12 to 27 m away (the owner). The game's combat AI **interrupts** the move command ("Interrupted" in the log), and 0.2.0 sent it again only every 3 s |
| 7 Escape | Passed: toughness held (about 25 hits, 100 % to 54 %), and it escaped and came back each time |

Found on the way: with any pin shown, each `pins.camera` sent the atlas page the labels without the line colours, so the next layout dropped every line. Fixed (76ef33e) in the host.

**Spike 0.3.0** (9b9f67b, deployed 09:34 with the host fix as rednode-37): the move command by default, its state read twice a second and sent again at once when interrupted or ended (every second in a fight); the AI's teleport at 20 a second as an option; the owner's wish for a dramatic fight: dives to V's head height (the low cells, at most 3 m above V's feet) 5 to 9 m in front of V to shoot, climbs to the highest cells (up to about 30 m) 12 to 24 m away when hit, the grid 32 m high by default. Stand-in check `drone/check2.mjs` now 18 (attacks at 1.8 m, escapes at 31.9 m).

### Drone navigation spike: rounds 3 to 5 and where it stands (2027-01-02, paused)

Paused by the owner at 10:45 for EDGEweb's testing, to come back to shortly. The owner tested each round in the game; the log is `rednode-mods.log` (`[drone-nav-spike]`).

| Round (spike) | What the owner saw, and the log | What changed next |
|---|---|---|
| 3 (0.3.0) | The AI's teleport at 20 a second less jumpy but still too jumpy to use. The move command flew it, but slowly and in straight lines | The game caps a drone's Walk at 2 m/s (`BaseMovementParams.DroneWalk`, Sprint 11 m/s), and the script asked for Walk on patrol; each command aimed only 6 m ahead with a stop |
| 4 (0.4.0) | Patrol faster, looked good. It stopped at a path's end (the game stopped it 2.4 m short and said Success; the script wanted 2 m). The hostile drone only hovered: spawning had stopped the script and nothing started it again | 0.5.0 |
| 5 (0.5.0, 0.5.1) | Moved, then stopped: the game stopped it 5.5 m short of a waypoint and said Success, and the script waited to be within 5 m (0.5.1 fixed it by steering from the nearest point on the path). Then it followed paths on patrol, but zig-zaggy. The hostile drone just sat there: every move and shot command sat **Enqueued** in combat for over a minute, the combat flag set and read back true | 0.6.0, built, not yet in the game |

Checked in the game on the way: the green box stays where it was built (a yellow world pin put at its logged top corner sat exactly where its three lines meet, with V 14 m from its centre); the "following" is being inside a 50 m cage drawn through walls. The grid builds 66,000 rays in about 14.5 s for 25 x 25 x 19 cells of 2 m.

**What works:** the voxel grid, A* paths with bows into arcs, the move command (`AIMoveToCommand`, `ignoreNavigation`) flying a drone in 3D at a pace the script sets (`AIHumanComponent.SetMovementParams` for Sprint: 6 m/s patrol, 3.5 times that in a fight; the read-back matched), chaining paths at their ends (a connected path, else straight back), toughness (about 25 hits from 100 % to 54 %), the green box and the cyan path (world lines).

**What does not:** a transform (`world.move`, with or without the drone's AI component on) and the AI's teleport (jumpy at any rate) as ways to fly it; the script's commands in a fight, where the game's combat AI holds them (Enqueued) or interrupts them.

**Spike 0.6.0** (1920142, in the game as rednode-41 since 10:39 by EDGEweb's deploy with the game closed, not run yet): aim points kept until the drone is within 6 m, passes them or the game says Success (0.5.1 sent about 5 commands a second, each cancelling the last: the zig-zag); `ignoreInCombat` dropped from the move command (0.5.0 added it, likely meaning the command is ignored in combat); a new choice, **Who fights**: the game's combat AI (hostile to the game, as before) or the script only (neutral to the game, so its combat AI never starts and the script flies the fight; whether its shot orders fire then is unknown). Stand-in check: 28.

**Next, when the owner comes back to it:** (0.6.0 is already in the game) patrol (is the zig-zag gone?); a fight with each **Who fights** choice. If commands still wait in the game's combat, the routes left are the script-only fight with shots of the script's own (unknown: `AIShootCommand` without a combat target), or the game's combat movement steered through its own inputs (the drone's combat behaviour tree, not read yet). The owner's wishes stay: patrol high and low along curved paths at a good pace, never stopping at a path's end; in a fight 3 to 4 times that pace, dive to V's head height to shoot, pop up, strafe and jink, reposition for a clear shot, climb to about 30 m when hit and come back.
