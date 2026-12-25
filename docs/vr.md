---
title: VR
---

# VR in cyberspace: research

**Status: research, 2026-12-23. Nothing built.** The owner's direction, the same day: VR support aimed at EDGEspace's cyberspace levels (our own spaces, where we decide the camera, the movement and the lighting), with a floating HUD of our own that is 6DoF aware, and 6DoF controllers. It began as an idea for the game's braindances; the owner moved it to cyberspace, since nobody else builds cyberspace and it is a clean slate.

REDnode's part is the runtime: OpenXR in the plugin, head tracking, the stereo view, panels and controllers. EDGEspace's part is the levels that use it (how a level asks for VR, its movement, its comfort settings).

**The design built on this research:** [VR design](vr-design.html) (draft 1, 2026-12-25): the decisions, the calls for apps, what EDGEspace provides, phases XR0 to XR6.

## What exists, and what we take from it

| Mod | What it does | Licence | What we may take |
|---|---|---|---|
| CyberpunkVR Port (dariulone, github.com/dariulone/cyberpunk-vr-port) | The whole game in VR on 2.51: a view per eye from the engine, 6DoF, motion controllers, a full-body avatar, a braindance mode | MIT | **The owner's decision (2026-12-23):** a reference for OpenXR setup, input actions, controller poses, haptics and panels (`rust/crates/cvr-xr`, `src/Runtimes/OpenXRManager.cpp`), with its MIT notice kept on anything taken and the source named in the file. **Not** its stereo rendering or sharpening: its own notes say part of that came from inspecting the closed R.E.A.L. VR DLL (`docs/deblur-20260929.md` names `RealVR64.dll`) |
| R.E.A.L. VR (Luke Ross) | Alternate eye rendering (AER), head tracking, gamepad | Closed, paid; taken down in January 2026 after a DMCA notice | Public descriptions only (the clean-room rule, as with Audioware) |
| Project CyberpunkV (Nexus) | An alpha with head tracking | Unknown | Nothing until its licence is known |
| vorpX | A general wrapper (geometry stereo, depth stereo, a cinema screen) | Closed, paid | Public descriptions only |
| REFramework (praydog) | VR for RE Engine games; OpenXR on the game's own D3D12 device | MIT | A readable reference for the OpenXR session, swapchains and frame loop |
| UEVR (praydog) | VR for Unreal games | Source public, but its LICENSE says all rights reserved | Its docs only |
| OpenXR loader (Khronos) | The library every OpenXR app links | Apache-2.0 | Ship it, with its notice |

## Why cyberspace suits VR

| Point | Why it matters |
|---|---|
| We move the player | EDGEspace's design moves V by a floating camera and zip lines in large levels, not by running: steady, designed motion is what VR comfort needs |
| No forced camera | No cutscene cuts or scripted camera motion, the main cause of discomfort in VR mods of flat games |
| We set the look | The darkness environment turns off the game's sun and sky and fixes the camera's settings; levels can avoid the post effects that fight VR (motion blur, depth of field, film grain) |
| Mostly far away | Large point-cloud landscapes are seen at a distance, where stereo depth matters least, so cheaper stereo methods lose less |
| Self-lit points | Few screen-space effects to break when the camera alternates between eyes (unverified) |

## The view: approaches, for cyberspace

| # | Approach | How | Cost and risk |
|---|---|---|---|
| A | **Mono with head tracking** | The headset's pose drives the camera (a spawned camera entity, as #47 proved, or the first-person camera's local orientation, as VATS did); the game renders once; the same image goes to both eyes | Cheapest; no depth up close. The first step, since it proves the whole plumbing |
| B | **Alternate eyes (AER)**, our own | The camera moves to the left eye on one frame and the right on the next; each frame goes to its eye, the runtime reprojects the other | Half the frame rate per eye, so the game needs about 90 fps or more; ghosting in motion; temporal anti-aliasing and upscalers mix the eyes' histories. Mild in slow, static levels (unverified). The idea is public; the code would be our own |
| C | **Two render-to-texture eye cameras** | The game draws its world map through its own `entRenderToTextureCameraComponent` into a dynamic texture (docs/maps.md); two such cameras at the eyes, their textures copied to the headset | True stereo from our own findings. Unknown: whether point clouds draw through it, its image quality (a reduced pipeline?), its cost (two full scene renders), a frame of latency, and how the plugin finds the texture on the GPU |
| D | **A virtual screen** | The flat game on a large panel in the headset | No immersion; the fallback, and the view outside a level |

The engine expects one main view per frame; rendering two in one frame is the hard problem every Cyberpunk VR mod met. Approaches A and B avoid it; C uses a second kind of view the engine already has.

## One session for the whole game

A VR mode only in cyberspace needs no session started and stopped at each level. One OpenXR session stays open while VR is on; each frame REDnode chooses what to show:

| Where | The headset shows |
|---|---|
| In a level | The 3D view (a projection layer), and our panels |
| The way in or out (the chair, the ice bath) | A fade |
| Outside a level | Nothing (the runtime's home), or the flat game on a panel |

OpenXR in a DLL, in short: the `XR_KHR_D3D12_enable` extension; a session made on the game's own D3D12 device and direct queue (the ones REDnode's compositor already uses); a swapchain per eye; each frame `xrWaitFrame`, `xrBeginFrame`, the copy into the swapchain, `xrEndFrame` with the layers, around the game's present, which REDnode already hooks. SteamVR quirks found by others: a swapchain needs the sampled usage flag; image transitions in `xrWaitSwapchainImage` flood the D3D12 debug layer; a release may fail once and need a retry.

## Our own 6DoF HUD

OpenXR draws flat panels itself, as quad layers: a texture, a size in metres and a place, composited by SteamVR at full sharpness, separately from the game's image, and placed each frame by the headset's tracking, so it keeps its depth and parallax as the head moves and its text stays sharp even when the game's frame rate drops.

| Anchored to | Feels like | In cyberspace |
|---|---|---|
| The world (a point in the level) | A sign in the space; walk round it, lean in to read | Markers, labels on structures, a jack-out terminal |
| The body (follows the turn slowly) | A HUD that stays near without being glued to the face | Status, the level's menu, the companion app |
| A hand or wrist (motion controllers) | A watch or a tablet raised to look at | Quick controls, the map |
| The head | Fixed in view | Small warnings only; tiring for anything more |

What REDnode already has for it:

- **Every overlay window is its own GPU texture** (the compositor), what a quad layer takes. The UI kit's windows and existing apps would become panels without being rewritten.
- **World pins and the #67 surfaces** already place things at points in the game world from the camera. In VR, those points are converted into the headset's space, so a pin or panel stays at its place in the level.
- **Pointing:** a ray from a controller meets a panel; the point becomes a mouse position in its page, as the overlay does with the desktop mouse today.

## The HUD in 3D, and touching it with a hand

The owner's picture (2026-12-23): **a true 3D floating HUD, perhaps on a different camera than the landscape, that answers hand gestures, such as touching it with a finger, using a hand shown in the space (for example a wireframe hand, as a stylus).**

### A camera of its own: REDnode draws the HUD

The compositor already draws on top of each frame the game finishes. In VR it draws the HUD and the hand once per eye, from that eye's position, with the headset's newest pose, as a layer composited over the game's view. Three ways to place it:

| Way | What it is | Fits |
|---|---|---|
| **REDnode's own 3D layer** | The plugin renders the HUD's shapes and panels per eye with depth, into its own OpenXR projection layer over the game's | The owner's "different camera": true 3D, stereo even when the landscape is mono or alternating, independent of the game's frame rate, sharp. **The recommended way** |
| Quad layers | Flat panels the headset's compositor places (above) | Plain flat panels; the simplest start, and still fine for windows |
| Meshes spawned in the game | Glowing meshes near the camera, drawn by the game | Things that belong to the level, not the HUD: they would share the game's frame rate, its stereo method and its post effects |

What the HUD's own layer gives: stereo depth for every element; no game lag (it follows head and hand at the headset's rate); crisp text and lines (no anti-aliasing or post effects of the game's); and shapes beyond flat panels (depth, glow, wireframes). The UI kit's pages still provide the panels' contents, as textures on the HUD's shapes.

### The hand

OpenXR reports a hand's skeleton, 26 joints per hand, through the hand-tracking extension (`XR_EXT_hand_tracking`), from controllers that sense the fingers (Valve Index) or from camera hand tracking on headsets that have it. Plain controllers give a grip and an aim pose only; there the hand is a stylus from the aim pose. The renderer draws the hand as glowing lines between the joints (the wireframe hand), and the index fingertip is the stylus. Which runtimes and headsets give a full skeleton under SteamVR is to check in the spike (unverified).

### Touching

| Gesture | Meaning |
|---|---|
| The fingertip crosses a panel's surface | A press at that point, sent to the page as a mouse press there |
| Moving along the surface while in | A drag |
| Pulling back out | The release (a click if it did not move far) |
| Near the surface | Hover: the control lights up before it is touched |

A short haptic pulse on controllers confirms each press. Pages and the UI kit answer a finger as they answer the mouse, so nothing needs writing twice. Gestures beyond touch (pinch to grab a panel and move it, a palm turned up to call the HUD) come after touch works.

## Controllers

OpenXR's action system: actions (point, select, grab, menu, move, turn) bound to each controller's buttons by interaction profiles, a pose per hand (grip and aim), and haptics. The references: the OpenXR specification, REFramework (MIT), and the CyberpunkVR Port's `cvr-xr` module (MIT, the owner's decision above). REDnode already reads gamepads (`input.onGamepad`); motion controllers would add poses and a pointer.

## What the CyberpunkVR Port teaches (MIT, read 2026-12-23)

Read at commit f5a2684, its OpenXR setup, input, controller poses, haptics and panels only (`src/Runtimes/OpenXRManager.cpp`, `rust/crates/cvr-xr`, `src/Runtimes/Haptics.cpp`, the menu's CET script and `src/Natives/VrMenu.cpp`), none of its stereo code. Anything taken keeps its MIT notice ("Copyright (c) 2026 dariulone") and names its source.

### Quirks to reuse

| Quirk | What to do |
|---|---|
| SteamVR's LOCAL space | Track in the STAGE space: LOCAL had the head 1.17 m below the origin and the world upside down until the player recentred (SteamVR 2.18.4, a Quest over Link). LOCAL as a fallback, VIEW for head-locked things |
| Choosing SteamVR | `XR_RUNTIME_JSON` names a runtime, found from `%LOCALAPPDATA%\openvr\openvrpaths.vrpath`; the loader ignores it in a process run as administrator |
| HTC's hand-tracking layer | Set `DISABLE_XR_APILAYER_VIVE_HAND_TRACKING_1=1` before creating the instance, or hands read inactive for seconds even with Index controllers |
| Bindings | One `xrSuggestInteractionProfileBindings` call per profile, the haptic output in the same call (a second call replaces the first) |
| Haptics | From the thread that syncs actions only; amplitude and length shape an effect, frequency left unspecified (most Touch controllers go weak off their own band) |
| Head pose timing | Locate the head with `xrLocateSpace` at the moment the camera is written, at that frame's predicted display time; a pose cached elsewhere ages by a varying amount, which judders |
| The queue | The port binds the session to a high-priority direct queue of its own, ordered against the game's by a fence, so the runtime's copies are not stuck behind the game's GPU work; except SteamVR on AMD Radeon, which wants the game's queue |
| Focus lost | Clear held buttons, so a stale press does not fire later; recentre when the headset comes back on |

### Patterns for panels and hands

| Pattern | The port's way |
|---|---|
| A quad-layer panel | Drawn into a canvas, copied into the panel's own swapchain, `XrCompositionLayerQuad` in the tracking space with source alpha; a 3 mm quad as the pointer beam |
| Hitting a panel | The aim ray into the panel's frame, met with its plane (in front, within 10 m), scaled to pixels |
| The trigger as a click | Armed below 0.3, pressed above 0.65, released below 0.35 (hysteresis); the stick scrolls; the grip carries the panel, kept upright and facing the head |
| A panel that follows the head | Opens 1.5 m ahead, turned by yaw only; still while the head turns within a cone, easing back after 3 s or past the cone; holds its pose when tracking drops |
| **A menu touched with a fingertip** | An engine-drawn plane (`WorldWidgetComponent` with an ink canvas, 1 x 0.5 m) at real depth, hidden behind things in front of it; the plugin reports where each fingertip and pointer meets the plane; a fingertip presses by crossing it from the front; a grip held while the hand sweeps down calls it |
| Aim and grip poses | The aim pose decides where the player points; poses used only when position and orientation are both valid, kept relative to the head |

The fingertip menu is close to the owner's picture. The two ways compare:

| | REDnode's own HUD layer (recommended above) | An engine-drawn plane |
|---|---|---|
| Depth | Its own stereo; drawn over the scene (or tested against the game's depth, with `XR_KHR_composition_layer_depth`, to check) | Real depth, hidden by what stands in front |
| Timing | The headset's rate | The game's frame rate |
| Stereo | Its own, even over a mono landscape | Only as good as the landscape's stereo method |
| Fits | The HUD and the hand | Labels that belong to the level |

## Comfort rules for levels

| Rule | Detail |
|---|---|
| Head tracking always on | Movement is laid on top of the tracked head, never in place of it |
| Steady speeds | Zip lines and the floating camera move at constant speed, with instant or very short starts and stops |
| Turning | Snap turns at fixed angles, and smooth turning as a choice |
| Vignette | Narrows the view while moving fast |
| A rest frame | Something fixed near the player while travelling (a harness, a cockpit, the grid) |
| Height | Changes slowly or by a short fade |

## Spikes

Each a short build and an in-game run by the owner with a headset; each answers one question.

| # | Question | What runs |
|---|---|---|
| VR0 | Can REDnode run an OpenXR session on the game's own device under SteamVR? | The plugin opens a session and shows the game's image to both eyes (mono, no tracking) and one REDnode window as a panel in front |
| VR1 | Head tracking: how late is the camera when the headset drives it? | VR0 plus the headset's pose driving a spawned camera in a cyberspace level; the delay measured |
| VR2 | Panels in the space, on the HUD's own layer | A window anchored in the level and one following the body, drawn per eye by REDnode; walking round and leaning in |
| VR3 | The hand and touch | The wireframe hand from the hand-tracking extension (or a stylus from the aim pose); a fingertip pressing a button in a panel's page; a haptic pulse; which headsets give a full skeleton under SteamVR |
| VR4 | Stereo by render-to-texture | Two render-to-texture cameras at the eyes in a level: do point clouds draw, how does it look, what does it cost, can the plugin reach the textures |
| VR5 | Stereo by alternate eyes | The camera alternating between the eyes in a level: ghosting, frame rate, temporal anti-aliasing |

## Open points

| Point | Notes |
|---|---|
| The REDnode compositor and OpenXR together | Both on the game's queue; frame pacing between the game's present and `xrWaitFrame` |
| The desktop window while VR is on | The game still presents to it; what it shows is a choice |
| Beside the CyberpunkVR Port | Both would hook the game and run OpenXR. REDnode's VR should stand down when the port is loaded, and the port's F10 (its overlay) clashes with REDnode's F10 |
| Game updates | Mods that hook the renderer break at each patch; the approaches above use script calls and REDnode's present hook, which have held across 2.31, 2.5 and 2.51, except C's texture lookup |
| How a level asks for VR | EDGEspace's design, with its session |

## Sources

Web research of 2026-12-23. The CyberpunkVR Port's README; OpenXR 1.1 specification pages for `XrGraphicsBindingD3D12KHR`, `xrWaitFrame`, `xrEndFrame`, `XrCompositionLayerQuad` and session states; REFramework's `D3D12Component.cpp` and `OpenXR.cpp`; Meta's locomotion comfort guide; a Steam community thread on SteamVR's D3D12 OpenXR quirks (December 2023); press on R.E.A.L. VR's release and takedown (Road to VR, MIXED, PC Gamer); UEVR's documentation. REDnode's own: docs/maps.md (the world map's render-to-texture camera), docs/world.md (#47: a spawned camera takes over the view), docs/vats.md (the first-person camera's local orientation), docs/overlay.md (#67 surfaces).
