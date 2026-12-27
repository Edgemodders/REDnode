# REDswap changelog

What changed in each release of REDswap, for its Nexus page (mod 36172) and the GitHub release it is attached to. REDswap has its own version, in `native/redswap/redswap.json`, apart from REDnode's. The same rules as REDnode's own changelog (`docs/changelog.md`): a line under **Unreleased** with each change a player or modder would notice, grouped **New**, **Changed**, **Fixed**, **Other**; before a release, raise the version in `redswap.json` and rename **Unreleased** to `## <version> (<date>)`. `npm run release:redswap` stops if that version has no section, or if anything is left under **Unreleased**. Each released section also has a short Nexus summary under its heading (`<!-- nexus` ... `-->`, one plain line per change, at most 120 characters), as `docs/changelog.md` describes; the release workflow posts it and stops without it.

## Unreleased

## 1.1.3 (2026-12-27)

<!-- nexus
Needs: game 2.51 and RED4ext 1.32.0 or later
Other: built on RED4ext.SDK's official support for game 2.51; swaps work as before
-->

**Other**

- Built on RED4ext.SDK's official game 2.51 support (WopsS's repository, merged 2026-12-17) instead of a fork of it. Nothing else changes.

## 1.1.2 (2026-12-14)

<!-- nexus
Needs: game 2.51 and RED4ext 1.32.0 or later; for game 2.5, keep REDswap 1.0.3
Changed: swaps archives into a running game 2.51, with the game's new depot lock held while it swaps
-->

**Changed**

- Swaps archives on game 2.51. 2.51's archive loader starts differently but takes the same arguments, so REDswap now knows both forms, and it holds the game's new depot lock while it puts the loaded archives in place.

**Other**

- Toward game 2.51: the files an archive left out are loaded again through the game's request call when the by-path call is not in RED4ext's address list, as on 2.51.
- Built for game 2.51, against RED4ext.SDK's 2.51 work (wopss/RED4ext.SDK pull requests #241 and #246), so RED4ext loads it on 2.51 and no longer on 2.5.

## 1.0.3 (2026-10-31)

<!-- nexus
Fixed: Replacing an archive with one that has fewer files no longer keeps the old versions of the files it dropped
Other: Research switches for the dropped files (keep, watch, skip ArchiveXL's reload)
-->

**Fixed**

- Replacing an archive with one that holds fewer files no longer leaves the files it left out cached with the old archive's version (https://github.com/Edgemodders/REDnode/issues/29). REDswap reads the old archive's file table before the new one takes its place and drops those files from the game's loader too, so they load from the game, or another mod, next time; a mod can restore the game's own look by swapping its file out. Those the game still finds in another archive are loaded again at once, so they are ready before anything asks for them. The log says how many: `... resources (... dropped), N left by the old archive (N dropped, N loaded again)`.

**Other**

- Research switches: an entry `?left=keep&watch=on&axl=off` before the paths keeps the left-out files (1.0.0's way), logs each left-out file before the drop and watches its next load for two seconds, or skips ArchiveXL's reload.

## 1.0.0 (2026-10-27)

The first release, for game version 2.5 (RED4ext 1.31 or later). Also installed by REDnode 0.41.0 and later.

**New**

- Swaps `.archive` files into the running game: a new archive is added, one the game already loaded is replaced, and the resources it holds are dropped from the game's loader, so what loads them next gets the new version. About 50 ms on the game thread.
- ArchiveXL's `.xl` and `.yaml` files are swapped too, and ArchiveXL is asked to reload after each swap.
- Checks the game before touching anything: every game function is looked up first, the archive loader and the file cache must look as REDswap knows them on this game version, and a swap is refused with a reason instead of crashing the game when they do not.
- Callable from scripts and other plugins: `REDswap_Version()`, `REDswap_Check()` (empty when it can swap) and `REDswap_Swap(files)` (absolute paths joined by `|`, answering JSON with what each file became).
- Its swap is ported from RED Hot Tools' archive loader (MIT, by psiberx), which has no build for game 2.5 yet; its license ships with REDswap.
