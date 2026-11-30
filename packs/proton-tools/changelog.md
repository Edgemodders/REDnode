# REDnode Proton Tools changelog

What changed in each release of the Proton Tools pack, for its Nexus page and its GitHub release. The same rules as REDnode's own changelog (`docs/changelog.md`): a line under **Unreleased** with each change a player would notice, grouped **New**, **Changed**, **Fixed**, **Other**; before a release, rename **Unreleased** to `## <version> (<date>)`, with the version from `pack.json`. `npm run release:pack` stops if that version has no section. Each released section also has a short Nexus summary under its heading (`<!-- nexus` ... `-->`, one plain line per change, at most 120 characters), as `docs/changelog.md` describes; the release workflow posts it and stops without it.

## Unreleased

## 0.1.0 (2026-11-30)

<!-- nexus
Needs: REDnode 0.75.0 or later, game 2.5 under Proton
New: Proton Tools, opened from REDnode's launcher (F10): Check, Paths, Logs and Modding from Linux
New: Check: Proton, the prefix's Visual C++ runtime, RED4ext, redscript, Codeware, REDbridge, and a report to copy
New: Paths: every folder in its Windows and Linux form, the prefix's drives, and a path converter
New: Logs: RED4ext, redscript and REDnode's logs in the game
New: Modding from Linux: the fixes and commands, filled in with your own paths
-->

### New

- **Proton Tools**, one app with four tabs, for Cyberpunk 2077 under Proton on Linux. It only reads.
- **Check:** where the game runs (Wine and the Linux kernel, the Proton version from the prefix), the prefix's Visual C++ runtime (RED4ext's error 998 when too old), RED4ext and its plugins, redscript (0.5 or 1.0, and whether the last compile passed, with the redscript 1.0 and Codeware clash named), Codeware, REDnode's version and drawing path, and REDbridge (whether it carries its own .NET). **Copy report** puts it all on the clipboard.
- **Paths:** the game folder, REDnode, its apps, settings and data, the logs, mod archives and shared keys, each in its Windows and Linux form with Copy; the prefix's drives; a converter both ways through Wine's own `winepath`.
- **Logs:** the newest RED4ext, redscript, REDnode plugin, overlay host, mods and REDswap logs, with Reload and Copy.
- **Modding from Linux:** Visual C++ 2022 in the prefix (protontricks, or Microsoft's installer through Proton's wine), Steam's launch option, redscript 0.5.32, and REDbridge from a Linux terminal, each filled in with this machine's paths.
