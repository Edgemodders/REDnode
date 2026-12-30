---
title: Save Manager
---

# Save Manager for REDnode

**Save Manager for REDnode** is an optional app pack (`packs/save-manager`, released on its own Nexus page, [mod 39757](https://www.nexusmods.com/cyberpunk2077/mods/39757)) that shows the game's saves like files in Windows File Explorer: your own folders, the game's screenshot of each save as a large icon, a details list with sortable columns, and saving the current game into a folder with a name of your choosing. Asked for by the owner on 2026-12-01, to release with REDnode's next release, on the saves and loading of #57 (57b).

Status: **SM1 passed in game** on 2026-12-01 (dev PC, REDnode 0.84.0, Save Manager 0.1.0 to 0.1.2, all 11 steps; [results](#sm1-test-results)). **Released** on 2026-12-01 as Save Manager for REDnode 0.1.2, with REDnode 0.84.0 and Mod Editor 0.3.0 (run 46712783956): [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/39757) and the [GitHub release](https://github.com/Edgemodders/REDnode/releases/tag/v0.84.0).

## Using it

Needs REDnode 0.84.0 or later. Install the pack (its zip goes into the game folder), start the game, press **F10**, switch **Save Manager** on in the Mod Manager and allow its **saves** permission.

| To | Do |
|---|---|
| See every save | **All saves**, newest first; **Details** at the top right for a sortable list |
| Make a folder | Open **Folders** or a folder, press **New folder** |
| File saves | Drag them onto a folder (in the tree, a folder tile or a folder row), or **Move to…**; **Remove from folder** puts them back in **Unfiled** |
| Name a save | **Rename** (F2): Save Manager's own name; the game's name for the save does not change |
| Save the game you are in | In a game, open a folder and press **Save here**; give it a name |
| Load | Double-click, or **Load**: in a game it asks first |
| Delete | **Del** or **Delete**: a save is deleted from the game after a confirmation, and cannot be brought back; a folder only from Save Manager, its saves back in Unfiled |
| Keep your folders elsewhere | **Library…**: a drive or a folder (a synced one backs it up); **Back to the default** returns to REDnode's data folder |

Keys: Enter opens or loads, F2 renames, Del deletes, Backspace goes up, Alt+Left goes back, Ctrl+A selects all.

## What it is, and what it is not

| | |
|---|---|
| The saves | Stay where the game keeps them, untouched: Save Manager never moves, copies or changes a save. It shows them, makes new ones and deletes them through the game's own calls |
| The folders | Virtual: a library of folders, names and notes, one JSON file. A save sits in at most one of your folders, like a file. **All saves** lists every save the game has, newest first; **Unfiled** the ones in no folder |
| Disk | The main view never shows files or folders on disk. A separate picker, in the settings, chooses where the library file is kept: another drive or a synced folder backs it up or shares it between PCs |
| Names | A save's name in Save Manager is its own; the game's own name (`ManualSave-12`) and the save are not changed |

## The decisions (the owner, 2026-12-01)

| # | Question | Decided |
|---|---|---|
| 1 | Picking a drive or folder | Where the library file is kept, in a separate picker; the main view shows only saves and virtual folders |
| 2 | Delete | Deletes the save from the game, through the game's own call, after a confirmation dialog; it cannot be undone. **Remove from folder** only unfiles it |
| 3 | Saves the game makes (autosaves, quick saves, the 954 already on the dev PC) | **All saves** lists them all, **Unfiled** those in no folder; each save in at most one folder |
| 4 | Loading | Double-click or **Load**: in a game it asks first (what is not saved is lost); at the main menu it loads at once |
| 5 | Name | **Save Manager for REDnode** (the owner's naming), id `save-manager`, Nexus page 39757 |

## What the game gives (read 2026-12-01)

| Need | The game's way |
|---|---|
| Thumbnails | Each save folder holds `screenshot.png`, the game's picture at save time, 456 x 256 (about 120 KB), beside `sav.dat` (about 6 MB) and `metadata.9.json` |
| A save of the current game | The Save menu's `GetSystemRequestsHandler().ManualSave("ManualSave-")`, after `GameInstance.IsSavingLocked(game, out locks)` and `HasFreeSaveSlot("ManualSave-")`; the result comes as the handler's `OnSavingComplete(success, locks)` |
| Delete | The Load menu's `DeleteSavedGame(index)` (the index in the list `RequestSavesForLoad` gave); the result as `OnSaveDeleted(result, index)` |
| List, load | 57b's `game.saves()` and `game.load()` (REDnode 0.83.4) |

## Phases

| Phase | What it builds |
|---|---|
| **SM1** | In REDnode (0.84.0): `game.save()` (in a game only: refused while saving is locked or with no free slot; answers the new save's name once the game says it is saved), `game.deleteSave(name)` (the list asked again just before, so the index is the game's current one; answers once the save is gone from the list), each save's `size` and `screenshot` in `game.saves()`, the `saves` permission covering making and deleting, the listener script's two callbacks. In the pack: the explorer window (tree, large icons, details, folders, Save here with a name, Load, Rename, Move, Delete with its dialog, the library location picker) and its service (the library file, the picker's drives and folders) |
| **SM2** | Fixes from the test, the Nexus page text and brand images, the docs page with pictures, the release with REDnode and Mod Editor 0.3.0 |

Unverified until SM1's test: that `DeleteSavedGame` on the system requests handler takes the same index as the Load menu's (a wrong index would delete another save, so the first test deletes a save made for it, and REDnode checks the list after); whether the game's screenshot for a save made while the overlay shows includes the overlay (it does not: SM1 test, step 6).

## SM1: built

Built on 2026-12-01.

| Part | Where | What |
|---|---|---|
| Saving | REDnode 0.84.0: `save` in `packages/overlay/saves.js`, `game.save()` in game.ts | In a game only. `GameInstance.IsSavingLocked` first (refused with the lock reasons, such as Combat), then in one step `HasFreeSaveSlot("ManualSave-")` (refused when false), the listener on `OnSavingComplete`, and `ManualSave("ManualSave-")`; the answer waits for the game's callback (30 s), then for a new `ManualSave-` name in the list (5 s): `{ save, seconds }` |
| Deleting | `deleteSave`, `game.deleteSave({ save })` | At the main menu or in a game. In one step, the list asked for (`requestNames`), the name's index, the listener on `OnSaveDeleted` and `DeleteSavedGame(index)`; after the game's answer the list is read again: the save must be gone and every other save still there, else it throws, and a lost other save is logged as a warning |
| The list | `filesOf` in saves.js | Each save's `size` (`sav.dat`) and `screenshot` (the full path of `screenshot.png`, or null) |
| The script | `REDnodeSavesListener` in REDnodeSaves.reds | `OnSavingComplete(success, locks)` sends `saves.saved` with `{ success, locks: [reasons] }`; `OnSaveDeleted(result, idx)` sends `saves.deleted` |
| The permission | main.js | `saves` now covers making and deleting saves too (its description says so); `saves.save` and `saves.delete` refuse a package without it |
| The pack | `packs/save-manager`: `pack.json`, `changelog.md`, `apps/save-manager` (`index.html`, `app.js`, `service.mjs`), `nexus/` | The explorer: a tree (All saves, Unfiled, Folders and the player's folders), the path, Back and Up, search, Large icons (the game's screenshot at 228 x 128, loaded as a `file:` URL) and Details (nine columns, sorted by a click), selection with Ctrl and Shift, Enter, F2, Del, Backspace, Alt+Left, Ctrl+A, drag and drop onto a folder (tile, row or tree), and the dialogs (Save here's name, New folder, Rename, Move to, Delete, Load in a game, Library) |
| The library | `service.mjs` | One JSON file (`Save Manager library.json`): folders `{ id, name, parent }` and saves `{ folder, title }`, written through a temp file. In the package's data folder, or a folder the player picks (`settings.json`); the picker's `drives()` and `folders(dir)` list drives and folders only, never files. **Keep it here** copies the library there (a library already there kept as `.bak`), **Use the library there** switches to it |
| Nexus | `packs/save-manager/nexus` | `nexus.json` for page 39757 (pulled: Nexus's empty template), `description.bbcode`, brand images from `brand/source.html` (rendered with `--disable-gpu`), README |

Checked outside the game: the scripts with redscript-cli alone and beside Codeware and with the game's scc.exe (0 errors in REDnode's); 57b's mock check with saving and deleting (scratchpad `s57b/run.sh`, 34 checks on the dev and packaged host: the lock refusal with its reason, a save named from the list, the list's size and screenshot, a delete by the index asked just before, the list after, an unknown name, the permission refusals, no save at the main menu); Save Manager's page in the mock game (scratchpad `sm1/run.sh`, 23 checks on the dev and packaged host: All saves with the game's picture from its folder, Details' columns and sorting, New folder, Move to, Unfiled, Rename, Save here into a folder with a name, Delete through the game with the warning, Load asking first in a game, a deleted folder's saves back in Unfiled, the picker's drives and folders and no files, the library moved).

**Save Manager 0.1.1** (2026-12-01, from the test's step 4): dragging did nothing in the game. The web's drag and drop hands a drag to Windows, which never sees an overlay window (it draws off screen), so it never started; the mock check had not dragged. 0.1.1 drags with the page's own pointer events: a press on an item and a move of 6 px start it, a label follows the pointer, the folder under it (tile, row, tree, or the view for the folder shown; not All saves) lights up, and release drops. Also: the library's calls that take `null` on purpose (unfile, the top, Unfiled, the default place) are marked optional, since the service's argument check took `null` as missing (Remove from folder would have failed). The mock check now drags with real mouse events and presses Remove from folder (26 checks).

**Save Manager 0.1.2** (2026-12-01, from steps 9 and 10): the library picker opened in Save Manager's own data folder with only `..` to leave it, so no other drive could be reached. It now has a button per drive and **Documents** and **Default** shortcuts, a path field to type or paste a folder into (Enter opens it), **Up**, and **New folder** (an inline name field, since `prompt()` does nothing in Electron); it starts in Documents while the library is in the default place, and the main button reads **Keep it in this folder**. Step 9 found a wait before the load: the status line after a load now gives the time from the press and the game's own load time, the rest being the game's list asked for first (941 saves on the dev PC). The mock check drives the picker through its buttons (32 checks).

## SM1 test

REDnode 0.84.0 and the pack's `save-manager` app copied into the game's apps folder, in a loaded save. **Make a throwaway manual save first** in the game's own Save menu, to delete in step 8: the first delete through Save Manager must be of a save you do not need.

1. F10. In the Mod Manager, select **Save Manager**, switch on its **saves** permission (Allowed), and switch it on. Expect: its window, on **All saves**, with every save as the game's picture, newest first, each with its location and date underneath.
2. Pick **Details** in the choice at the top right. Expect: a list with Name, Date, Location, Quest, Level, Play time, Type, Size and Game name. Click **Size**, then **Name**: the list sorts by each. Go back to **Large icons**.
3. Click **Folders** in the tree, press **New folder**, name it `Playthrough A`, **Make it**. Expect: the folder, in the tree and the view.
4. Click **All saves**, select two saves (Ctrl+click), and drag them onto **Playthrough A** in the tree. Expect: they show in Playthrough A, and no longer in **Unfiled**.
5. In Playthrough A, select one and press **Rename** (or F2); name it `Before the heist`. Expect: the new name under its picture; the Details' Game name column still shows the game's own name.
6. Still in Playthrough A, press **Save here**, name it `Made by Save Manager`, **Save**. Expect: a moment's wait, then the new save in Playthrough A with its picture and name. Say whether the picture shows the game, or Save Manager over it.
7. In the game's own Load menu (Esc, Load game), check that the new save is there. Come back with F10.
8. In **All saves**, find the throwaway save from before step 1 and select it. Press **Delete**. Expect: a dialog that it will be deleted from the game and cannot be undone. Press **Delete from the game**. Expect: it is gone from All saves, and from the game's Load menu; no other save went (the status line would say so).
9. Select a save and press **Load** (or double-click). Expect: a dialog asking first; **Load** loads it with the game's loading screen.
10. Press **Library…**, go to another drive or folder in the picker (only folders show), press **Keep it here**. Expect: the status line names the new place, and the folders are unchanged. Open the picker again and press **Back to the default**.
11. Select **Playthrough A** in Folders and press **Delete**, then **Delete**. Expect: the folder goes, and its saves are in **Unfiled** again, not deleted.

### SM1 test: results

**Passed** on 2026-12-01 on the dev PC (REDnode 0.84.0), all 11 steps, with two fixes during the run: Save Manager 0.1.1 (step 4: dragging never started, since the web's drag and drop hands a drag to Windows, which never sees an overlay window; now the page drags with pointer events) and 0.1.2 (step 10: the library picker could not leave Save Manager's data folder; now drives, shortcuts, a path to type, Up and New folder). Step 6 saved in 1.1 s; step 8's delete (12:34:28, index 0) was checked against the list after; step 9's load reached the world 5.1 s after the game's call, with a wait before it that the player noticed (the game's list of 941 saves asked for first; 0.1.2's status line gives both times). A later load with 0.1.2 felt faster to the player, with no change to the load itself (unverified why: the game may answer its list faster once it has read it). A save made from Save Manager gets the game's own picture without the overlay ("My Save 1", checked by the player on 2026-12-01): the game takes its screenshot from its own frame, before REDnode draws.

## Save Manager 0.1.3: the test session's guards (check)

Save Manager 0.1.3 carries REDnode 0.106.0's test session guards (its controls name the Saves box), nothing else. REDnode 0.106.3 or later in the game, Save Manager 0.1.3 switched on in the Mod Manager with its **saves** permission allowed, a save loaded, and an assistant connected to REDnode. Steps 1 to 5 change nothing; step 6 makes a save and step 7 deletes it, each by the owner's word for that step. RN58.

1. **Do:** the assistant asks for a test session; tick **Look round REDnode** only and press **Allow**. **Should see:** the launcher's TEST line shows look.
2. **Do:** the assistant opens Save Manager and clicks one save. **Should see:** the save is selected and its details show.
3. **Do:** the assistant presses **Save here**. **Should see:** refused, naming the Saves box; no save is made.
4. **Do:** the assistant double-clicks a save. **Should see:** refused, naming the Saves box; nothing loads.
5. **Do:** the assistant drags a save onto a folder in the tree. **Should see:** refused; the save stays where it was in the library.
6. **Do (makes a save: the owner's word first):** end the session; a new one with **Look** and **Saves** ticked. The assistant opens a folder of its own and presses **Save here** with a name of its own. **Should see:** a new save in that folder.
7. **Do (deletes a save: the owner's word first):** the assistant selects that new save, presses **Delete** and confirms in the dialog. **Should see:** the save is gone from the game's list.

**Passed on 2026-12-30** by EDGEweb's run in the game, 13:17 to 13:21, REDnode 0.106.3, all seven steps: with Look alone a click selected a save and lit Load, Rename, Move to and Delete; Save here, a double-click and a drag onto "Dogtown Saves" were each refused ('it needs the test session's "Saves" box, which the player did not tick'), the saves staying at 961 and the folder at 2; with Look and Saves, Save here in a new folder made "RN58 test save (ManualSave-1609)" in 0.7 s (962), and Delete, confirmed in a dialog naming that one save, took it away again (961, AutoSave-18 newest); the empty folder was removed after. Steps 6 and 7 by the owner's yes of 2026-12-30.
