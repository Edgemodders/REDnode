---
title: Tests run by an assistant
---

# Tests run by an assistant (#57)

REDcode's request [#57](https://github.com/Edgemodders/REDnode/issues/57), agreed with the owner on 2026-11-23: a Claude session in VS Code runs a test of a mod in the game by itself, while the modder watches the game in REDcode's game tab. REDcode's design page: [game-testing.md](https://github.com/Edgemodders/REDcode/blob/main/docs/design/game-testing.md). REDcode already starts and stops the game (`game_start`, `game_stop`, `game_status`). Three gaps are REDnode's, in this order:

| # | Gap | REDnode's part |
|---|---|---|
| 1 | **Into a save.** After a start, the game sits on its main menu | A list of saves and a load, as MCP tools (`game_saves`, `game_load`) and in the `rednode` package |
| 2 | **Asking every time.** Each changing MCP tool carries `anthropic/requiresUserInteraction`, so Claude Code asks before every call: twenty calls are twenty answers | A test session the player starts once, in the game, for one assistant |
| 3 | **Input.** An assistant cannot press a key or move the mouse in the game | `game_input`: keys, holds, mouse moves and clicks with times, reaching the game without the focus |

Step 4 in the order agreed with the owner on 2026-11-23 ("several days"). Started on 2026-11-25 with step 1's spike, while the owner was away. Step 1 passed in game on 2026-12-01. The owner said yes to steps 2 and 3 on 2026-12-01 and agreed step 2's shape on 2026-12-02; step 2 is built in REDnode 0.86.0 and passed in game on 2026-12-07. Step 3's spike is built in REDnode 0.89.0 and waits for its run.

## Step 1: saves and loading

The game's own load menu (2.31's decompiled `loadGameMenu`, the same calls on 2.5) asks the **system requests handler** (`inkISystemRequestsHandler`) for its saves with `RequestSavesForLoad` and hears two callbacks:

- `OnSavesForLoadReady(saves: array<String>)`: every save's name, such as `ManualSave-3`. A save's place in this list is the `saveIndex` that `LoadSavedGame(saveIndex)` takes.
- `OnSaveMetadataReady(info: ref<SaveMetadataInfo>)`: one save's details (location, quest, type, time, level, valid, modded, game version).

The handler also has `HasLastCheckpoint()`, `LoadLastCheckpoint(onlySamePlaythrough)` (the game's Continue and its quick load) and `GetLatestSaveMetadata()`. REDnode's plugin already reaches the handler through a fresh `inkMenuScenario` for its main-menu check (gamestate.cpp; it answers a weak handle), so a package can reach it the same way through `api`.

A callback needs a script object with a function of that name, so REDnode 0.74.0 adds one: `REDnodeSavesListener` (`native/scripts/REDnodeSaves.reds`). It sends each callback as a game event with a JSON text: `saves.list` (the names in the game's order) and `saves.meta` (one save's details). Nothing runs until a package registers it.

The save folders in `Saved Games\CD Projekt Red\Cyberpunk 2077` are named like the saves, and their `metadata.9.json` holds the location as a text key (`LocKey#94156`), not words.

### 57a: the spike (built)

The **Saves spike** app (`packages/overlay/apps/saves-spike` 0.1.0, through `api` and the listener only), on REDnode 0.74.0. It answers:

| Question | How |
|---|---|
| Q1. Is the handler there at the main menu and in game? | **Handler**: `IsPreGame`, `HasLastCheckpoint`, `GetLatestSaveMetadata` |
| Q2. Does `RequestSavesForLoad` answer without the load menu open, and do the details come too? | **List saves**: the listener's events, timed, and how many details arrive within 3 s |
| Q3. Do the names match the save folders, and is the list newest first? | **List saves** compares each name with a folder in Saved Games |
| Q4. Does `LoadSavedGame(index)` load the save picked, from the main menu and from a loaded game? | **Load the picked save**; the state's changes are logged with the time since the call |
| Q5. Does `LoadLastCheckpoint` continue from the main menu? | **Continue (last checkpoint)**, with or without the same playthrough |

Stand-in check: scratchpad `s57/check.mjs` (11). The script compiles with redscript-cli alone and beside Codeware, and with the game's scc.exe.

### Saves spike: test

The game on its main menu, nothing loaded yet. The Saves spike needs no permission switch.

| Step | Do | Expect |
|---|---|---|
| 1 | In the launcher, switch on **Saves spike (#57)**, open it, press **Handler** | `handler found; IsPreGame true`, whether there is a last checkpoint, the latest save's place |
| 2 | **List saves** | `saves.list: N saves` with the time; up to 5 `saves.meta` lines; the first 12 saves with their folders. Say whether the order matches the game's Load menu |
| 3 | Pick a save that is not the newest, press **Load the picked save** | That save loads (say which one loaded); the log shows `state: loading`, then `state: world` with the seconds |
| 4 | In game, **List saves** again, pick another save, **Load the picked save** | It loads from a loaded game too |
| 5 | Exit to the main menu (pause menu, Exit to main menu), press **Continue (last checkpoint)** | The last save loads, as the game's own Continue |
| 6 | In game, switch on **Continue: only the same playthrough**, press **Continue (last checkpoint)** | The last save of this playthrough loads |

### Saves spike: results (2026-11-26)

On the dev PC, game 2.5, REDnode 0.74.0 with Saves spike 0.1.0, then 0.1.1. **All six steps passed** once step 5 was understood.

| Question | Answer |
|---|---|
| Q1. The handler | Found at the main menu in 23 ms (`IsPreGame` true, a last checkpoint, the latest save's details through `GetLatestSaveMetadata`) |
| Q2. The list without the load menu | Yes: `saves.list` with **940 saves 11 ms** after `RequestSavesForLoad`. The details do **not** come with it: one `saves.meta` (the newest save) at the main menu, none in a game. The game asks for details per save as its menu shows them, so 57b reads them from the save folders' `metadata.9.json` instead |
| Q3. Names and order | All 940 names match a folder in Saved Games. The first 12 are newest first by folder time, the whole list is not (unverified why; the folder time is not the save's own time). The owner could not compare with the Load menu, which shows no names. Each load names the save it asked for, so a wrong order would show as a wrong save |
| Q4. `LoadSavedGame(index)` | Loads the save at that place in the list: ManualSave-1587 (place 3) from the main menu, V in the world 3.7 s after the call; AutoSave-17 (place 1) from a loaded game, the main menu at 1.4 s and the world at 5.0 s. It loads a modded save with no Mod Verification popup |
| Q5. `LoadLastCheckpoint` | In a game, `LoadLastCheckpoint(true)` loads the last save of the playthrough in 3.6 s (the death screen's and the pause menu's quick load call). At the main menu it does **nothing for a modded save**: the game's own Continue calls `LoadModdedSave(0)` then (`SingleplayerMenuGameController.HandleMenuItemActivate`), and `LoadLastCheckpoint(false)` only for an unmodded one |

Found on the way: a listener made at the main menu is gone in the game, since REDnode drops game objects when a save loads (`List saves failed: ... that game object no longer exists`). Saves spike 0.1.1 makes a fresh one for each list. The owner's ask from step 5 became REDnode 0.75.0's **Load modded saves without the mod check** (docs/overlay.md), passed the same day.

### 57b: the build (after the spike)

From what the spike found:

- `game.saves()` in the `rednode` package: `{ index, name, location, quest, type, time, level, modded, version }[]`, in the game's order. The names and order from `RequestSavesForLoad`, the details from each save folder's `metadata.9.json` (the game sends them only as its menu asks); the location as words (`loc.text` for its key).
- `game.load({ save })` by name or index through `LoadSavedGame`, or `game.load({ last: true })`: at the main menu `LoadSavedGame(0)` (the game's Continue for a modded save), in a game `LoadLastCheckpoint(true)`. It waits until V is in the world (or a time limit) and answers how long it took. A list is asked again before each load by name, since a new save shifts every index.
- MCP: `game_saves` (a read, no ask) and `game_load` (asks first), usable from the main menu.

### 57b: built

Built on 2026-11-30 in REDnode 0.83.0 (with 0.82.0's places by name, #63, in the same build), while the owner was away: the next item of the order agreed on 2026-11-23 that needed no answer from the owner.

| Part | Where | What |
|---|---|---|
| The host's saves | `packages/overlay/saves.js` (in `package-host.mjs`'s list) | `list({ limit })`: the handler through a fresh `inkMenuScenario`, a fresh `REDnodeSavesListener` registered for `OnSavesForLoadReady` (unregistered after), `RequestSavesForLoad`, the `saves.list` game event awaited (10 s); each save's `metadata.9.json` from `%USERPROFILE%\Saved Games\CD Projekt Red\Cyberpunk 2077` (`REDNODE_SAVES_DIR` for checks); location and quest words in one `loc.text` call. `load(target)`: by name or index (`LoadSavedGame`, the list asked again first), or `last` (`LoadSavedGame(0)` at the main menu, `LoadLastCheckpoint(true)` in a game, after `HasLastCheckpoint`); refused while the game is between screens; waits on the plugin's `ui-state` until the world was left (when in it) and came back, 120 s by default |
| The host | `main.js` | `saves` (`createSaves`), the `saves.list` and `saves.load` methods, `loadSaveFor` (the `saves` permission), `ui-state` and the `saves.list` game event passed to it, `listSaves`/`loadSave` for the MCP server |
| The package | `packages/rednode/src/game.ts` | `game.saves({ limit })` answering `{ count, saves: SaveInfo[] }`; `game.load({ save } \| { last: true }, wait, timeout)` answering `SaveLoadResult` |
| MCP | `mcp.js` | `game_saves` (read only, 20 newest by default) and `game_load` (the ask flag) |
| Permission | `PERMISSIONS` in main.js | `saves`: "loading a save: the game you are in is left, and what you have not saved is lost". Listing needs none |
| Sample | `apps/saves-spike` 0.2.0, now **Saves test (#57)** | List saves, Load the picked save, Continue, through the package's calls; asks for `saves` |

A save's details:

| Field | From |
|---|---|
| `index`, `name` | The game's list (its order, newest first) |
| `type` | The name's prefix: `auto`, `manual`, `quick`, `point of no return`, `end game` |
| `time` | `timestampString` ("14:40:12, 30.11.2026" on 2.5 in English; another language's format unverified), else the file's time |
| `location`, `quest` | `locationName`, `trackedQuest` (text keys, kept as `locationKey`, `questKey`) in the game's language |
| `questEntry`, `level`, `streetCred`, `playTime` (s), `lifePath`, `body` (`wa`/`ma`), `difficulty`, `version` (`buildPatch`), `modded`, `pointOfNoReturn`, `endGame`, `playthrough`, `position` | The same file |

A save whose folder has no readable metadata (the dev PC has an empty `AutoSave-12`) comes as `{ index, name, type, details: false }`.

Checks: scratchpad `s57b/run.sh`, 24 checks with a stand-in plugin, on the dev host and the packaged host: the list with its details and words, a save with no folder, `limit`, the listener unregistered, a load by name from the main menu, `last` at the main menu (`LoadSavedGame(0)`) and in a game (`LoadLastCheckpoint(true)`), `wait: false`, a wrong name with near names, an index past the list, no target, a load while loading refused, a package without the permission refused but listing, MCP `game_saves` and `game_load`, the ask flag on `game_load` only.

Unverified until the test: the save folders under Proton (the host reads `%USERPROFILE%` inside the prefix), and whether every name in the game's list has a folder of that name (all 940 did in the spike).

### 57b test

REDnode 0.83.0 deployed, with the **Saves test** sample (in the apps folder; not in the player zip). Start at the main menu. Claude drives steps 6 and 7 from VS Code, in a Claude Code session started after the deploy (so it sees the new tools).

1. In the Mod Manager, select **Saves test (#57)**, switch on its **saves** permission, and switch it on. Press **List saves**. Expect: "N saves" and up to 8 lines, newest first, each with its time, the location in words (such as Watson), the tracked quest, level and play time. The first lines are the Load menu's newest saves.
2. Pick the second save in the list and press **Load the picked save**. Expect: that save loads with no mod check, and the log says "from the main menu: V in the world N s after the call".
3. In the game, press **Continue (the last save)**. Expect: the game's quick load of the playthrough's last save; the log says "the last save (index none) from the game".
4. Quit to the main menu (pause menu, Exit to Main Menu) and press **Continue** again. Expect: the newest save loads, as the game's own Continue would, and the log says "index 0 ... from the main menu".
5. In the Mod Manager, switch the **saves** permission off and press **Load the picked save**. Expect: "Load failed: Allow "Saves test (#57)" to load saves in the Mod Manager first". **List saves** still works.
6. Claude calls MCP `game_saves`. Expect: the same newest saves as step 1, with no ask.
7. Claude calls MCP `game_load` with the second save's name. Expect: Claude Code asks first; after **Allow** the save loads and the answer gives the seconds.

### 57b test: first run

2026-12-01, Windows laptop, REDnode 0.83.0, steps 6 and 7 by a Claude Code session on the laptop. Every load **completed**; step 4's **screen** did not look right.

| Step | Result |
|---|---|
| 1 List saves | **Pass**: 74 saves in 384 ms, with locations, quests and levels |
| 2 Load the picked save | **Pass**, but run from a game, not the boot main menu: AutoSave-16 (index 1), V in the world 9.2 s after the call |
| 3 Continue in a game (quick load) | **Pass**: 10.8 s |
| 4 Continue at a main menu reached with Exit to Main Menu | **Load passed, screen failed**: the log says AutoSave-19 (index 0) loaded and V was in the world 9.7 s after the call (a player attached at the same second), but the player saw a loading screen with nothing drawn on it and no progress, and took it for a hang |
| 5 The permission off | **Pass** |
| 6 MCP `game_saves` | **Pass**: no ask |
| 7 MCP `game_load` by name | **Pass**: asked first; AutoSave-0 loaded in 15.1 s. Its index was 2 where `game_saves` had said 1: indexes are places in the game's list, which a new autosave shifts (the log shows AutoSave-16 at index 1, then 3, as AutoSave-18 and 19 came); the name is what `game_load` looks up, at the moment of the call |

What step 4 showed has a likely cause, not verified: at the main menu the game's own Load menu calls `PreSpawnInitialLoadingScreen(<the save's initialLoadingScreenID>)` before loading (the id is in each save's `metadata.9.json`), and its Continue for a modded save is the menu's own `LoadModdedSave(0)` (`gameuiSaveHandlingController`). REDnode calls the system requests handler's `LoadSavedGame(0)` alone, so no loading screen was made ready to draw. Step 2 was run from a game, so a load from the main menu by REDnode has shown a normal loading screen only in the Saves spike (2026-11-26, from the boot main menu). The player ended the game from Task Manager while the screen showed nothing.

### 57b: loads outside a game through the main menu (0.83.3, 0.83.4)

The game's own Load menu, at the main menu, first prepares the save's loading screen (`PreSpawnInitialLoadingScreen`, with the `initialLoadingScreenID` in each save's `metadata.9.json`), then loads with the menu controller's `LoadSaveInGame(index)`. The game's scripts never call the system requests handler's `LoadSavedGame`, which REDnode used.

**0.83.3** kept the main menu's controller (`SingleplayerMenuGameController`, at its `OnInitialize`) in a ScriptableSystem, and fell back to `LoadSavedGame` without it. **Its retest** (2026-12-01, the laptop) failed: the host logged "no title screen to load through; loading the plain way" and the world loaded behind a loading screen backdrop that never ended; F10 to hide the overlay, then Space, Enter and a click did not end it; a second load picked during it went through with "from the game". The player then said where they were: on the opening screen that waits for Space, before the main menu, where the main menu's controller does not exist yet. So the 0.83.3 test did not tell whether the ScriptableSystem would have worked at the main menu itself. Both stuck loads (0.83.0's step 4 and this one) were `LoadSavedGame` outside a game.

**0.83.4**, built the same day:

| Part | What |
|---|---|
| The plugin (main.cpp) | `REDnode_KeepTitleMenu(menu)` and `REDnode_TitleMenu()`: a weak handle to the main menu's controller, kept by the plugin (no game system needed), emptied when the game quits |
| REDnodeSaves.reds | The main menu's `OnInitialize` wrapped to keep itself; `REDnodeTitleMenu.IsOpen()` and `REDnodeTitleMenu.Load(index, loadingScreen)` (prepares the loading screen, then `LoadSaveInGame`) |
| saves.js | Outside a game, a load (by name, index, or `last`, which is the newest save as the game's Continue loads) asks `IsOpen` first and is refused when the main menu is not open: "The game is not at its main menu: on the opening screen, press Space to reach the main menu, then load (or load from inside a game)". No fallback to `LoadSavedGame` outside a game. In a game nothing changes |

The menu's own path for a modded save is `LoadModdedSave` (its mod check and popup). REDnode keeps loading with no mod check, so it takes the path an unmodded save takes, the one 0.75.0's "Load modded saves without the mod check" switch also takes (passed in game on 2026-11-26). Unverified: that `LoadSaveInGame` from the main menu itself, not its Load menu, ends its loading screen (the Load menu also plays a transition first).

Checks: the scripts with redscript-cli alone and beside Codeware and with the game's scc.exe (scratchpad `f61/check.ps1`, 0 errors in REDnode's); the mock game (scratchpad `s57b/run.sh`, 25 checks, dev and packaged host: loads outside a game go through the main menu with the save's loading screen and never through `LoadSavedGame`, and the opening screen refuses).

**Retest**, REDnode 0.83.4, Saves test with its **saves** permission on:

1. Start the game. On the opening screen that waits for Space, press F10 and Saves test's **Continue**. Expect: "Load failed: The game is not at its main menu: on the opening screen, press Space …", and nothing loads.
2. Press Space to reach the main menu, then press Saves test's **Continue**. Expect: the game's normal loading screen, then V in the game. The log says "LoadSaveInGame(0) through the main menu, its loading screen … prepared first".
3. In the game, use **Exit to Main Menu**. If the opening screen shows, press Space. At the main menu, pick another save in Saves test and press **Load the picked save**. Expect: the same normal loading screen, then V in the game.
4. In the game, press **Load the picked save** with another save. Expect: it loads as before (the in-game path did not change).

**Retest result**: **passed**, all 4 steps, on 2026-12-01 on the Windows laptop (REDnode 0.83.4). A load from the main menu itself, without the Load menu's transition, ends its loading screen and reaches the world. With steps 1 to 7 of the first run, **57b is done**. Next for #57: the owner's word on steps 2 and 3.

## Step 2: a test session

The ask before each changing call is Claude Code's own: REDnode marks those tools with `anthropic/requiresUserInteraction`, and Claude Code asks in VS Code before every one, in every mode. A test session would leave that mark off for one assistant, for a while, after the player said yes **in the game**, so no assistant can start one for itself.

Recommended shape, for the owner to agree:

| Part | Recommendation |
|---|---|
| Who | One connected assistant, named as in the Tools Manager (`claude-code`), and only the MCP client token it holds |
| How it starts | The assistant asks with a tool (`test_session_start { minutes, why }`); REDnode's own prompt window in the game shows the assistant, the reason and the end; only the player's click there starts it |
| What it covers | The asking tools of REDnode's own MCP server: `api_call`, `archives_reload`, `game_load`, `game_input`, the `world_*` changes, `game_facts_set`, `game_journal_set`, `game_teleport`. Not mod services' `@tool` calls, not attached servers (EDGEmat, EDGEhack) |
| How long | The minutes asked, 60 at most, and never past the game's exit |
| Shown | A line in the launcher with the assistant's name, the time left and **End**; the Tools Manager's recent calls mark the session's calls |
| Ended | By End, by the time, at the game's exit, or when the assistant's token is revoked |

The open question was whether Claude Code reads a tool's `_meta` again for each call or keeps it from its first tool list. The spike below answers it.

### Step 2 spike: results (2026-12-01)

A stand-in MCP server with two tools: `probe`, which carries the ask flag only while a flag file says so, and `toggle`, read only, which flips the flag. Headless Claude Code 2.1.332 sessions (`claude -p`, Haiku, both tools in `--allowedTools`) called probe, toggle, probe, in one turn and over two turns. The server ran stateless, as REDnode's does, and stateful, where toggle also sends `notifications/tools/list_changed`. Scratchpad `s2/` (`server.mjs`, `run.sh`, `run2.sh`).

| Server | Turns | Flag | Tool list read again | Second probe |
|---|---|---|---|---|
| Stateless | One | Off, then on | Never | Ran, no ask |
| Stateless | One | On, then off | Never | Refused (still asks) |
| Stateless | Two | On, then off | Never | Refused (still asks) |
| Stateful | One | Off, then on | Yes, 20 ms after the notice | Ran, no ask |
| Stateful | One | On, then off | Yes | Refused (still asks) |
| Stateful | Two | On, then off | Yes | Ran, no ask |
| Stateful | Two | Off, then on | Yes | Refused (asks) |

What it shows:

- Claude Code honours the flag in `-p` too, with the tool in `--allowedTools`: an asking tool is refused when no one can answer. So the flag holds in every mode, as REDnode's docs say.
- Against a stateless server, Claude Code reads the tool list once, at connect, and never again. A flag REDnode drops or adds is not seen until the assistant reconnects.
- Against a stateful server, a `tools/list_changed` notice makes Claude Code read the list again at once, but a changed flag counts only **from the next user turn**. Within the turn it was changed in, the old flag holds both ways.

What it means for step 2. Changing the ask flag is a weak switch: REDnode's stateless server cannot send the notice, and even with sessions, a session's end would not bring the ask back until the assistant's turn ends. Recommended instead: **one tool that never changes**.

| Part | Recommendation |
|---|---|
| The tool | `test_call { tool, args }`, always listed, with no ask flag. It runs one of the covered tools by name |
| Its check | REDnode's own: refused unless the player allowed a test session for the calling assistant's token, in the game, and the session has not ended. The refusal says to start a session or use the tool itself |
| The covered tools | Unchanged: they always ask, in and out of a session |
| Its end | Takes effect on the next call, since the check is REDnode's and not the client's |

No list change, no sessions on the MCP server, no reconnect, and it works the same in any MCP client. The rest of the proposed shape stands: who, how it starts, how long, shown, ended.

The owner agreed this shape on 2026-12-02 ("let's try your design and recommendation").

### Step 2: built

Built in REDnode 0.86.0 on 2026-12-02.

| Part | What it does |
|---|---|
| `test_session_start { minutes, why }` | An MCP tool with no ask flag. It opens REDnode's **Test session** window in the game (`packages/overlay/testask`, a built-in prompt window like the Editor request), naming the assistant, the minutes (1 to 60, 30 by default) and the reason. It waits up to 2 minutes for **Allow** or **Deny**. Asking again during a session answers the running one, with no window. After a Deny, that assistant's asks are refused for 5 minutes, so it cannot keep the window up |
| The session | Belongs to the token of the assistant that asked. For Claude Code that is its sign-in; for a package such as REDagent it is the package's token. Another assistant's `test_call` is refused. Sessions are kept in the host's memory only |
| `test_call { tool, args }` | An MCP tool with no ask flag. It runs one of REDnode's own tools that ask first, by name, with that tool's own arguments checked as the tool checks them. It is refused with no session, and from the next call after a session ends. It covers whatever REDnode tool carries the ask flag, except `mod_call`: today `api_call`, `archives_reload`, `game_load`, `game_teleport`, `game_facts_set`, `game_journal_set`, `world_spawn`, `world_remove`, `world_load`, `world_animate` and `world_weather_set`. A tool the player switched off in the Tools Manager stays off. The covered tools still ask when called themselves |
| `test_session_end` | The assistant ends its own session |
| The launcher | A red **TEST** line above the mod list for each session: the assistant, the minutes left, the calls made, and **End** |
| Ends | **End**, `test_session_end`, the session's time, a **Revoke** of the assistant's sign-in in the launcher's Settings, the game's link dropping, and the host stopping |
| Logs and the Tools Manager | Each ask, answer, call and end is a `Test session:` line in the host's log. Each call is in the Tools Manager's recent calls as `test_call: <tool>`, marked "test session" |

Code: the "Test sessions" section in `main.js` (`askTestSession`, `testSessionCall`, `endTestSession`, the IPC calls `rednode:testask:*` and `rednode:tests:*`), the three tools at the end of `build` in `mcp.js`, the launcher's `showTestSessions`. Claude Code's own permission prompt is a separate thing: in its default mode it may ask once before the first `test_call`, as for any tool, and offers "don't ask again".

Checked in the mock game with two packages as two assistants, the Test session window and the launcher driven through DevTools (scratchpad `s2b/run.sh`, 29 checks, dev host and packaged host).

### Step 2 test

On the dev PC. Claude drives it through REDnode's MCP server while you play, and the steps say what you do and what you should see.

1. Claude deploys REDnode 0.86.0, with your OK. Start the game and load a save. In the launcher's Settings, **MCP server** is on, and Claude's session is connected to REDnode.
2. Claude calls `test_call` with `game_teleport`, before any session. It is refused, and V does not move.
3. Claude calls `test_session_start` for 10 minutes, with a reason. Within a few seconds the **Test session** window shows in the game: Claude Code's name, "10 minutes", the reason and what a session allows. Press **F10**, then **Allow**. The window closes.
4. Open the launcher with **F10**. A red **TEST** line above the mod list says "Claude Code · 10 min left · 0 calls", with **End**.
5. Claude moves V a few metres with `test_call` and `game_teleport`, and calls a game function with `test_call` and `api_call`. No ask shows in VS Code for these calls, unless Claude Code asks its own question once for the `test_call` tool. V moves, and the launcher's line counts the calls.
6. Name a save to Claude, and Claude loads it with `test_call` and `game_load`. The save loads, and the session goes on (the launcher's line is still there).
7. Press **End** on the launcher's line. The line goes. Claude's next `test_call` is refused. Claude then calls `game_teleport` itself, and VS Code asks you as before: answer No.
8. Claude asks for a session again. In the game's window, press **Deny**. Claude's ask is refused, and the window closes.
9. Optional, with the Admin Tools pack: the Tools Manager's recent calls list `test_call: game_teleport` and the others, each marked "test session".

Claude reads the `Test session:` lines in the host's log afterwards.

### Step 2 test: results

Run on 2026-12-07 on the dev PC with REDnode 0.88.0 (0.86.0's test sessions, unchanged since), Claude Code driving through MCP, the owner playing. **Passed, all 9 steps.**

| Step | Result |
|---|---|
| 1 | REDnode 0.88.0 linked, V in the world (Dogtown). Claude Code's MCP link had failed at its start, with the game closed; the owner reconnected it |
| 2 | `test_call` with `game_teleport` refused: "No test session for Claude Code (plugin:edge:rednode)". V did not move |
| 3 | The Test session window showed; Allow. The answer listed the 11 covered tools |
| 4 | The launcher's red TEST line: "Claude Code (plugin:edge:rednode) · 10 min left · 0 calls", with End |
| 5 | `game_teleport` moved V 3 m, `api_call` played a UI sound on V (`GameObject.PlaySoundEvent`). No ask in VS Code. The line read 2 calls |
| 6 | `game_load` of ManualSave-1591 (the owner's choice) loaded in 5.1 s; the line read 9 min left, 3 calls |
| 7 | End: the line went. The next `test_call` was refused; `game_teleport` called directly asked in VS Code, and the owner's No stopped it |
| 8 | A second ask; Deny refused it and the window closed |
| 9 | The Tools Manager (Admin Tools 0.2.0) listed the three calls, each marked "test session" |

The host log (`rednode-overlay.log`) has every step: the ask, `allowed`, `ran game_teleport`, `ran api_call`, `ran game_load`, `session ended (the player pressed End) after 2 min and 3 calls`, the second ask and `denied`.

## Step 3: input (the spike built)

REDcode's docked game often has no focus, so input sent to Windows' focus misses it. REDnode's plugin is inside the game and already reads and blocks its input for the overlay (`input.cpp`), so the recommended route is the plugin putting key and mouse events into the game's own input, which needs no focus. A spike answers first: where the game takes its input (raw input messages, the input system's event queue), whether a synthetic event there moves V, opens a menu and fires, and whether the game reads input at all while it is not in front.

The tool's shape: `game_input { steps: [{ key: "W", hold: 2000 }, { wait: 500 }, { mouse: { dx: 200 } }, { click: "left" }] }`, played on the game thread, asking first (or covered by a test session).

### Step 3 spike: built (REDnode 0.89.0, 2026-12-07)

Built while the owner was away, at EDGEweb's nightly go under the owner's yes of 2026-12-01. Not deployed; its run needs the owner.

What the overlay already knew: the game takes its keyboard and mouse as raw input (`WM_INPUT`) on its window, and registers with the `INPUTSINK` flag, since its window also gets `WM_INPUT` while another window is in front (`RIM_INPUTSINK`, which the overlay ignores). Unverified: whether the game reads each `WM_INPUT` with `GetRawInputData`, or reads in batches with `GetRawInputBuffer`, and whether it acts on input while it is not in front.

So the spike tries three routes, and counts what the game's own code reads:

| Route | What the plugin does | What it tells |
|---|---|---|
| `raw` | Posts `WM_INPUT` to the game's window with a made-up handle (`0x7ED000xx`); a hook on `GetRawInputData` answers the game's read of that handle with the record made here, for the first keyboard or mouse | Whether the game reads `WM_INPUT` one at a time, and acts on it |
| `buffer` | Adds the record to what the game's next `GetRawInputBuffer` call reads (the hook appends it after the real ones) | Whether the game reads in batches |
| `message` | Posts the legacy `WM_KEYDOWN`, `WM_KEYUP`, `WM_MOUSEMOVE`, button and wheel messages | Whether the game still hears them (it may register `NOLEGACY`) |

`GetRawInputData` and `GetRawInputBuffer` (user32) are hooked through RED4ext's hooking at the first `input.inject` or `input.state`, and each read is counted by caller: the game's own code, or anything else (the overlay, Steam's or Discord's overlay). The first caller in the game's code is given as an offset, for a static reading later. A made-up `WM_INPUT` goes past the overlay's own handling to the game untouched.

Bridge methods (experimental, unguarded; the call that ships goes behind the ask or a test session):

- `input.devices`: the raw input devices the process registered (keyboard, mouse, gamepad), whether each targets the game's window, and their flags (`NOLEGACY`, `INPUTSINK`, `EXINPUTSINK`, `CAPTUREMOUSE`, `NOHOTKEYS`, `APPKEYS`, `DEVNOTIFY`); whether the game is in front.
- `input.inject { route, steps, sink? }`: the steps in the tool's shape above (`key` with `hold`, or `down`/`up` alone; `wait`; `mouse` with `dx`, `dy` and `over`, spread in 10 ms pieces; `click` with `hold`; `wheel` in notches), played on a thread of its own with sleeps, at most 500 steps and 60 s. A key or button left down is let up at the end. `sink: true` marks the raw records as `RIM_INPUTSINK`, input that came while another window was in front. Refused while F10's interactive mode takes the keys, or while another play runs.
- `input.state`: the counts and first callers. `input.stop`: ends a play, letting up what is down.

The parts with no game in them (key names, the timeline, the records, appending to a read buffer) are in `native/src/overlay/inject.hpp`, with 32 unit tests in `native/tests/inject_test.cpp`; the hooks and plays in `inject.cpp`. The sample **Input spike** (`packages/overlay/apps/input-spike` 0.1.0, not in the player zip) plays eleven actions by any route, after a wait of 3 s (to close F10) or 8 s (to Alt+Tab away too), and logs the counts after each.

### Step 3 spike: test

On the dev PC, a game in a window helps for steps 6 and 7. Before each play, close F10 within the wait; the log line after the play gives the counts. Claude reads the `Input spike:` lines in the plugin log afterwards.

1. Claude deploys REDnode 0.89.0 and the Input spike, with your OK. Start the game, load a save, stand V in an open place. Open F10's launcher, switch on **Input spike (#57)**.
2. Press **Devices**. **Look:** does the log list a keyboard and a mouse, each with `toGameWindow` true? Read their flags out to Claude, or let Claude read the log.
3. Route **raw**: press **Walk forward 2 s (W)**, close F10. **Look:** does V walk forward for about 2 seconds, then stop?
4. Still **raw**: **Turn right (mouse)**, then **Jump (Space)**, then **Fire (left click)** with a weapon drawn, closing F10 each time. **Look:** does V turn right, then jump, then fire once?
5. Still **raw**: **Open the map (M)**. **Look:** does the map open? Close it with Esc yourself. Then **Pause menu (Esc)**: **Look:** does the pause menu open?
6. Route **raw**, **Start after** 8 s: press **Walk forward 2 s (W)**, close F10, then Alt+Tab to another window within the 8 s so the game is not in front. **Look:** does V walk while the game is not in front (watch the game window, or the log line saying NOT in front)?
7. As step 6 with **Mark as INPUTSINK** on. **Look:** does V walk?
8. Route **buffer**: **Walk forward 2 s (W)**. **Look:** does V walk? The counts say whether the game calls `GetRawInputBuffer` at all.
9. Route **message**: **Walk forward 2 s (W)**, then **Open the map (M)**. **Look:** does V walk, and does the map open?
10. Press **Counts**. Claude reads the first callers from the log.

If V keeps walking after a play, press **Stop**, or press and let go of W yourself.

### Step 3 spike: results (2026-12-11, dev PC, game 2.51)

REDnode 0.92.1 (which carries 0.89.0's spike) beside the owner's 2.51 fork frameworks. The owner ran steps 1 to 10; Claude read the `Input spike:` lines in the plugin log.

| Step | Result |
|---|---|
| 2 to 5, route raw | **Worked**: V walked, turned, jumped and fired; the map and the pause menu opened. The game read every made-up raw input report (`rawFakeReadsByGame` 60 of 60 for the turn) |
| 6, raw, the game not in front | **Worked**: V walked with another window in front |
| 7, raw, INPUTSINK, not in front | **Worked** |
| 8, route buffer | **Nothing happened**: the game never called `GetRawInputBuffer` (`bufferCallsByGame` 0 all session), so nothing added to the buffer reaches it |
| 9, route message | **Nothing happened**: the key messages were posted, but the game takes gameplay keys and the map from raw input, not window messages |
| 10 | Counts as above; the game's own raw reads rose to 1,305 by the end |

**What it decides for #57 step 3:** raw input posted to the game's window is the route, and it works with the game in the background, so an assistant's input does not need the game in front. The buffer and message routes can go.

### Step 3: built (REDnode 0.99.0, 2026-12-15)

| Part | What it does |
|---|---|
| MCP `game_input { steps, closeOverlay? }` | Asks the player before every call, or runs through `test_call` in a test session. Checks each step, plays them, and answers when the play has ended: `played`, or `why` not, how many events went in, the time, and a note when the game did not read some. The assistant then looks with `game_image`, `game_state` or `api_read` |
| The plugin (`native/src/overlay/inject.cpp`) | Raw input only: `input.play`, `input.state`, `input.stop`. The buffer and message routes are gone, and with them the hook on `GetRawInputBuffer`. At most 64 records wait unread: a game that stops reading (a load, a hang) holds the play up rather than losing keys, and 10 s of it ends the play. Every key and button still down is let up at the end, however it ends |
| What stops a play | F10 opened, the test session's end (its time, the launcher's **End**, a Revoke, the assistant itself), the game going away |
| With F10's windows open | Refused, unless `closeOverlay: true`: they close for the play and open again after it |
| Packages | Refused in the host (`packageCallNow`): 0.97.0 and 0.98.1 let any package call the spike's `input.*` methods unasked. The Input spike app is gone |

Known limits: a menu's cursor moves by relative steps, so an assistant finds its place with `game_image`; keys do what the player's own bindings say; a controller is not played.

### Step 3 test

REDnode 0.99.0, deployed through EDGEdeck. Claude drives it over MCP; the player only allows the session and, in step 6, opens F10. Start with the game at its main menu or in a save.

| # | Who | Do | Should see |
|---|---|---|---|
| 1 | Claude | `test_call` with `game_input`, before any session | Refused: no test session. V does not move |
| 2 | Player | Allow the session Claude asks for | The launcher's red TEST line |
| 3 | Claude | Loads a save (`game_load`), reads V's place, plays W for 2 s, reads it again | V walked some metres forward; `played: true`, every event read |
| 4 | Claude | Turns the view with the mouse, jumps, opens the map and closes it, opens the pause menu and closes it, with a `game_image` after each | Each shows in the picture |
| 5 | Claude, the player in another window | Plays W for 2 s while the game is not in front | V walked; `inFront: false` |
| 6 | Player | Claude plays W for 20 s: open F10 while V walks | V stops at once. Claude's answer says the player opened F10 |
| 7 | Claude | With F10 still open: `game_input` without, then with `closeOverlay` | Refused; then the windows close, V walks, and they come back |
| 8 | Player | Claude plays W for 20 s: press **End** on the launcher's TEST line (F10 first), or let Claude end it | The play is over and `test_call` is refused |

The weather follow-up runs in the same sitting (docs/world.md, "A weather hold carried in a save: test (0.99.0)").

### Step 3 test: first run (2026-12-18, dev PC, REDnode 0.101.1)

Steps 1 to 7 passed, Claude driving over MCP with the owner allowing the session. Step 1: `test_call` refused with no session. Step 3: V walked 7.6 m in 2 s (`game_load` not used: V was moved outside with `game_teleport` instead). Step 4: the view turned and the map and the pause menu opened and closed, each seen in a picture; the jump was not checked in one. Step 5: covered by step 3, played while the game was behind (`inFront: false`). Step 6: the owner opened F10 2.6 s into a 20 s walk and it stopped at once (`the player opened F10`). Step 7: with F10 open, a plain play was refused and one with `closeOverlay` played and gave the windows back. Step 8 waits for the end of the sitting.

Found on the way: `game_saves` got no list from the game within 10 s, twice, in the same session (the `saves.list` event did not come). `game_load` with `last: true` worked. Not looked into yet.

### Step 3 test: steps 8 and on (2026-12-21, dev PC, REDnode 0.102.0)

**Step 8 passed, so the step 3 test is done** (RN46). A 40 s walk played by `test_call` stopped 1.5 s in when the owner opened F10 (`the player opened F10`), and after **End** on the launcher's TEST line the next `test_call` was refused. In the same sitting the test session was asked for again (0.101.3's give-back of the mode and 0.101.4's length field: the owner had used the field the night before with EDGEweb's session), and the archive swaps from a tool with the MCP server off passed (docs/testing.md).

### Wishes from EDGEweb's picture taking (2026-12-18)

EDGEweb took wiki pictures through these tools in a test session on 0.101.2 and hit four limits. Recorded as wishes, not agreed:

| Wish | Why it does not work now |
|---|---|
| Open the overlay (interactive mode) from a tool | **Built in REDnode 0.101.3** (the owner's yes, 2026-12-18): the MCP tool `overlay_mode`, asking first, run by `test_call` in a session. `game_input` with F10 could not do it: REDnode's own window procedure passes injected keys to the game untouched, by design, so a play cannot open F10's windows. The same build gives the mode back after a Test session answer (the F10 pressed to reach Allow left the launcher open), only after a real answer and never under the pause menu's hide; a review found four faults in the first draft (a timeout undoing the player's mode, the pause menu's hide, a mode kept across a new game, a polled answer), all fixed and checked (scratchpad `om/check.cjs`, 32) |
| Click and type inside an overlay window | Nothing presses a button in a page: `window_image` and `window_text` only read. The host could send a page input as the mock game does; to design with the owner |
| Move the game's own menu pointer | The game's menu cursor did not follow `game_input`'s mouse moves (the hub and the map; the game was not in front). REDnode plays raw mouse movement, which turns the view; the menus may read the Windows pointer instead. Unverified with the game in front |
| A short answer from the `apps` tool | Done in REDnode 0.101.3: a short line per package, the one package for an action, `detail: true` for everything |

A `wait` at the end of a play counts nothing in its `ms` (`ms` is the time of the last event), so a key then a 2500 ms wait answered 78 ms. A wait between two events counts.

#### A second sitting on 0.101.3 (2026-12-20)

The owner allowed EDGEweb a 60 minute session at 21:09. Worked as described: `test_session_start`, `overlay_mode` through `test_call` (passive to interactive and back, `was` right both ways), `apps` open, close, pin-hud and unpin-hud, the short `apps` list, `game_image` with the overlay, `window_places`, `world_spawn` and `world_remove`; two wiki pictures published. What stopped the rest, by how many pictures each holds:

| Wish | Why it does not work now |
|---|---|
| Click and type inside an overlay window (about 20 pictures) | **Built in REDnode 0.101.5** (the owner's go, 2026-12-20): `window_input` and `window_controls` (docs/mcp.md). Before it: the row above. Apps open on their start state (the Mod Editor with no mod, the UI Workbench on Inspect, the Save Manager on Details, the Mod Manager with nothing selected). A click at a point of a window, and text typed into its focused field, run by `test_call`, would open nearly all of them |
| Make a script object through `api_call` (about 30 EDGEfx pictures) | `api_call` with `fn: "$new"` answers that the class has no static function `$new`: the package's `api.$new` has no MCP form. EDGEfx plays an effect with `api.$new("PlayEffectDeviceOperation")` and `Execute(entity)`. Either `$new` in `api_call`, or `mod_call` inside a test session for packages the player names when allowing it |
| Punctuation keys in `game_input` | `{ key: "/" }` and `{ key: "Slash" }` answer "unknown key". REDcode's PairGame move is on the slash key |
| `window_controls` through `test_call` (0.101.5's first night) | `test_call` runs only the tools that ask first, and a client whose tool list was read before the build cannot see a new read-only tool until `/mcp` reconnects. Running read-only tools by name through `test_call` too would let a session use a new one the night it ships |
| Move a window by a tool | A `window_input` drag on an `rn-window`'s title bar answered "dragged" but the window stayed put: the plugin moves a window from its own title-bar drag, not from page events, and a point outside the window is refused. A move by a tool (window id and a place) would be simpler |
| Stop an app's service process | `apps` open starts a page app's service (Mod Editor, UI Workbench, Save Manager went from stopped to running) and `apps` has no stop. Whether they stop by themselves after a close is to check |
| Show World pins for a picture (2026-12-28, EDGEweb's wiki pictures on 0.105.3) | The Pins window's **Hide all** was on, and a test session cannot press it: `window_input` refuses REDnode's own windows. A tool that sets Hide all (or shows pins for the session) would let pictures of pins be taken without the owner |


### A tool's call to a mod during a test session (a wish, 2026-12-28)

From EDGEweb's EDGEdirector sitting on REDnode 0.105.1. The owner allowed a 180 minute test session at 16:22. Later EDGEdirector in VS Code asked to call its app's service through the editor channel (`POST /editor/service.call`), and that needed its own Allow in the Editor request window. The request timed out unseen three times (16:28, 16:43, 16:53) before the owner saw it. The owner's words at 17:04: "I thought granting a test session meant I didn't have to click Allow after that". Once allowed, the Allow held through closing and reopening the app, and the second play asked nothing, as designed (an Allow per tool and package lasts until the host restarts).

Why it asked: a test session belongs to one MCP sign-in (the assistant) and covers the tools that ask first, through `test_call`. The editor channel is another caller (a program on the PC that reads `editor.json`), with its own Allow per tool and package (`editorAllowed` in main.js). Nothing ties the two together.

What the caller is told now: after 5 minutes with no answer, `service.call` answers 403 with "No answer in the game: allow <tool> in the Editor request window"; a Deny answers 403 with "The player denied ...". The text differs but the status is the same, so a tool that looks only at the status reads both as denied.

Two ideas from EDGEweb, proposed, not agreed (the owner decides):

| Idea | Shape |
|---|---|
| 1. The test session can cover it | A tick box in the Test session window, off by default: "Also let tools on this PC call mods while this runs". While the session runs, editor channel service calls are allowed without the Editor request window, logged and shown in the Tools Manager's recent calls like `test_call`s; they stop when the session ends. Open: whether it also covers Try Live changes and archive swaps from tools, or service calls only (recommended: service calls only, the others keep their own Allow) |
| 2. A request that is easier to notice | While an Editor request waits, a line on the HUD (and perhaps a sound) in every overlay mode, a longer wait, and a timeout told apart from a Deny: its own status (408) and `answered: false` in the body. The three requests went unseen because the owner was not looking at the game (their words to EDGEweb), so this is no sign of a fault in the window; whether it shows in hidden mode or under a game menu is still unverified. EDGEdirector 0.0.80 words a request nobody answered on its own: if a 408 is built, tell EDGEdirector's session |

### A test session that lets tools call mods: built (REDnode 0.105.3, 2026-12-28)

The owner chose idea 1 and the 408 on 2026-12-28; the HUD line was dropped, since the requests went unseen while the owner was away from the game.

| Part | What it does |
|---|---|
| The switch | The Test session window has a switch, off at every request: "Also let tools on this PC call mods while this runs". The answer to `test_session_start` then has `toolsMayCallMods: true`, and the launcher's TEST line counts the tools' calls (`tools: N calls`) |
| What it covers | The editor channel's service calls (`POST /editor/service.call`) from any tool, with no Editor request, until the session ends; a request of that kind already waiting is let through when the session is allowed. No Allow is kept past the session. A tool and package the player denied stay denied. A tool's Try Live changes and archive swaps keep their own Allow |
| A request that waits longer | A request stays in the Editor request window for 15 minutes (was 5). A tool's HTTP call gets no answer after 280 s (Node's `fetch` gives up when no headers come in 300 s): 408 `{ ok: false, answered: false, waiting, reason }`, while the request stays up; an Allow given later is kept, so the tool's next call goes through. A Deny answers 403 with `answered: true`. The same for Try Live and archive swaps |
| Logs | `Test session: <tool> called <package>.<function> (tools may call mods in <assistant>'s session)` in the host's log, and the Tools Manager's recent calls as `editor:<tool>`, marked "test session" |

Code: `toolCallSession`, `editorRefusal`, `waitOnEditorAsk` and the changes in `serviceCallFromEditor` and `finishTestAsk` in main.js; the switch in `packages/overlay/testask`; the launcher's `showTestSessions`. Checked in the mock game (scratchpad `t1053/run.sh`, 15 checks: 408 and a later Allow, a Deny, the switch, a waiting call let through, a new tool's call with no request, a denied tool, a swap not covered, the launcher's line, a new tool asking after the session ends; `REDNODE_EDITOR_REPLY_MS` shortens the 280 s).

### A test session that lets tools call mods: test

REDnode 0.105.3 in the game, with EDGEdirector 0.0.81 or later in VS Code (main d3888f8, which reads the 408 as nobody answered; 0.0.80 calls it a failure) and its game app installed. About 10 minutes; Claude drives through MCP.

1. **Do:** with the game loaded, tell Claude to ask for a test session. **Should see:** the Test session window, with the switch "Also let tools on this PC call mods while this runs" set to OFF under the length.
2. **Look:** does the window show the switch and its note in full, with nothing cut off?
3. **Do:** press F10, turn the switch ON, then press **Allow**. **Should see:** the window closes; the launcher's TEST line shows "tools: 0 calls".
4. **Do:** in VS Code, play a cue from EDGEdirector to its game app. **Should see:** it plays with no Editor request window; the TEST line shows "tools: 1 call".
5. **Do:** tell Claude to end the session, then play a cue from EDGEdirector again. **Should see:** the Editor request window asks again (the session kept no Allow).
6. **Do:** leave that request unanswered for 5 minutes, then press **Allow**, then play the cue again. **Should see:** VS Code says "Nobody answered REDnode's request window in the game" (not a denial); after the Allow the next play goes through with no question.

### A test session's boxes: REDnode's own windows (REDnode 0.106.0, 2026-12-28)

Asked for by EDGEweb from its test session of 2026-12-28, where `window_input` refused the Mod Manager and the Pins window. The owner's words: "But why can't you click the REDnode buttons if I authorized a test session? because the whole point is that I'm not going to be at the computer when you're testing". The owner then asked for 5 or 6 boxes in the Test session window covering the whole of REDnode, REDagent included, and agreed this shape the same day.

| Box | What it opens to window_input |
|---|---|
| Look round REDnode (`look`) | The launcher, Mod Manager, Pins window, Mod log, Welcome, Task Manager and Tools Manager, and browsing in the Mod Editor, UI Workbench, API Docs and Save Manager: open, scroll, filter, select, open and close apps |
| Change mods and settings (`mods`) | Permissions other than the strong ones below (front, solo, stream, archives, calls), the launcher's settings and themes, spaces, Shared process, Restart, pins (Pin to launcher, Pin to HUD, the Pins window's sets and drops), the Mod Manager's details and bulk actions, "Use this one" for a role other than `agent`, Get, Update and Remove |
| Run code (`code`) | The Console, debuggers on players' mods, Developer mode and its folders, a mod's Debug switch and inspector, End task and Restart in the Task Manager, editing, saving, running and deleting in the Mod Editor and UI Workbench, a player's package granted `admin`, the `bridge` permission, REDagent's Allow for writing a mod's files. The Console runs code as the player does, so it can reach anything on the PC, keys included: the window says so |
| Saves (`saves`) | In the Save Manager: load, save here, new folder, rename, move, unfile, delete, the library's place, its dialogs, its keys and double-click (Enter and a double-click load a save), and dragging into a folder; the `saves` permission |
| REDagent and other assistants (`agent`) | REDagent's window (its chat and tool questions), any package that provides `agent`, a player's package granted `agent`. The session may spend $2.00 of the player's key: REDnode counts it (REDagent 0.4.8 reports each chat turn's cost with `agent.testSessionSpent`, and the broker counts mods' `agent.ask` answers), REDagent takes no new question past it, and the broker refuses mods' new questions |
| Tools on this PC call mods (`tools`) | 0.105.3's switch, moved into the list |

Always refused: REDnode's question windows (Test session, Connect, Key request, Editor request), the World pins page itself, the launcher's MCP server setting (Copy setup and Revoke with it) and Keys (drawer and line), the permissions `keys:<service>`, `mcp`, `agent` and `admin` (a grant outlasts the session), choosing who answers `agent`, the Tools Manager's switches, REDagent's Key button and each mod's limit there, a debugger on REDnode's own windows or an admin package, a player's package holding one of the player's keys, and clipboard keys. Outside a session, as before: players' own packages only.

How it holds:

| Part | What it does |
|---|---|
| The window's need | `windowInputPolicy` in main.js gives each window the box it needs at all (`WINDOW_NEEDS`, debuggers `code`, assistants `agent`, trusted packages by their grants); window-input.js refuses a window whose box is not ticked, naming the box |
| Each control's need | `data-rn-guard="<box>"` on the controls and areas that do more (the innermost guard counts, so an area's control may need a stronger box or be marked `look`; no value is `player`), and `data-rn-guard-dblclick` and `data-rn-guard-key` for one kind of event (the Save Manager's list and keys) |
| Checked twice | window-input.js checks the target before each event; then the page's own guard (preload.js, in the isolated world) checks every press, click and key as it arrives, from the host's on (answered by the page before the first event) to its off 0.5 s after the last, or by itself after 75 s. The player's own input in that moment is checked too |
| Behind the pages | `assistRefusal` in main.js refuses, while an assistant's input runs in the sending window, what its boxes do not cover: a permission (`permissionNeed`), the agent role, the Tools Manager's switches, a debugger, Developer mode and its folders, the MCP server and its setup, Revoke, Keys. So a control someone forgot to mark still cannot reach them |
| Robustness | One `window_input` per window at a time; the page's guard is sent again every 45 s during a long call and when the page reloads during it; a label and its control need both boxes |
| The session | `boxes` in the answer to `test_session_start`, with a note in words; `testSessionView` and the launcher's TEST line show them; `sessionBoxes(ctx)` gives `window_input` and `window_controls` the caller's boxes, called through `test_call` or directly. A session belongs to the sign-in that asked for it: every Claude Code session on the PC shares one saved sign-in, so they share its session and boxes too |

**Review.** A review of the first draft (2026-12-28, before any commit) found that the mods box granted every permission (a key, REDnode's tools, the assistant), the Tools Manager's switches opened with mods, REDagent's own Allow rows and its mods' limits opened with agent and its cap lived in REDagent's memory (reset by a restart), a debugger on REDnode's own windows came with code, the launcher's Restart and "Use this one" for `agent` were open with look and mods, the Save Manager's drag into a folder came with look, and the page's guard could lapse (a reload, a call past 75 s, two calls at once). Each is fixed above. A second review of the fixes (the same day) found more, also fixed: REDagent's Stop dodged the count and one turn could run past the cap (now the turn stops itself at what is left, with the Agent SDK's `maxBudgetUsd`, and Stop, the model choice, Delete and Undo are guarded); REDagent's question for a mod's tool (`mod_call`) opened with agent (now the player's); a package granted `saves`, `bridge`, `archives` or a call kept window_input open after the session (now it needs that permission's box); a call to a strong package's tools needed only mods (now the player's: `strongPackage`); the Mod Editor's and the Mod Manager's other debugger routes reached REDnode's own windows and REDagent (now refused, and a debugger window on a strong package is the player's); a call kept its boxes after the session ended (now read again before each step); a refused release left the Save Manager's drag half done (the page now hears a cancel); the title bar's Space, key and Pin to HUD needed only look (now mods). Known and left: a player's package granted `mcp` needs no box (as before 0.106.0); the Console and debuggers on players' mods can do anything the player can, which the window and the MCP tools say; the UI Workbench's service lets any package write a project (older, not an assistant's reach: none of its functions is a tool).

Checked in the mock game (scratchpad `t106/run.sh`, 28, with the review's: a key permission's switch says player and is refused with every box, the host refuses the same grant asked from the page during an input, and REDnode keeps the session's spending count and ignores a negative cost; 22 before it: no session refuses the Mod Manager and leaves a player's package open; the boxes start off; the answer lists them; look answers `window_controls` with each control's need, types in the search, refuses a pin and the Console naming the box; the page refuses a click on a guarded control during an input and lets the same click through after; with every box a pin works, a launcher setting works, the MCP server switch and the question windows stay refused; an assistant package reads the session's cap and another package is refused; the TEST line lists the boxes; after the end the Mod Manager refuses again), and 0.105.3's check (`t1053/run.sh`, 15) with the tools box.

### A test session's boxes: test

REDnode 0.106.1 (or later) and REDagent 0.4.8 in the game. About 25 minutes; EDGEweb's session (or Claude here) drives through MCP while the owner watches once. Before: a save loaded, REDnode's MCP server on, the assistant connected to REDnode.

1. **Do:** the assistant asks for a test session. **Should see:** the Test session window lists six boxes under "Also let it, until the session ends", all OFF.
2. **Look:** does the window show all six boxes with their notes, and the line "Always yours alone", with nothing cut off?
3. **Do:** tick **Look round REDnode** only, then **Allow**. **Should see:** the launcher's TEST line shows "look".
4. **Do:** the assistant types a word in the Mod Manager's search, selects a mod, then tries its Pin to HUD button. **Should see:** the search and the selection work; the pin is refused, and the assistant says it needs "Change mods and settings".
5. **Do:** the assistant turns **Hide all** on, then off, in the Pins window. **Should see:** the pins hide and show again.
6. **Do:** the assistant ends the session and asks again; tick **Look** and **Change mods and settings**. It pins that mod to the HUD and unpins it. **Should see:** both work.
7. **Do:** the assistant tries the launcher's **MCP server** switch. **Should see:** refused, as the player's alone; the switch does not move.
8. **Do:** a new session with **Run code** too: the assistant types `1 + 1` in the Console and runs it. **Should see:** the Console answers 2.
9. **Do:** a new session with **REDagent and other assistants** too: the assistant asks REDagent a one-line question in its chat. **Should see:** REDagent answers; its cost shows (well under $2.00).
10. **Do:** a new session with **Tools on this PC call mods** ticked (RN55's steps 1 to 3, folded in): in VS Code, play a cue from EDGEdirector to its game app (it may ask its own "The game will not match the preview" first: press **Play Anyway**). **Should see:** it plays with no Editor request window, and the launcher's TEST line shows tools: 1 call.
11. **Do:** end the session, play the cue again, and leave the Editor request window (EDITOR REQUEST in its title bar) unanswered for 5 minutes; then press **Allow** and play again (RN55's step 6). **Should see:** EDGEdirector says nobody answered, not a denial; after the Allow the play goes through with no question.

### Two gaps in window_input from EDGEweb's sitting (2026-12-28, REDnode 0.105.3)

Not in 0.106.0, which is built and waits for its deploy; for the build after it.

| Gap | What happens | Likely fix |
|---|---|---|
| Inside an iframe | EDGEphone's screen is an iframe: `window_controls` lists nothing inside it, and a click or drag resolves to the iframe element (`"tag": "iframe"`, `"id": "screen"`) and does nothing inside. EDGEmobile's M4 test (MB9) cannot be run by a session | Read controls in every frame (`webContents.mainFrame.framesInSubtree`, each frame's `executeJavaScript`, boxes offset by the iframe's place), and send input into a frame in another process through `frames.js`, as the player's own input goes since #31 (an offscreen window's `sendInputEvent` does not reach such a frame). The page's guard runs in the main frame only: a REDnode window must not get an iframe |
| A scroll's amount | `{ "scroll": { "x", "y", "dy": -1200 } }` and a `delta` of 400 both scrolled one notch down (`-120`). The amount is the step's own `delta`, beside `scroll`; inside the target, unknown keys are dropped without a word | Take `delta` (and `dy`) inside the scroll target too, and refuse a step or target with a key it does not know, naming it |

**From EDGEweb's sitting on 0.105.3 (2026-12-29), RN55:** with the session's switch on, REDcode's Pack and Play still opened "A tool asks to swap archives": as designed (the switch covers mods' services only; the owner chose that on 2026-12-28, archive swaps and Try Live keep their own Allow), worth a line in the guide. Left unanswered, REDcode said after 5 minutes that nobody had answered and the request stayed up, as built. Its words named the "Editor request window", while the window's title on screen is "A tool asks to swap archives": after 0.106.0 the words name the window by its title (`editorRefusal`).

**RN55 by EDGEweb's run (2026-12-29, REDnode 0.105.3, EDGEdirector 0.0.82):** steps 4 and 5 and the first half of step 6 ran as expected (EDGEdirector, EDGEfx and EDGEfab played from the editor with no question during the session; after its end "A tool asks to call a mod" came up again, the session leaving no Allow; after about 4 min 40 s EDGEdirector said nobody answered, the request stayed 15 minutes and went by itself, and a second asker queued as "1 more waiting" with its own end time). Left for the owner: steps 1 to 3 and the Allow in step 6 with the play after it. EDGEweb's finding: the window's title never says "Editor request", while REDnode's words, the wiki and other tools' messages name it so. After 0.106.0 the window carries a small EDITOR REQUEST in its title bar, so both names are on it.

**RN56's step 2, first run (2026-12-29, REDnode 0.106.1, the owner at 3840 x 2160):** not as expected. The owner's words: "the window was not draggable and the height was too tall for its location on screen and the bottom part of it was below the screen." They ticked all six boxes and allowed 5 hours, so the boxes work. Cause: one column of six boxes made the window taller than REDnode lets a question window grow (900 px), so its button row lay below its own bottom edge; and the window had no `draggable`. Fixed in REDnode 0.106.2: the boxes in two columns in a 780 px wide window (about 775 px tall in the mock game), the button row sticky at the bottom so Allow and Deny stay in view if the text is ever taller, and the window draggable by its title bar.

**The game's menu cursor (EDGEweb, 2026-12-29, REDnode 0.106.1):** with the game in front, `game_input`'s mouse moves turn the view but do not move the cursor in the game's menus (Hong Kong's map hover, RN20). So the menus read the pointer another way than raw input: Windows' own pointer and mouse messages, likely (unverified). The step 3 spike had a `message` route (WM_ messages to the game's window) beside raw input; a `{ point: { x, y } }` step that places the menu cursor that way is the candidate for the next build, which would let every menu step run without the owner.

**RN56 by EDGEweb's run (2026-12-29, REDnode 0.106.1, REDagent 0.4.8; the owner ticked all six boxes and allowed 5 hours):** eight of eleven steps as expected: 1, 3, 5, 6, 7, 8, 9, 10. Steps 3 and 6 were seen with every box on. Step 7: the MCP server switch refused ("that control is refused: only the player may change it, in any test session ..."), and it stayed on. Step 9 cost $0.42. Step 10: EDGEfab's Shadow Box played with no Editor request; the TEST line read "tools: 4 calls". Not as expected: step 2 (the owner's: the window too tall at 4K, not draggable; mended in 0.106.2). Unsure: step 4 (the search and selection work, but the refused pin needs a session with Look alone). Left for the owner: step 11 (the late Allow). What remains: deploy 0.106.2 with the game closed; then one session with Look alone (steps 2, 3 and 4), and step 11.

**RN56 passed on 2026-12-29** (REDnode 0.106.3, in the game since another session's whole EDGEdeck deploy at 16:37; the four steps left by EDGEweb's run, 17:00 to 17:09, the owner at the game). Step 2: the whole Test session window in view at 3840 x 2160, two columns, Allow and Deny visible; the owner: "yes the window was draggable". Step 3: only Look ticked, the session's boxes `["look"]`, the TEST line ends in "look". Step 4: the Mod Manager's search and selection work; Pin to HUD refused on two mods ("it needs the test session's "Change mods and settings" box, which the player did not tick"). Step 11 (EDGEfx's Play Live in place of EDGEdirector's cue): unanswered, after 280 s EDGEfx said "No answer in the game yet: the request stays in REDnode's window ... until 5:18:03 PM"; the owner pressed Allow at about 17:08, and Play Live played again after 2.4 s with no question; the window carries EDITOR REQUEST. With its other steps passed earlier the same day, **all of RN56 has passed**, and RN55 with it. Found: the launcher's TEST line is cut off on screen after the assistant's name ("Claude Code (plugin:edge:rednod…"), so the time left, the calls and the boxes do not show, and hovering gives no tooltip: for the next build.

### Mods' tools, frames and the TEST line: built (REDnode 0.107.0, 2026-12-30)

The first three items of the list from EDGEweb's runs ("Next build's list", docs/world.md), asked for by the owner on 2026-12-30 ("start building the next round of fixes"):

| What | Built |
|---|---|
| A mod's tool through `test_call` | The owner's choice of 2026-12-30: through the tools box, renamed **Tools and assistants call mods**. `test_call { tool: "<package>__<function>", args }` runs a running mod's `@tool` when the session has that box; the arguments are checked by the tool's own schema; a tool that only reads is refused (call it directly); without the box the answer names it. Each run counts in the session's calls and in `tools: n calls` beside the editor tools' calls (`testSessionCall(..., { modTool: true })`, mcp.js `test_call`) |
| `window_input` inside an iframe | window-input.js sends each event through `deps.route` first (main.js `assistRoute`): over a frame in another process the window's router (frames.js, #31) takes it as it takes the player's own; keys and characters go to the frame clicked last, Enter's text only once. A step that reached a frame answers `inFrame: true`. The box check and the page's guard still see only the `<iframe>` element: REDnode's own windows hold no iframes, and a frame from another address has no REDnode calls |
| The launcher's TEST line | Each line is kept and its words changed in place, so its tooltip stays; the words are `TEST 12 min left · 3 calls · look, mods · tools: 1 call · <assistant>`, the name last, so a long name is what gets cut |

Checks: scratchpad `t107/run.sh` (31: a sandboxed iframe's button, field, Enter and wheel through `window_input`, a click outside it, a plain page; the Counter service's `add` refused without the box and run with it, its schema, the TEST line) and `t106/run.sh` (the 0.106 guard, all passed).

### Mods' tools, frames and the TEST line: test

Claude drives it over MCP; the owner allows the session and answers two looks. Needs EDGEmobile's EDGEphone open in the game, and EDGEfab's Shadow Box or EDGEfx installed for step 3.

1. **Do:** tell Claude to ask for a test session; in the Test session window tick only **Tools and assistants call mods** and press Allow. **Should see:** the launcher's TEST line reads `TEST <n> min left · 0 calls · tools: 0 calls · <assistant>`, the time first.
2. **Look:** hold the cursor on the TEST line for a few seconds while Claude makes a call: does the tooltip with the whole line stay up?
3. **Do:** Claude runs a mod's tool through `test_call` (Shadow Box's `shadow_box__show`, or EDGEfx's play). **Should see:** it runs with no "A tool asks to call a mod" window; the TEST line counts `1 call · tools: 1 call`.
4. **Do:** Claude asks for the same tool in a session without that box (a second session with Look only). **Should see:** refused, naming the box "Tools and assistants call mods".
5. **Do:** Claude clicks an app on EDGEphone's screen with `window_input` (a point from `window_image`). **Should see:** the answer says `inFrame: true`.
6. **Look:** in a `game_image` or on screen, did the phone open the app Claude clicked?
7. **Do:** Claude types into a field on the phone's screen, if the app has one (or Frame test's field, if installed). **Should see:** the text shows in the field once, with no doubled letters. Claude ends the session.

**First run on 0.107.0 (2026-12-30, 19:28 to 19:37, EDGEweb's run; the owner had ticked all six boxes): steps 1, 3, 5, 6 and 7 as expected.** Step 1: the line read "478 min left · 16 calls · look, mods, code, saves, agent · tools: 2 calls · Claude Code (plugin:edge:rednode)", time and counts first, the name last. Step 3: `shadow_box__show` through `test_call` opened the Shadow Box with no dialog and the count went up. Step 5: `window_input` on EDGEphone's screen answered `inFrame: true`. Step 6: Night City Now opened by a click inside the phone; clicks, drags, Esc and scrolling all work there (EDGEmobile's MB9 steps 2 to 7 passed this way). Step 7: Frame test's text went in once in frame A and once in the scaled frame B; a click in the inner frame counted 1, trusted. Left: step 2 (the owner's look at the tooltip) and step 4 (a session without the tools box, for the start of the owner's next session). Noted: the Shadow Box said it could not take the mouse until Solo is allowed for it in the Mod Manager, as designed for `ui.takeMouse`.

### The game's menu cursor: built (REDnode 0.107.0, 2026-12-30)

EDGEweb found that `game_input`'s mouse moves turn the view but leave the menu cursor where the real pointer is (the Hong Kong map's hover, RN20), and the owner's rule is that a test never moves their own pointer: they work on another desktop meanwhile.

**Static reading of the 2.51 exe** (its import calls found with scratchpad `t107/iat.py`, the functions read with `cdbX64 -z`; the exe only read): of the cursor calls the exe imports from USER32, `GetCursorPos` is called from two places only, two small functions that call `ScreenToClient` with the game's window next and hand back the place (+0xa81480 in floats, +0xa814e0 in whole numbers); `SetCursorPos` from one, after `ClientToScreen` (+0xa81530); `GetMessagePos` from one window-message path (+0xa9acc7). So the menu cursor is whatever `GetCursorPos` answers the game.

| Part | Built |
|---|---|
| The step | `{ point: { x, y } }` in a full-size `game_image`'s pixels (the back buffer's; the plugin scales them to the window's client pixels); `{ point: false }` lets it go. Each point waits 50 ms before the next step, so a `{ click: "left" }` after it clicks there; a still raw mouse record goes with it, for a game that looks at the cursor on mouse input |
| The game's view | At the first point step the plugin points the exe's own import slots for `GetCursorPos` and `SetCursorPos` at functions of its own (inject.cpp `ImportSlot`, `PointSlots`): the game reads the held point; the game placing its cursor moves the held point; every other program and module, REDnode's overlay among them, reads the real pointer, which never moves. Put back when the plugin stops, only if the slots still hold REDnode's functions |
| How long | Held after the play, so a `game_image` shows the hover, until `{ point: false }`, `input.stop`, the test session's end (the host sends `input.stop` for the session whose play holds it), or the player moving the real mouse while the game is in front (more than 2 px). With F10's windows open the game reads the real pointer. A mouse moved on another desktop does not end it |
| Answers | `game_input` says `point: "held: ..."`; `input.state` gives the held point |

Checks: `REDnode_inject_tests` (the step, its refusals, a still mouse record), scratchpad `t107/run.sh` (the schema, the answer, the session's end sending `input.stop`). Unverified until the game: that the menus take the point (the reading says so), and that clicks in menus come through raw input, as the spike's clicks did.

**First run on 0.107.0 (2026-12-30, EDGEweb, the game on Desktop 2 and not in front, the owner on Desktop 1): steps 2 and 4 failed.** The point step answered "held" and the plugin logged the imports redirected and the point held, but the game's cursor stayed where it was, and a click on the map's FAST TRAVEL filter did nothing. A real move after the point made the cursor jump to the owner's real pointer (GetPhysicalCursorPos 3079, 1173; the cursor at about 3087, 1180 in the picture), so the menus read the place on mouse input by another route. **Found by reading again:** the function at +0xa9ac60 handles raw mouse movement and, for a move that is not zero, calls `GetMessagePos` and `ScreenToClient` and places the cursor there (events 0xE4 and 0xE5, one per axis); for a posted WM_INPUT, `GetMessagePos` is the real pointer when it was posted. The still record that went with a point moved nothing, since that path needs a move. **REDnode 0.107.1** redirects the exe's `GetMessagePos` slot too, and sends a move of 2 counts and its opposite with each point (in the world the view turns back). Steps 3, 5 and 6 not run.

**Second run on 0.107.1 (2026-12-31, EDGEweb, from 09:05; the game on Desktop 2, not in front): steps 1 to 4 as expected.** The log said "the game's cursor imports redirected (GetCursorPos, SetCursorPos, GetMessagePos)". A point at 2340, 736 on the world map put the cursor on the pin with its tooltip ("Bellevue Overwalk, Fast Travel"); a point and click on FAST TRAVEL turned the filter off and a second on again; a click on the hub's INVENTORY tab opened the inventory. Step 3 by numbers: the real pointer, sampled every 15 ms or so over 12 s with three points and two clicks, moved 0 px in 761 samples. Left: step 5 (the owner's hand on the mouse) and step 6 (at the session's end). The same session checked: a refreshing swap leaves no second copy of Shadow Box's object (REDnode 0.107.1's world.ts mend, as expected); world pins on a loading screen failed in its second half (V attaches while the loading bar is still up; mended in 0.107.2 by the game's loading layer, not yet in the game).

### The game's menu cursor: test

Claude drives it over MCP with the game on the owner's desktop or another; the owner allows the session and watches their own pointer.

1. **Do:** tell Claude to ask for a test session; tick nothing extra and press Allow. Open Hong Kong's map or the world map (or let Claude open it with `{ key: "M" }`). **Should see:** the map open.
2. **Do:** leave your mouse still. Claude sends `{ point: { x, y } }` on a map pin (a point from `game_image`) and takes a `game_image`. **Should see:** the answer says `point: "held: ..."`; in the picture the map's cursor is on the pin with its tooltip.
3. **Look:** did your own Windows pointer stay where you left it?
4. **Do:** Claude sends `{ point: {...} }` and `{ click: "left" }` on a menu button (the map's filter, or a tab in the inventory). **Should see:** the button acts.
5. **Do:** with the game in front, move your mouse. **Should see:** the game's cursor follows your mouse again (the held point let go; the plugin log says "the player moved the mouse").
6. **Do:** Claude holds a point again and ends the session. **Should see:** the game's cursor follows your mouse again.

**The owner's decision (2026-12-30): a test session may swap archives.** Asked after EDGEweb's `test_call { tool: "archives_reload" }` swapped one with no dialog on 0.106.3: as built since 0.86.0, and kept. The assistant's own `archives_reload` runs without asking inside a session the player allowed; tools on this PC (REDcode's Pack and Play over the editor channel) still bring up "A tool asks to swap archives", as chosen on 2026-12-28.

### A test session lost at a renewed sign-in (REDnode 0.107.2, 2026-12-31)

EDGEweb's session, allowed at 09:02 for 350 minutes, answered "No test session" from 13:15 with no "session ended" in the log. Test sessions are kept by the assistant's access token, and those live 24 h (oauth.js `ACCESS_S`): Claude Code renewed its token mid-session, and the session stayed under the old one, unusable by anyone until its time ran out (likely; the tokens were not read). **Mended in 0.107.2:**

| Part | What |
|---|---|
| main.js `testSessionKey(ctx)` | When the caller's token holds no session, a live session of the same sign-in client moves to it, with its running play, its held point and a Deny's hold, but only if that session's own token no longer works (two assistants may share one sign-in registration; a working token is another's). Logged: "carried over to its renewed sign-in". Used by `test_call`, `test_session_start`, `test_session_end` and the boxes |
| oauth.js | An access token and its refresh token share a pair id; renewing with that refresh token ends the access token issued with it, so the move happens at the first call with the new token |
| The session's end | Its timer finds the session itself, wherever it is kept now |

Checks: scratchpad `t107/oauth-check.cjs` (6: the old token ends at a renewal, the old refresh token works once, another sign-in of the same client keeps working); `t107/run.sh` and `t106/run.sh` pass. The carry-over itself is unverified until a session outlives a token in the game.

### REDnode 0.107.2 in the game: results (2026-12-31, EDGEweb's runs; the owner's deploy at 13:51)

| Test | Result |
|---|---|
| World pins on a loading screen | **Passed** (13:57): no pin while the loading screen and its bar were up; they came back with the world |
| UI Workbench 0.4.3, To source on the quest tracker | **Passed** (13:58 to 14:00): the copy looks like the original (the quest's name above the objective, the exclamation mark on its icon, the small text in place); a changed name showed after Run. The picture is in the EDGEweb wiki (dfa46f09) |
| The game's menu cursor, step 6 | As expected (14:20): with a point held in the pause menu, ending the session logged "Input: the held point is let go (stop)" in the same second. Left: step 5, the owner's |
| Mods' tools, frames and the TEST line, step 4 | As expected (14:27): with only the Saves box ticked, `shadow_box__show` through `test_call` was refused, naming the box "Tools and assistants call mods". Left: step 2, the owner's look |
| A session carried over a renewed sign-in | Not seen yet: the 13:55 session ran 25 minutes with 95 calls and no renewal |

Found while driving menus, for a later build:

| Found | What to do |
|---|---|
| A `{ click: "left" }` with the default 60 ms hold buys no perk on the perk screen; 200 ms does | The perk screen wants a press held a while: say so in `game_input`'s description (a `hold` of 200 ms or more for the game's own buttons), or raise the default for clicks |
| After a click on a perk, the first point step does not always move the highlight; a second one does | Likely the menu reads the cursor on the next raw move only after its own click handling: a point could send its small move twice, a frame apart (unverified) |
| `game_saves` timed out once ("no list of saves within 10 s") just after a new save with the Save screen open | The game's list of saves may be busy while it writes one: a second try after a moment, or a longer wait right after a save (unverified) |

**The game's menu cursor: passed (2026-12-31).** Step 5 by the owner on REDnode 0.107.2: with EDGEweb's point held on the BODY perk screen since 14:28, the owner moved the mouse with the game in front, and the game's cursor followed it again ("Yes, it's on a perk tree screen as normal and the cursor works as it did before"); the log at 14:31:35: "Input: the player moved the mouse: the held point is let go". On a perk screen rather than the map the step names. With steps 1 to 4 and 6 by EDGEweb's runs, all six steps have passed.

**Mods' tools, frames and the TEST line: passed (2026-12-31).** Step 2 on REDnode 0.107.2, about 16:36, run by EDGEweb with the owner's cursor held still on the TEST line: the tooltip stayed up, whole and unchanged, for about 40 seconds while the calls went 39 to 42 and the minutes 285 to 284 (who, the end time, the boxes, "REDagent up to $2.00", "For: ..."). With steps 1, 3 to 7 by EDGEweb's runs, all seven have passed.

Noted from that run, for a later build:

| Found | What to do |
|---|---|
| The tooltip closes when the game loses focus, the cursor still drawn on the line | As designed (EDGEweb and the owner agree): nothing |
| A `window_input` hover, then a wait, left no tooltip in a `window_image` taken straight after | A hover that holds until the next step or call (a `{ hover, hold: true }`), so a script can photograph a tooltip without the owner |
| The mod remove-doors logs "world.setVisible ... not streamed in" as an ERROR every 10 s | A repeated refusal of the same kind could log once, then quietly count (the mod's own retry) |

**sound_trace and unnamed events (EDGEweb, 2026-12-31):** event 4074177262 (`sa_airdrop_package_land`) has no name in the catalogue, so a `match` of "airdrop" finds nothing though the game posts it. For a later build: also hash the match text with Wwise's FNV-1 (lower case) and compare it with each event's id, so an unnamed event matches by its full name.

**A tip for first-person checks (EDGEweb, 2027-01-01):** moving the first-person camera (`GetFPPCameraComponent` on the player, then `SetLocalPosition` and `SetLocalOrientation` through `api_call`) shows V's first-person body from outside, so a check of what V's hands and arms wear in first person takes a minute, not a filmed weapon flourish.
