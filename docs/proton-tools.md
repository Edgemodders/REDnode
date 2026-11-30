# Proton Tools

**REDnode Proton Tools** is an optional app pack for players and modders who run Cyberpunk 2077 under Proton on Linux. Its one app, **Proton Tools**, checks the setup from inside the game, shows every folder in its Windows and Linux form, reads the logs, and gives the Linux fixes with the machine's own paths. It is its own download on [Nexus Mods](https://www.nexusmods.com/cyberpunk2077/mods/40102) and the [GitHub release](https://github.com/Edgemodders/REDnode/releases), beside REDnode. Its source lives in this repo at [`packs/proton-tools/`](https://github.com/Edgemodders/REDnode/tree/main/packs/proton-tools); its Nexus page source, with the full Proton setup for REDnode, is in `packs/proton-tools/nexus/`.

> **Released:** Proton Tools 0.1.0 on 2026-11-30, with REDnode 0.81.0 (it needs REDnode 0.75.0 or later). Built on 2026-11-29 on the `proton` branch, after [LX0](linux.md#lx0-results-2026-11-29) showed REDnode 0.75.0 running under Proton as it is; **its in-game test passed the same day** (below). It only reads: it changes nothing in the game, the prefix or the system.

## Setting up REDnode under Proton

The same as on Windows, with two Linux steps (details and the why in [Linux and Proton](linux.md#lx0-results-2026-11-29) and the Nexus description):

1. Run the game once unmodded under Proton (Experimental or a recent one), to make its prefix.
2. **Visual C++ 2022 in the prefix**, with the game closed: `protontricks 1091500 -q vcrun2022`, or Microsoft's `vc_redist.x64.exe` run with Proton's own wine. Without it RED4ext fails with error 998 and an empty log.
3. RED4ext, **redscript 0.5.32** (redscript 1.0.2 stops on Codeware's scripts), Codeware if wanted, REDnode, this pack.
4. **Steam's launch option:** `WINEDLLOVERRIDES="winmm,version=n,b" %command%`.
5. Start the game and press F10.

## The app

One window, resizable, four tabs. Its page (`index.html`, `app.js`) draws; its service file (`service.mjs`) does the reads, in the REDnode host, which under Proton is a Windows program inside the game's prefix: Windows paths work, `Z:\` is the Linux file system, and Wine's `winepath.exe` converts between the two.

| Tab | What it shows | Read from |
|---|---|---|
| **Check** | Wine and the kernel; Proton's version; the prefix's Visual C++ runtime; RED4ext and its plugins; redscript 0.5 or 1.0 and the last compile, naming the Codeware clash; Codeware; REDnode and its drawing path; REDbridge and whether it carries its own .NET. **Copy report** | `Z:\proc\version`; the prefix's `config_info` and the Proton folder's `version`; `msvcp140.dll`'s version resource; RED4ext's newest log; `redscript_rCURRENT.log` (its date format tells 0.5 from 1.0, since redscript's files carry no version); `Codeware.dll`; `rednode-overlay.log`; `%LOCALAPPDATA%\REDnode\bridge` |
| **Paths** | The game folder, REDnode, its apps, settings and data, the logs, mod archives, shared keys, each in both forms with Copy; the prefix's drives; a converter both ways | `winepath -u` and `-w` |
| **Logs** | The newest RED4ext, redscript, REDnode plugin, overlay host, mods and REDswap logs, the last 400 lines, Reload and Copy | Those files only (`tail` refuses any other) |
| **Modding from Linux** | Visual C++ in the prefix, the launch option, redscript 0.5.32, REDbridge from a Linux terminal, each with this machine's paths (a Steam Flatpak gets `flatpak run` forms) | `check`'s findings |

The game folder comes from the host's own place (`<game>\red4ext\plugins\REDnode\host`), as the host finds it. On Windows the app says it is not under Proton; Paths and Logs still work there.

## Test

**Passed in game on 2026-11-29** (Pop!_OS 22.04, Steam Flatpak, Proton Experimental 11.0, game 2.5, REDnode 0.75.0 with the app copied in; the owner: "it all works"). The logs: the host found the app (26 apps) and opened it; the mods log has `Starting service.mjs in its own process`, `Service ready: check, commands, convert, logs, paths, report, tail` and the page connected; no error, warning or refusal in the host, plugin or RED4ext logs; the game near 106 fps with the overlay at 0.08 ms a frame. Step 5's How to fix waits for a setup with a row to fix. Before the run, the service's functions were checked under Proton in the host's own runtime (`ELECTRON_RUN_AS_NODE`), which found the Codeware version fault fixed before the test (Codeware's numeric version cannot hold its build number; the text ProductVersion is read).

On the Linux PC, with the pack's app copied into the game's `red4ext/plugins/REDnode/apps/proton-tools`:

1. Start the game, F10, switch on **Proton Tools** in the Mod Manager, open it from the launcher. It opens on Check.
2. **Check:** Wine with the kernel, Proton Experimental's version, Visual C++ 14.44 (OK), RED4ext 1.31.1 with Codeware, REDnode and REDswap, redscript 0.5 with the last compile passed, Codeware 1.21.6, REDnode 0.75.0 on the gpu path, REDbridge not installed. **Copy report**, paste it somewhere: the same rows.
3. **Paths:** each row has a Linux path that exists on the desktop (paste one into a file manager); drives C:, S: and Z:; paste `S:\steamapps` into the converter and get the Steam folder's Linux path, then the other way.
4. **Logs:** each log in the list shows its last lines; Reload after a change; Copy.
5. **Modding from Linux:** every command shows this machine's paths, in the Flatpak form; Copy works. From Check, **How to fix** on a row with one opens this tab at its section (make one: none of today's rows needs a fix, so this may wait).
6. The window resizes and keeps its size.
