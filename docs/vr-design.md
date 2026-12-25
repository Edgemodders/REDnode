---
title: VR design
---

# VR in cyberspace: design

**Draft 1, 2026-12-25, written at the owner's word (2026-12-24: "You can do the design draft now"). To agree with the owner before XR0.** The research behind it is [VR](vr.html): what exists, the four ways to make the view, what the CyberpunkVR Port teaches. This page makes the choices.

Who does what (the owner, 2026-12-24): **REDnode's session does the native work** (OpenXR in the plugin, head tracking, the view, the HUD layer, hands and controllers) and this design. **EDGEspace's session does the tooling side** (the editor, and what a level holds for VR). REDnode offers calls; EDGEspace's in-game app uses them for its levels.

## The goal

A player with a SteamVR headset enters an EDGEspace level (through the chair or the ice bath) and is inside it: head tracking, stereo depth, the level's own movement (a floating camera and zip lines), and a HUD that floats in the space, touched with a wireframe hand's fingertip. Outside cyberspace the game stays flat on the monitor, or, if the player chooses, flat on a large screen in the headset.

## Decisions

Each is this draft's proposal. The ones that are the owner's to make are also listed under [Questions for the owner](#questions-for-the-owner).

| # | Decision | Why |
|---|---|---|
| 1 | **OpenXR only**, through Khronos's loader (`openxr_loader.dll`, Apache-2.0) shipped in REDnode's plugin folder and loaded only when VR is switched on | SteamVR, Virtual Desktop, Meta's runtime and the rest all speak it; a player without VR never loads it |
| 2 | **Off by default.** A launcher switch, **VR**, opens the OpenXR session; nothing about VR runs before | VR changes frame pacing and the camera; it must never surprise a player |
| 3 | **One session for the whole game run** while the switch is on. Each frame REDnode picks a mode: `off` (nothing shown in the headset), `screen` (the flat game on a large panel) or `world` (the 3D view) | No session restart at a level's door; a fade covers the change (research, "One session for the whole game") |
| 4 | **A level asks for `world`**; REDnode gives it while the package that asked is running and V is in the level, and falls back to `screen` or `off` when it ends, however it ends | The same give-back rule as solo mode and the mouse take |
| 5 | **The view starts mono with head tracking** (XR1), then gets stereo (XR4) from whichever of the two stereo spikes wins: two render-to-texture eye cameras, or alternate eyes | Mono proves every other part first; the stereo route is the biggest unknown and is decided by measurement, not guessed |
| 6 | **The camera is REDnode's** in `world` mode: a camera entity REDnode spawns and activates (the route #47 proved), placed each frame at the rig's place plus the tracked head pose | Head tracking must never be taken away; the level moves the rig, never the head |
| 7 | **The head pose is read when the camera is written**, at that frame's predicted display time (the port's finding: a pose cached elsewhere ages unevenly, which judders) | Smooth view |
| 8 | **The HUD is REDnode's own layer**, drawn per eye by the plugin and composited over the game's view: overlay windows as panels in 3D, the wireframe hand, the pointer, simple shapes. Quad layers are the first step (XR2), the own layer comes with the hands (XR3) | The owner's HUD: stereo even over a mono landscape, sharp, at the headset's rate |
| 9 | **Hands from OpenXR**: the hand-tracking extension's 26 joints where the runtime gives them, else a stylus from the controller's aim pose; touch by the fingertip crossing a panel, a pointer ray as the fallback, haptics on press | Works on every controller; the full hand where the hardware has it |
| 10 | **The game's own controls stay out of `world` mode**: the level's movement and the HUD take the controllers through REDnode; the game's actions resume when the mode ends | Cyberspace moves by the level's rules (float, zip lines), not V's walking |
| 11 | **The monitor mirrors the left eye** in `world` mode, cropped to the window | Someone watching sees what the player sees; a choice later |
| 12 | **REDnode's VR refuses to start beside the CyberpunkVR Port** (its loader `bin\x64\XINPUT9_1_0.dll` and module seen), and says why | Two OpenXR sessions and two present hooks on one game would fight |
| 13 | **Code taken from the CyberpunkVR Port keeps its MIT notice** in the file and in REDnode's third-party notices, and only from its OpenXR, input, poses, haptics and panels; never its stereo (the owner's decision, 2026-12-23) | The clean-room line |

## How it fits together

| Part | Where | What it does |
|---|---|---|
| The XR runtime | Plugin, new `native/src/overlay/xr.cpp` (and `xr.hpp` with unit tests for the maths) | Loads the loader, makes the instance (SteamVR chosen through `XR_RUNTIME_JSON` when the player picks it; HTC's hand-tracking layer switched off first), the session on the game's own D3D12 device and direct queue, the STAGE space (LOCAL as fallback, VIEW for head-locked), swapchains, the frame loop, session events, recentring |
| The frame loop | Plugin: the present hook REDnode already has, plus an XR thread | The XR thread waits on `xrWaitFrame` and posts the predicted display time; the game thread reads the head pose for the camera at that time; at present the plugin begins the XR frame, copies the game's image into the eye swapchains, draws the HUD layer, and ends the frame with the layers of the current mode |
| The camera | Plugin with the game's script calls through `rtti` | In `world` mode: a spawned camera entity, activated; its place each frame is the rig plus the head; its field of view matched to the headset's; V's first-person body hidden |
| The HUD layer | Plugin, the compositor's draw code extended | Per eye: overlay windows as textured panels at their 3D places (the windows are already GPU textures), the hand as lines between joints, the pointer beam; into a swapchain of its own, submitted as a second layer over the game's |
| Input | Plugin, OpenXR actions | One action set: grip and aim poses, trigger, grip, stick, two buttons, menu, haptic output (all suggested in one binding call per profile, the port's finding); hand joints when offered; touches and presses sent to the host as events |
| The host | `packages/overlay/main.js`, a new section | The VR switch and settings, who holds `world` mode, give-back when a package stops, panel placement for windows, touches turned into the windows' own mouse input |
| The package | `packages/rednode/src/vr.ts`, the `vr` permission | The calls below |

## The calls, for apps

A sketch, to settle in each phase. All need the `vr` permission, which the player allows in the Mod Manager.

| Call | What it does | Phase |
|---|---|---|
| `vr.state()`, `vr.onState(fn)` | Whether VR is on, the headset's name, the mode, who holds `world`, tracking lost or found | XR0 |
| `vr.enter({ fade })`, `vr.leave()` | Asks for `world` mode (the 3D view), or gives it back; refused while VR is off | XR1 |
| `vr.rig.set({ position, yaw })`, `vr.rig.move({ to, speed })`, `vr.rig.turn(degrees)` | Places the rig the head is tracked from, moves it at a constant speed (a zip line), snap turns | XR1, XR5 |
| `vr.recentre()` | The player's forward becomes the rig's | XR0 |
| `vr.panel(window, { anchor, at, size })` | Shows one of the package's windows as a panel: `anchor` `"world"` (a place in the level), `"body"` (follows the turn slowly), `"hand"` (a hand or wrist), `"head"` (fixed in view) | XR2 |
| `vr.hands()`, `vr.onTouch(fn)`, `vr.onButton(fn)` | The hands' poses and joints, a fingertip's touches, controller buttons in `world` mode | XR3 |
| `vr.haptic(hand, { strength, ms })` | A pulse | XR3 |
| `vr.comfort({ vignette, snapTurn, restFrame })` | The level's comfort settings, with the player's own choices winning | XR5 |

Touches on a panel reach its page as the mouse does today, so pages and the UI kit need nothing new to be touched.

## What EDGEspace provides

EDGEspace's session decides how its level files and editor hold these; this is what REDnode's calls need from a level.

| Need | Used by |
|---|---|
| Whether the level is a VR level, and its starting rig place and facing | `vr.enter`, `vr.rig.set` |
| Its movement: where the floating camera may go, the zip lines' ends | `vr.rig.move`, `vr.rig.turn` |
| Its comfort settings (vignette, snap angle, a rest frame) | `vr.comfort` |
| Its HUD: which windows of its in-game app show as panels, and where | `vr.panel` |
| The way in and out: the fade around the chair or the ice bath | `vr.enter({ fade })`, `vr.leave` |

## Phases

Each ends with the owner's hand test in the headset. The research's spikes VR0 to VR5 fold into them.

| Phase | Builds | The hand test shows |
|---|---|---|
| **XR0 Plumbing** (spike VR0) | The loader, instance, session on the game's device, swapchains, the frame loop, `screen` mode (the flat game on a large panel), one REDnode window as a quad beside it, recentre, the launcher's VR switch, `vr.state` | The game on a big screen in the headset, a REDnode window floating beside it, nothing changed for a player with VR off |
| **XR1 Head tracking** (spike VR1) | `world` mode, the spawned camera driven by the head, the headset's field of view, V's body hidden, the mirror, `vr.enter`/`leave`/`rig.set`, the delay measured | Looking around in a cyberspace level, mono; the delay acceptable |
| **XR2 Panels** (spike VR2) | Windows as quad layers anchored to the world, the body or the head; `vr.panel` | A level's app window standing in the level, another following the turn; text sharp |
| **XR3 Hands and touch** (spike VR3) | OpenXR actions and poses, hand joints, the HUD's own layer per eye, the wireframe hand, fingertip touch, the pointer fallback, haptics; `vr.hands`, `onTouch`, `onButton`, `haptic` | The owner's HUD: a panel touched with a fingertip, a button pressed, a pulse felt |
| **XR4 Stereo** (spikes VR4, VR5, then the build) | Both stereo spikes measured in a level (look, cost, ghosting); the winner built | Depth in a level, at an acceptable frame rate |
| **XR5 Movement and comfort** | `vr.rig.move` and `turn`, the vignette, snap and smooth turning, a rest frame; with EDGEspace's level side | A zip line ridden in comfort; a turn and a float |
| **XR6 Ready for players** | Settings in the launcher (runtime, mirror, comfort), the port check, recovery when tracking or the headset goes, docs and the wiki | A player's first time, from switching VR on to leaving a level |

## Risks

| Risk | What is done about it |
|---|---|
| Stereo in this engine is the hard problem every Cyberpunk VR mod met | Mono first; two measured routes; the decision in XR4 |
| Frame rate: VR wants 72 to 90 per second or more, per eye in alternate-eye stereo | Cyberspace levels are self-lit points with few screen effects (unverified); the runtime's reprojection covers dips; measured in XR1 and XR4 |
| SteamVR's D3D12 quirks (the sampled usage flag, debug-layer barriers, a release that needs a retry, the LOCAL space upside down) | Taken from the port's and REFramework's notes into XR0 |
| Game updates | The present hook and script calls have held across 2.31, 2.5 and 2.51; the render-to-texture route's texture lookup would need checking at each update |
| Comfort | Head tracking never taken away; steady speeds; a vignette; a rest frame |
| The CyberpunkVR Port installed too | Refused with a message (decision 12) |

## Questions for the owner

| # | Question | Proposed |
|---|---|---|
| 1 | Which headset and controllers do you test with? (Hand tracking depends on them: Index controllers sense fingers; a Quest has camera hand tracking over Link or Virtual Desktop) | Tell me the model; XR3 starts with what you have |
| 2 | VR switched on by the player in the launcher, and a level entering `world` by itself? | Yes: the player's switch, the level's entry |
| 3 | Is mono with head tracking acceptable as the first playable step (XR1), before stereo (XR4)? | Yes, as a step only |
| 4 | Outside cyberspace with VR on: the flat game on a big screen in the headset, or nothing there? | The big screen, with a launcher choice |
| 5 | What should the monitor show in `world` mode? | The left eye |
| 6 | Which level for the tests? | EDGEspace's spike room (the point cloud room) until a real level exists |

## Next

The owner's answers to the questions above, then **XR0 Plumbing**. EDGEspace's session plans its side from "What EDGEspace provides".
