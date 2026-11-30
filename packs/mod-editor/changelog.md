# Mod Editor for REDnode changelog

What changed in each release of the Mod Editor pack, for its Nexus page and its GitHub release. The same rules as REDnode's own changelog (`docs/changelog.md`): a line under **Unreleased** with each change a player would notice, grouped **New**, **Changed**, **Fixed**, **Other**; before a release, rename **Unreleased** to `## <version> (<date>)`, with the version from `pack.json`. `npm run release:pack` stops if that version has no section. Each released section also has a short Nexus summary under its heading (`<!-- nexus` ... `-->`, one plain line per change, at most 120 characters), as `docs/changelog.md` describes; the release workflow posts it and stops without it.

## Unreleased

### New

- **Mod Editor**, opened from REDnode's launcher (F10) or with **Edit** on a mod in the Mod Manager: a code editor for a REDnode mod's files (JavaScript, HTML, CSS, JSON), with each mod's files in a tree and open files in tabs.
- Errors as you type: JavaScript and JSON are checked as you type, underlined at the error and named under the log.
- **Save** (Ctrl+S) writes the file and runs the change: a running mod restarts and its open window reloads. **Save all** (Ctrl+Shift+S) saves every changed file.
- **Run** and **Stop** switch the mod on and off. **Debug** restarts it with Node's inspector and opens its debugger in the game once the inspector starts (it waits up to 45 seconds, counting in the status line); **Inspect page** opens DevTools for its window.
- The mod's own log, live, under the editor.
- **New mod**: a page app, a Node mod, a HUD widget or a service, each a working mod from the start, made in `Documents\REDnode\Mods`.
- An installed mod is copied to `Documents\REDnode\Mods` before editing (asked first), and the copy runs instead of it, so the installed files, and EDGEdeck's library, stay as they are.
