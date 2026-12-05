# Development setup

Everything installed or configured to work on REDnode, in the order it was done. A fresh machine should be able to follow this top to bottom.

Reference machine: Windows 11 Home (build 26200), 16 GB RAM.

## 1. Base tools

| Tool | Version used | Why | Install |
|---|---|---|---|
| winget | 1.29.380 | Installs everything else | Ships with Windows 11 (App Installer) |
| Git for Windows | 2.55.0 | Source control. Includes Git Credential Manager 2.8.0 | `winget install --id Git.Git -e` |
| nvm for Windows | (any) | Manages Node versions | `winget install --id CoreyButler.NVMforWindows -e` |
| Node.js | 24.18.0, npm 12.0.1 | The `rednode` SDK package | `nvm install 24` then `nvm use 24` |
| Python | 3.14.6 | Small analysis scripts in `tools/`. Standard library only, except `tools/sounds/make-sample-sounds.py`, which needs numpy 2.4.3 and soundfile 0.13.1 (`pip install numpy==2.4.3 soundfile==0.13.1`; only to change the Sound test's files) | Any Python 3.10 or later, for example from python.org |

`gh` (GitHub CLI) 2.102.0 is optional. It makes repository settings scriptable and shows Pages deploy runs:

```powershell
winget install --id GitHub.cli -e --accept-package-agreements --accept-source-agreements
gh auth login   # interactive: GitHub.com, HTTPS, sign in in the browser as CyberbuildsAI
```

Open a new terminal after installing so `gh` is on PATH.

redscript-cli v1.0.0-preview.22 checks REDnode's `.reds` files before they reach the game, since one compile error stops every script in the game. One file from redscript's GitHub release, kept outside the repo (on the dev PC at `E:\Modding\Tools\redscript-cli`):

```powershell
gh release download v1.0.0-preview.22 -R jac3km4/redscript -p "redscript-cli.exe" -D E:\Modding\Tools\redscript-cli
# against a copy of the game's base bundle, never the game's own file:
Copy-Item '<game folder>\r6\cache\final.redscripts' $env:TEMP\base.redscripts
E:\Modding\Tools\redscript-cli\redscript-cli.exe compile -s native\scripts -b $env:TEMP\base.redscripts -o $env:TEMP\out.redscripts
```

Run it twice: as above, and with Codeware's `Scripts` folder (from `red4ext\plugins\Codeware`) copied next to REDnode's scripts in one source folder. redscript-cli is stricter than the game's compiler, so it reports errors in Codeware's own files; only errors in REDnode's files matter.

## 2. C++ toolchain for the native plugin

The RED4ext SDK needs CMake 3.21 or later and C++20.

| Tool | Version | Install |
|---|---|---|
| Visual Studio 2022 Build Tools | 17.14 (MSVC toolset v143) | See command below |
| CMake and Ninja | Bundled with the Build Tools C++ workload | Included |

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --source winget `
  --accept-package-agreements --accept-source-agreements `
  --override "--quiet --wait --norestart --nocache --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

- Windows shows an admin (UAC) prompt. The download is several GB and takes 10 to 20 minutes.
- **Low memory:** on a 16 GB machine the install ran short of memory with Steam and Chrome open. Close them first.
- If the command that started the install is interrupted, the Visual Studio installer keeps running on its own. Wait for the `setup` and `vs_setup_bootstrapper` processes to exit instead of starting a second install.
- VS 2022 rather than 2026: its toolset (14.44) needs a Visual C++ runtime no newer than what players typically have. The reference machine's runtime is 14.51.

Verify:

```powershell
& "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -products * `
  -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
```

Verified on the reference machine: Visual Studio Build Tools 2022 **17.14.37710.0**, MSVC toolset **14.44.35207** (compiler 19.44.35229), CMake bundled with the Build Tools.

### Build and deploy the plugin

```powershell
.\tools\build-native.ps1           # configure, build, stage native\build\dist\red4ext\plugins\REDnode
.\tools\deploy-native.ps1          # copy into the game (close the game first)
.\tools\deploy-native.ps1 -Remove  # take it out again
```

The first configure clones RED4ext.SDK at the pinned commit, so it needs network access. The build needs no developer shell, because the script finds the Build Tools and their bundled CMake with `vswhere`.

## 3. Repository and GitHub

```powershell
git clone https://github.com/Edgemodders/REDnode.git "$env:USERPROFILE\source\repos\REDnode"
cd "$env:USERPROFILE\source\repos\REDnode"

# Repo-local identity, so a different global identity is left alone
git config user.name  "CyberbuildsAI"
git config user.email "340969962+CyberbuildsAI@users.noreply.github.com"

npm install
npm run typecheck
```

The Nexus tool is moving to a shared repo. To run it on a PC for a repo that has moved, check [EDGErepo](https://github.com/Edgemodders/EDGErepo) out beside the others (`git clone https://github.com/Edgemodders/EDGErepo.git ..\EDGErepo`, with the same repo-local identity). A release workflow clones it by itself.

Pushing needs Git Credential Manager signed in as `CyberbuildsAI`. If a push fails with `Permission ... denied to <other account>`, the machine has another GitHub account cached. Remove the `github.com` entry in Windows Credential Manager and push again to get a sign-in prompt.

GitHub Pages serves `docs/` from `main`: https://edgemodders.github.io/REDnode/. It is configured in the repository settings, not in code.

## 4. Game install for testing

| Component | Needed by REDnode | Version on reference machine |
|---|---|---|
| Cyberpunk 2077 (Steam) | Yes | 2.31 (file version 3.0.80.51928) |
| RED4ext | Yes. Loads the native plugin | 1.30.0 |
| redscript | Yes. Compiles the plugin's `.reds` files (run by RED4ext as `scc`) | Present |
| Ultimate ASI Loader | No | 6.0.0 |
| Cyber Engine Tweaks | No. Studied as prior art | Present |
| ArchiveXL, Codeware | No | 1.27.1, 1.20.3 |

Default Steam path: `C:\Program Files (x86)\Steam\steamapps\common\Cyberpunk 2077`. Mods on the reference machine are managed by Vortex.

On a new machine, install the two required mods before testing, through a mod manager or by hand from their official releases:

- RED4ext: https://github.com/WopsS/RED4ext/releases (also on Nexus Mods)
- redscript: https://github.com/jac3km4/redscript/releases (also on Nexus Mods)

Match their versions to the installed game version. Check that RED4ext works by launching the game once and looking for `red4ext/logs/red4ext-*.log`.

If the game is not at the default path, pass it to the deploy script: `.\tools\deploy-native.ps1 -GameDir 'D:\Games\Cyberpunk 2077'`.

The game needs about 12 to 16 GB of RAM. On a 16 GB machine, close other apps before testing.

### Crashes with no dialog (Windows Error Reporting)

Keep Windows Error Reporting on with its window hidden. With it off, Windows shows a "System Error" dialog for some crashes (a stack overflow says "A new guard page for the stack cannot be created"), and the crashed process waits until someone clicks OK. Unattended test runs then leave a pile of dialogs, and a crashed REDbridge hangs instead of ending. A process cannot turn that dialog off for itself: `SetErrorMode` and `WerSetFlags` were tried on 2026-12-05 and the dialog still came.

On the dev PC on 2026-12-05 it was off (`Disabled` = 1, its service disabled) and was turned back on. From an elevated PowerShell:

```powershell
Set-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting' -Name Disabled -Value 0 -Type DWord
Set-Service WerSvc -StartupType Manual
```

and as the user, with no elevation:

```powershell
Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\Windows Error Reporting' -Name DontShowUI -Value 1 -Type DWord
```

Checked with a small program that overflows its stack: before, a dialog and 6 to 20 s until it ended; after, no dialog, ended in 0.2 s. Each dialog shown is in the System event log as event 26 ("Application popup").

## 5. Reference sources

Read-only clones used for research. They live outside the repo and are never committed.

| Source | Revision | Used for |
|---|---|---|
| [RED4ext.SDK](https://github.com/WopsS/RED4ext.SDK) (MIT) | master `ad72777` (2026-07-30) | Plugin ABI, RTTI access, examples |

```powershell
git clone --depth 1 https://github.com/WopsS/RED4ext.SDK.git
```

## 6. Docs site

The site at https://edgemodders.github.io/REDnode/ is built and deployed by `.github/workflows/pages.yml` on every push to `main`. In the repository settings, **Settings > Pages > Source** must be set to **GitHub Actions**.

| Tool | Version | Install |
|---|---|---|
| TypeDoc | 0.28.20 | Dev dependency of `packages/rednode`, installed by `npm install` |
| Jekyll | Whatever `actions/jekyll-build-pages` ships | Runs in CI only |

Generate the API reference locally:

```powershell
npm run docs:api   # writes docs/api (ignored by git), open docs/api/index.html
```

Previewing the Jekyll pages locally needs Ruby and Jekyll, which are not installed on the reference machine. Push to `main` and check the deployed site instead.

## 7. Brand images

The README banner, the GitHub social preview and the README badges are generated, then committed.

```powershell
.\tools\brand\render.ps1   # needs Chrome or Edge, Python, and network access for the web fonts
```

| Output | Size | Used by |
|---|---|---|
| `docs/assets/brand/banner.png` | 2560 x 640 | README header |
| `docs/assets/brand/social.png` | 1280 x 640 | Uploaded by hand in **Settings > General > Social preview** |
| `docs/assets/brand/badges/*.svg` | | README badges. Edit the list in `tools/brand/badges.py` |
| `docs/assets/brand/icon.png` | 256 x 256 | App and site icon, from `tools/brand/icon.html` |

Edit `tools/brand/brand.html` to change the banner. Re-run the script after changing version numbers in the badges.

## 8. VS Code theme

The REDnode HUD color theme for VS Code lives in the [REDcode](https://github.com/Edgemodders/REDcode) repository, at `extensions/rednode-hud-theme`, because REDcode is the VS Code environment REDnode mods are built in. Build or install it from there (`npm run theme:package` in REDcode). This repository no longer carries a copy.

## 9. Game API reference

The game API reference at https://edgemodders.github.io/REDnode/game/ is generated from a base-game RTTI dump, committed as `gameapi/<game version>/rtti.json`, plus REDnode's notes in `gameapi/notes/`.

| Tool | Version | Install |
|---|---|---|
| marked | 18.1.0 | Root dev dependency, installed by `npm install`. Renders the notes |

Build it locally:

```powershell
npm run docs:game   # writes docs/game (ignored by git), about a minute, ~100 MB
```

Open `docs/game/index.html` in a browser. Search needs a web server, because browsers block `fetch` on `file://` pages.

### New dump after a game patch

Do this once per game patch. The dump must contain only the base game, so every other mod has to be off.

1. In Vortex, create a profile named `vanilla` with only RED4ext enabled, switch to it and click **Deploy**. Mods installed outside Vortex stay behind. Check `red4ext/plugins/` for other plugin DLLs.
2. If another RED4ext plugin is still in `red4ext/plugins/`, add its folder name to `ignored` in `red4ext/config.ini`, for example `ignored = ["cet_mod_manager"]`. Script mods in `r6/scripts` do not matter, because redscript is not deployed in this profile.
3. Build and deploy REDnode, then create an empty `dump.request` file next to `REDnode.dll`:

   ```powershell
   .\tools\build-native.ps1
   .\tools\deploy-native.ps1 -GameDir '<game folder>'
   New-Item -ItemType File '<game folder>\red4ext\plugins\REDnode\dump.request'
   ```

4. Launch the game, wait for the main menu and quit. The REDnode log shows `RTTI dump written to ...`, and the plugin deletes `dump.request`.
5. Check `red4ext/logs/red4ext-*.log`: REDnode must be the only plugin that says `has been loaded`.
6. Import the dump, giving the game's product version from the RED4ext log:

   ```powershell
   npm run gameapi:import -- '<game folder>\red4ext\plugins\REDnode\rtti-dump.json' --game 2.5
   ```

7. Set `ignored = []` back in `red4ext/config.ini`, and switch Vortex back to your normal profile.

## 10. HTML overlay host

`packages/overlay` is the overlay host from [the overlay design](overlay.md): an Electron app that renders overlay apps off-screen and streams them to the REDnode plugin in the game. `packages/ui` is the UI kit apps use.

| Tool | Version | Install |
|---|---|---|
| Electron | 44.7.0 | Dev dependency of `packages/overlay`, installed by `npm install` |
| @electron/packager | 20.3.0 | Dev dependency of `packages/overlay`. Packages the host for players |

On the reference machine `npm install` did not run Electron's install script, so the Electron binary was missing. Download it by hand once:

```powershell
node node_modules/electron/install.js   # puts electron.exe in node_modules/electron/dist (about 370 MB)
```

Run the host:

```powershell
npm run overlay          # off-screen, waits for the game on \.\pipe\rednode-overlay
npm run overlay:window   # the demo app in a normal window, without the game
```

Package the host the way players get it, then deploy it with the plugin:

```powershell
.\tools\build-native.ps1
npm run overlay:package    # host\REDnode-overlay.exe and apps\ next to the staged plugin (about 320 MB)
.\tools\deploy-native.ps1 -GameDir '<game folder>'
```

With the packaged host deployed, the plugin starts it with the game, so `npm run overlay` is not needed. Only one host runs at a time: one started by hand before the game keeps the pipe, and the packaged one exits. The packaged host logs to `red4ext/logs/rednode-overlay.log`.

The host clears `ELECTRON_RUN_AS_NODE` before starting Electron, because VS Code sets it for processes it starts and it turns Electron into plain Node.

CI skips the Electron download with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, because the docs build does not need it.

## 11. RED Hot Tools, built locally

Set up on 2026-10-22 to test a fix in RED Hot Tools (MIT) before reporting it (docs/hot-swap-research.md, "HP0: a fix in RED Hot Tools"). Not needed for REDnode's own build.

| Step | How |
|---|---|
| xmake | `scoop install xmake` (3.1.2) |
| Source | `git -c url."https://github.com/".insteadOf="git@github.com:" clone --recurse-submodules https://github.com/psiberx/cp2077-red-hot-tools.git` beside the other repos (`E:\Modding\Cyberpunk 2077\cp2077-red-hot-tools`); the submodules use SSH URLs, hence the rewrite. Branch `fix/archive-lookup` holds the local commits |
| PATH | On the dev PC, the user PATH has a stray `"` (after `gs10.03.1`), which breaks `vcvarsall.bat`, so xmake finds no Visual Studio. In the PowerShell that builds: `$env:PATH = ($env:PATH -replace '"', '')`. REDnode's CMake build does not use `vcvarsall.bat` and is not affected |
| Packages | xmake's own `curl` (and Windows' `curl.exe`) cannot reach GitHub from this machine's sessions, while Git's `curl` can. Download the sources with Git Bash's `curl` into a folder and point xmake at it: `xmake g --pkg_searchdirs=<folder> --policies=package.precompiled:n`. Files: `fmt-12.2.0.zip`, `spdlog-v1.17.0.zip`, `hopscotch-map-v2.4.0.zip`, `minhook-v1.3.4.tar.gz`, `mimalloc-v2.2.4.zip`, `tiltedcore-v0.2.9.zip` (URLs in each package's `xmake.lua` under `%LOCALAPPDATA%\.xmake\repositories\xmake-repo\packages`) |
| Build fixes | `v1.3.0-rc.3` does not build as published: `src/Red/Addresses/Library.hpp` lacks `EngineConfig_GetInstance` (3182170505) and `EngineConfigStore_GetVar` (3758823966), taken from psiberx's PhotoModeEx; and TiltedCore needs mimalloc 2.x (`add_requireconfs("tiltedcore.mimalloc", {version = "v2.2.4", override = true})` in `xmake.lua`) |
| Build | `xmake f -c -p windows -a x64 -m release -y`, then `xmake -y`. Output: `build\windows\x64\release\RedHotTools.dll` |

