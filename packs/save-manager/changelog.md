# Save Manager for REDnode changelog

What changed in each release of the Save Manager pack, for its Nexus page and its GitHub release. The same rules as REDnode's own changelog (`docs/changelog.md`): a line under **Unreleased** with each change a player would notice, grouped **New**, **Changed**, **Fixed**, **Other**; before a release, rename **Unreleased** to `## <version> (<date>)`, with the version from `pack.json`. `npm run release:pack` stops if that version has no section. Each released section also has a short Nexus summary under its heading (`<!-- nexus` ... `-->`, one plain line per change, at most 120 characters), as `docs/changelog.md` describes; the release workflow posts it and stops without it.

## Unreleased

## 0.1.3 (2026-12-30)

<!-- nexus
Needs: REDnode 0.84.0 or later; the test session guards need REDnode 0.106.0
Changed: in a REDnode test session, an assistant loads, saves, deletes or moves saves only with the Saves box
-->

### Changed

- In a test session you allow in REDnode 0.106.0 or later, an assistant may load, save, delete or move saves in Save Manager only if you ticked the **Saves** box; with **Look round REDnode** alone it can browse and select. Double-click, Enter and dragging into a folder count as changes too.

## 0.1.2 (2026-12-01)

<!-- nexus
Needs: REDnode 0.84.0 or later, game 2.5
New: the game's saves like files in File Explorer: All saves, Unfiled, and folders of your own
New: Large icons with the game's own pictures, or Details with sortable columns
New: Save here saves the game you are in into a folder, with a name of your own
New: Load (it asks first in a game), Rename, Move to, drag and drop, Remove from folder
New: Delete removes a save from the game after a confirmation; your saves are never moved or changed
New: Library… keeps your folders and names in a folder you pick, on any drive
-->

### New

- **Save Manager**, opened from REDnode's launcher (F10): the game's saves like files in File Explorer. **All saves** lists every save the game has, newest first; **Unfiled** the ones in none of your folders; under **Folders**, folders of your own, as deep as you like.
- **Large icons**: each save as the game's own picture of it, with its name underneath; **Details**: a list with columns for name, date, location, quest, level, play time, type, size and the game's name for the save, sorted by a click on a column.
- **Save here**: in a game, saves it as a new manual save in the folder you are in, with a name of your own.
- **Load** (or a double-click): in a game it asks first, since what you have not saved is lost; at the main menu it loads at once.
- **Rename** (F2), **Move to…** or drag and drop onto a folder, **Remove from folder**, **New folder**.
- **Delete** (Del), after a confirmation dialog: a save is deleted from the game, as its own Load menu deletes one, and cannot be brought back; a folder only from Save Manager, its saves kept in Unfiled.
- The saves stay in the game's save folder, untouched: the folders and names are Save Manager's own library, one file. **Library…** keeps it in another folder, such as another drive or a synced folder, without showing any other file.
