# Changelog

What changed in each REDnode release, for players and modders. Each release takes its notes from its section here: the GitHub release (written by the release workflow) and the version's changelog on the Nexus Mods page (the section's short Nexus summary, posted by the release workflow). Test builds between releases (like 0.26.0) are folded into the next release.

How to keep it:

- With each change a player or modder would notice, add a line under **Unreleased**, in its group: **New**, **Changed**, **Fixed** or **Other**. One change per line. Leave out what only the tests see, such as the test apps that are not in the player zip.
- Before a release, rename **Unreleased** to `## <version> (<date>)` and start a new empty **Unreleased** above it. The release workflow stops if the version has no section.
- With the rename, write the section's **Nexus summary** under its heading: an HTML comment that starts `<!-- nexus` and ends `-->`, with one short plain line per change a player would notice, each starting `New:`, `Changed:`, `Fixed:`, `Other:` or `Needs:`, at most 120 characters and 12 lines, no markdown. Nexus shows each line as one entry in a small text field, so these are not the section's lines cut down: write them for a player skimming. The comment hides it on GitHub and this site; the release workflow posts it with a "Full changelog" link and stops if it is missing or too long. Nexus cannot edit a changelog once posted.
- Links are full URLs, since the same text goes to GitHub.
- `npm run release:notes` prints the GitHub notes; `npm run release:notes -- --nexus` prints the Nexus summary, or says what is wrong with it.

## Unreleased

### New

- **Immersive mode**: `ui.immersive(true)` (the new `immersive` permission) shows only the package's own windows, faces and HUD widgets, with REDnode's launcher and tools hidden too, for an app that is part of the scene, such as a phone in V's hand. A click on empty screen changes nothing; F10, Esc (unless the page takes Esc), the package or a load end it. REDnode's question windows, a small TEST mark while an assistant's test session runs, and a 3 s "Immersive: F10 to leave" note the first time in a game run always show. Sample **Immersive test**.
- `ui.toggleView(on?)`: a package shows or hides its own view as its app key does (only its windows with the cursor, or hidden with the game's input back), so a key of its own (`ui.hotkey`) serves the same way. Needs the `solo` permission.
- The editor channel's `POST /editor/player.place { editor }` (#83): where V stands (`at`, `yaw`) and the ground or wall under the crosshair within 60 m (`ground`), for a tool that places something where the player stands or looks, such as EDGEfab's Place in the City. It only reads, so it asks nothing.
- In a test session with the box **Tools and assistants call mods**, `test_call` runs a running mod's own tools by name (EDGEfx's play, Shadow Box), with the arguments checked by the tool's own schema; tools that only read are called directly as before.
- A Node mod's `pkg.appsFolders` says what each apps folder is: `game` (the game's own, where new mods go), `dev` (a development folder) or `own` (REDnode's own, outside the game); REDagent 0.4.9 uses it to put new mods in the game's folder.
- `game_input` takes a `point` step: the game's menu cursor (the map, menus, the inventory) goes to a place in the game's picture, without moving your own mouse pointer, and stays there for a picture of the hover until the assistant lets it go, its test session ends or you move the mouse at the game.
- Ink markup's `hAlign` and `vAlign`: a node's own alignment on both axes, where a flex or a panel places it; a `column`'s children now start at its top and a `row`'s at its left unless told otherwise (the game's default, fill, gave every child the panel's whole length, so compound children did not stack).
- `ink.read` with props reports `childOrder`.
- `world.surface` takes `lead` (experimental): moves the face along the entity's last movement by that many frames, for a page that trails a moving phone. A press on a face is logged with its place on the face and the page point it reaches.
- `world.drawLines(segments, { color, width })` and `world.drawBox(min, max, options)`: lines in the world drawn over the game by the plugin every frame, so they never lag the camera, for bounds, paths and other debug drawing; `world.clearLines(id?)` takes them away, and they go when the package stops. Seen through walls, hidden with the pins in menus and photo mode. At most 4096 segments at once.
- Ink markup's `fit` attribute: a node sized by what it holds (an image by its texture part, a `<widget>` such as an inkFlex by its children), as the game's widgets with fitToContent; UI Workbench's To source writes it.

### Changed

- The box "Let tools on this PC call mods" is now **Tools and assistants call mods**, since it covers the assistant running mods' tools too.
- The launcher's TEST line puts the time left and the counts first and the assistant's name last, so a long name is what gets cut, and its tooltip no longer flickers away as the line updates; `tools: n calls` counts the mods' tools an assistant ran too.
- `world.bones` keeps the memory regions it checked for a second, so a read asks Windows far less often (it held the game thread about 0.2 s a call whatever bones were asked for), and its answer's `checks` says how many checks ran; `world_bones` says what a read costs.

### Fixed

- A static script function called from Node (`api`, `api_call`) runs in a context of REDnode's own, not none: one that called a native static, such as reading a TweakDB record, could end the game (#85).
- `world.stopWorkspot("player")` gives V back in well under a second: the fast exit, which does not end a written workspot's looping clip, is tried for 300 ms before the game's own stop, not 2 s; `{ now: true }` stops at once (#84).
- An archive swap refreshes only what V wears that uses a swapped file: a swap of something else (a scene's workspots) no longer resets every worn item, which made items a mod adds (EDGEfab's watch, ring and pouch through Equipment-EX) vanish from V's body until a load.
- A test session no longer goes silent when the assistant renews its sign-in (Claude Code's access token lives 24 h): the session, a held menu cursor point and a running play move to the new token, and the renewal ends the old token at once. Another assistant on the same sign-in registration keeps its own.
- After an archive swap, a package that removes one of its spawns itself while REDnode respawns it (EDGEfab's Shadow Box on show) no longer ends up with two copies: the respawn is dropped, or its new copy removed with the old id within 10 s.
- World pins no longer show on a loading screen (a load in a game, or fast travel): their window hides with the new `hideWith` value `loading`, which any HUD widget may use too, and `game.state()` has `loading`. The loading screen counts until it goes, not only until V is back in the world (the game's own loading layer, read through Codeware).
- `window_input` reaches pages inside an `<iframe>` from another address (EDGEphone's screen): clicks, drags, the wheel and keys go into the frame as the player's own input does, and each such step says `inFrame: true`.

## 0.106.3 (2026-12-30)

<!-- nexus
Needs: game 2.51 and RED4ext 1.32.0 or later
New: a test session's six boxes let an assistant use REDnode's own windows, only as far as you tick
New: sound_trace lists the sounds and voice lines the game starts, for tests without listening
New: a test session can let tools on your PC call mods without asking each time
Changed: a tool's request waits 15 minutes, and "nobody answered" is no longer reported as denied
Fixed: closing a mod while its people speak no longer crashes the game
Fixed: game_input waits out a trailing wait; window_input takes a scroll amount in its target
Fixed: world.speak says plainly when its speaking slots are not installed
-->

### New

- **`sound_trace`**, a read-only MCP tool: the names of the sound events the game posts for up to 45 seconds (a voice line, a footstep), as proof that a sound was started without hearing it. Nothing is recorded.
- **A test session lets an assistant use REDnode's own windows, by the boxes you tick**: the Test session window lists six boxes, all off each time: **Look round REDnode** (open, scroll, filter and select in the launcher, Mod Manager, Pins, Mod log and Task Manager, and browse the Mod Editor, UI Workbench, API Docs and Save Manager), **Change mods and settings** (switches, settings, most permissions, spaces, pins, restarts, Get, Update and Remove), **Run code** (the Console, editing and running in the Mod Editor and UI Workbench, debuggers on mods, Developer mode, End task; the Console can reach anything on your PC, which the window says), **Saves** (load, save and delete in the Save Manager), **REDagent and other assistants** (REDagent's chat, up to $2.00 of your key a session, counted by REDnode, with REDagent 0.4.8) and **Tools on this PC call mods**. In any session these stay yours alone: REDnode's own questions (like the Test session window), permissions for your keys, REDnode's tools, the assistant and admin, choosing who answers mods' questions, which tools assistants have, the MCP server and sign-ins, and your keys. Each control that needs a box is checked twice: before an assistant's click is sent, and in the page itself as it arrives. `window_controls` shows which box each control needs. The launcher's TEST line lists the session's boxes.
- **`agent.testSession()` and `agent.testSessionSpent(usd)`** (experimental), for the assistant package: the running test session that lets assistants use it, its spending cap and what it has spent, counted by REDnode.
- **A test session can also let tools call mods**: the Test session window has a switch, off by default, "Also let tools on this PC call mods while this runs". With it on, a tool such as EDGEdirector in VS Code calls a mod's service through the editor channel without the Editor request window until the session ends; a tool you denied stays denied, and live TweakDB changes and archive swaps from tools still ask. The launcher's TEST line counts those calls.

### Changed

- **A tool's request waits longer, and "nobody answered" is told apart from "denied"**: a request stays in the Editor request window for 15 minutes (was 5). A tool's call with no answer gets status 408 with `answered: false` after 280 seconds, while the request stays up, so an Allow given later lets the tool's next call through; a Deny is still 403, now with `answered: true`.

### Fixed

- `world.speak` says plainly when REDnode's speaking slots are not installed in the game (their archive or `.xl` missing from `archive\pc\mod`), where it swapped and then timed out waiting for a scene phase.

- `game_input` waits out a wait at the end of a play before it answers.
- `window_input` takes a scroll's amount inside its target too (`delta` or `dy`), and refuses a key it does not know, by name, where it used to drop it without a word.

- A tool told that nobody answered its request now hears the request window by its title on screen ("A tool asks to swap archives", "...call a mod", "...change the game"), not "the Editor request window".
- The Editor request window says EDITOR REQUEST in its title bar, beside its title ("A tool asks to ..."), so the name tools and the wiki use is on it.

- **Closing a mod while one of its people is speaking no longer crashes the game** (#79: https://github.com/Edgemodders/REDnode/issues/79): when a mod stops, the people in a scene it started with `scenes.play` stay until the scene's line ends (at most 30 seconds), then go; the mod's other spawns go at once, as before.

## 0.105.1 (2026-12-27)

<!-- nexus
Needs: game 2.51 and RED4ext 1.32.0 or later
New: mods can listen for a key while you play with the overlay closed; change or remove it in the Mod Manager
New: click and scroll a window drawn in the world, such as a phone in V's hand (experimental)
New: mods can play effects on a person or at a place, ended when the mod stops (experimental)
New: a mod in solo mode can hide other world pins, and a mod can take the mouse without F10
New: assistants can press keys, click and type in REDnode windows, in a test session you allow
New: tools on your PC can swap archives into the game with the MCP server off, once you allow it
New: hold a person mid-clip, or start a clip at a chosen moment (experimental)
Changed: you choose how long an assistant's test session lasts
Fixed: spawning a vehicle from its template file is refused instead of crashing the game
Other: built on RED4ext.SDK's official support for game 2.51
-->

### New

- **Keys a mod hears while you play** (#77: https://github.com/Edgemodders/REDnode/issues/77): `ui.hotkey(id, { name, default, keep })` gives a mod or app a key it hears with the overlay closed, while a save is loaded and no menu, scene or photo mode is open; the game gets the key too unless the mod keeps it. The Mod Manager lists each mod's keys in its details, where you change, remove or reset them, and your choice is kept. A key another mod or app already has is not given twice: the Mod Manager says so and you pick one. The Hotkey test sample tries it.
- **Click on a window drawn in the world** (#78: https://github.com/Edgemodders/REDnode/issues/78, experimental): `world.surface({ ..., input: true })` lets you use a window drawn on a surface, such as a phone in V's hand: with F10 open, clicks, the wheel and the mouse over the drawn face reach the window at that point, and a drag keeps going until you let go. A face turned away or out of view takes nothing. The Surface spike sample has an **Input on the face** switch.
- **Play an effect on a person or at a place** (#76: https://github.com/Edgemodders/REDnode/issues/76, experimental): `world.playEffect(path, { on, at, slot, until, atDeath })` plays an `.effect` (one swapped in with `archives.reload` too) attached to a person's slot or at a place, and ends it after its own length, a set time, when a status effect's tag goes (such as the burn of Overheat) or a second after the person dies; `stop()` ends it at once. In a quickhack's `onLand`, `target.playEffect(path)` plays it on the target. A save load ends every effect, and a package's effects go when it stops. For EDGEhack's Visuals and EDGEfx.
- **A package in solo mode can hide the other world pins** (#75: https://github.com/Edgemodders/REDnode/issues/75): `ui.hidePins(true)` hides every pin but the package's own (other packages', assistants' and your own sets') while it holds solo mode, for a room of its own such as EDGEfab's Shadow Box. They come back as they were when its solo ends, however it ends. Plain solo leaves the pins, so a world editor in solo still sees them. The Layers test sample has a **Hide other pins** switch to try it.
- **A package can take the mouse** (#73: https://github.com/Edgemodders/REDnode/issues/73): `ui.takeMouse(true)` puts the overlay in interactive mode with only that package's windows, its window in front and Esc held for it, so a window opened from a desktop tool (EDGEfab's Shadow Box) works at once with no F10; `ui.takeMouse(false)` gives it back. It needs the `solo` permission, waits for the game to come to the front, and gives everything back when you press F10, open a game menu, load a save or stop the package. `ui.onMouse` hears it, and `game.state()` says whether the last change of mode was a package's (`overlayBy`).
- **Assistants can press keys and move the mouse in your game** (#57: https://github.com/Edgemodders/REDnode/issues/57): the MCP tool `game_input` plays keys, mouse moves, clicks and the wheel into the game, as your own keyboard and mouse would, whether the game is in front or not. It asks you before every call; in a test session you allowed, `test_call` runs it without asking each time. Open F10, or end the test session, and it stops at once with every key let up. With `game_load` and `game_image`, an assistant such as Claude Code can run a whole test by itself.
- **Tools on your PC can swap archives into the running game with the MCP server off**: the editor channel takes `archives.reload`, so a modding tool such as REDcode can put a packed mod in the game while you play, once you press **Allow** in the game. (REDcode's Pack and Play uses it from a version of REDcode to come; until then it still needs the MCP server switch.)
- **Hold a person in the middle of a clip** (#68: https://github.com/Edgemodders/REDnode/issues/68, experimental): `world.pauseWorkspot(id)` stops a person in a workspot where they are in their gesture, and `world.pauseWorkspot(id, false)` lets them go on from there.
- **Jump to a moment in a clip** (#68, experimental): `world.jumpWorkspot(id, clip, { at: 1.2 })` starts 1.2 seconds in, and with `pause: true` the person holds that pose.
- **Assistants can click and type in REDnode's windows**: the MCP tools `window_input` (click, right and double click, hover, the wheel, drag, typing and keys, by a point, a control's text or a selector) and `window_controls` (the buttons, fields and tabs a window shows, with their boxes). `window_input` asks you before every call, or runs in a test session you allowed. For now it works only in your installed apps' and mods' own windows, and not in any that you gave admin, agent or key permissions: never in REDnode's own windows (the launcher, the Mod Manager, the Console and the rest), the Mod Editor, the UI Workbench or the Save Manager. Typed passwords and keys are never read back.
- **Assistants can open and close the overlay**: the MCP tool `overlay_mode` sets hidden, passive or interactive mode, as F10 does, so an assistant can take pictures of REDnode's windows. It asks you before every call; in a test session you allowed, `test_call` runs it without asking. A tool on your PC cannot press F10 for you: keys it plays go to the game.
- **Blends in a written workspot** (#46: https://github.com/Edgemodders/REDnode/issues/46): `world.writeWorkspot` takes `enterBlend` (1.5 seconds hides the T pose a new person shows at a workspot's first play), `jumpBlend`, and a `blend` per clip.

### Changed

- **You choose how long a test session lasts**: the Test session window has a minutes field, filled with what the assistant asked for. Change it before **Allow**, from 1 minute to 8 hours; the assistant is told the length you set.
- The Test session window is as tall as its text, so a long reason no longer runs off its bottom edge.
- After you answer a test session request, the overlay goes back to the mode it had before the request showed, so the F10 you pressed to reach Allow does not leave the launcher open. A request you leave to time out changes nothing.
- The MCP tool `apps` answers a short line per package, and an action (open, close, pin, restart) answers only that package; `detail: true` gives every field as before (the full list was about 215,000 characters).
- REDnode and REDswap are built on RED4ext.SDK's official game 2.51 support (merged 2026-12-17) instead of a fork of it. They load and call the game as before.
- The experimental bridge methods of 0.97.0's input spike (`input.devices`, `input.inject`, `input.state`, `input.stop`) are gone for mods, and so is the Input spike sample: only `game_input` plays input into the game, so no mod can do it without you knowing.

### Other

- The Cursor spike sample (not in the player zip) tries a copy of the game's own cursor drawn where the game draws it, the first step toward apps that look like part of the game's menus (semi-native apps). Experimental: `cursor.probe` and the script class `REDnodeGameCursor` may change.

### Fixed

- An effect a mod played at a place with `world.playEffect` now ends when the mod stops (a crash, a restart, the Console's **Stop**). Before, removing the mod's hidden object left the effect burning.
- `world.spawn` without a `position` says it needs one, instead of "Cannot read properties of undefined (reading 'x')".
- **A vehicle's template no longer crashes the game when spawned** (#72: https://github.com/Edgemodders/REDnode/issues/72): `world.spawn` and the MCP tool `world_spawn` refuse an `.ent` from the game's vehicles folders and say to spawn the vehicle by its `Vehicle.*` record instead.

- A game object that is no script object (such as `entHardTransformBinding`, a component's `parentTransform`) can now be built with `api.$new` and set into a handle field: `$new` returns it as a value with its `$type`, and a handle field builds the object from that value. Before, setting it failed with "expected an object reference".
- `world.pauseWorkspot` and `world.jumpWorkspot`'s `at` and `pause` no longer crash the game (they did in 0.100.0 to 0.101.1, never released): REDnode read the game's table of native functions as a pointer where game 2.51 keeps the table itself.
- A weather that REDnode held when you saved no longer stays stuck after loading that save: the game can bring the save's weather a little after V arrives, so REDnode looks for half a minute after each load, not once. And when a mod sets the weather over such a leftover, giving it back blends back to the weather you had, instead of only letting go.

## 0.98.1 (2026-12-15)

<!-- nexus
Needs: game 2.51 and RED4ext 1.32.0 or later; for game 2.5, keep REDnode 0.84.0
Fixed: the weather calls work on game 2.51 again: read, set, hold and give back the weather
New: for mods that animate V: no drawing a weapon or aiming while the animation plays (experimental)
New: for mods that animate V: stop at the end of the current animation, with no cut (experimental)
Other: on game 2.51, swapping sound archives into the running game is still off and says why
-->

### New

- `world.useWorkspot("player", { restrictions, blockAim })` (#70): the game's restriction status effects, such as `GameplayRestriction.NoCombat`, kept on V while V acts, and aiming blocked, so a clip with an item in V's hand (a phone) stays whole at scene tier 1, where the clip's camera keeps V's view. Applied as not saved and lifted however the workspot ends: the stop, the workspot's end, a load, the package's stop. Experimental.
- `world.stopWorkspot("player", { atEnd: true })` (#70): lets the clip V plays now finish (the loop V is in, for a looping one), then lets V go from its last pose. Experimental.
- `world.writeWorkspot(name, { freeze: true })` sets the game's freeze-at-the-last-frame flag on a written workspot (experimental; in REDnode's check on game 2.51 it did not keep a spawned person on the clip's last pose, so don't count on it yet). Each written entry now says whether it `loop`s.

### Fixed

- The weather calls work on game 2.51 again (`world.weather`, `world.setWeather`, `world.resetWeather`, MCP `world_weather` and `world_weather_set`): 2.51 compiled the game's quest weather node again with the weather system in another register, and REDnode now follows whichever register the node uses. The setter, its arguments and the held flag are as on 2.5.

### Other

- On game 2.51, swapping archives that change the game's sounds into the running game is still off, and refuses with the reason. Other archives swap as before.

## 0.97.0 (2026-12-14)

<!-- nexus
Needs: game 2.51 and RED4ext 1.32.0 or later; for game 2.5, keep REDnode 0.84.0
New: world.speak and scenes.play: a person your mod spawns speaks a line, voice, lips and subtitle (experimental)
New: test sessions: an assistant can run a test in your game for up to 60 minutes once you allow it
New: a mod's window drawn on a surface in the world, such as the phone in V's hand (experimental)
New: Drop where I click in the Pins window: a pin follows the mouse and drops where you click
New: Get REDagent in the Mod Manager downloads and starts the in-game assistant for you
New: Edit in Mod Editor in every app's title bar, with Mod Editor for REDnode
New: the world node registry: pick, find, outline and hide the game's own objects, with MCP tools (experimental)
New: world.observer streams the world round another point, behind the new stream permission
Changed: world.move moves a person your mod spawned for good, with their AI's own teleport
Other: on game 2.51, sound archive swaps and the weather calls are off for now and refuse with the reason
-->

### New

- **`world.speak(person, { set, clip, wem, seconds })`** and **`world.speakSetup({ slots })`** (experimental, #69: https://github.com/Edgemodders/REDnode/issues/69): a person your package spawned says a made line, with voice, lips and subtitle, while the game runs and a written workspot keeps their body. The line is files on disk: a lip sync set with its clip (REDcode's `makeLine` writes one) and the voice as a `.wem`. REDnode puts them into one of its speaking slots, swaps it in and plays it, answering when the line has been spoken. `world.speakSetup()` installs the slots once (written on your PC from the game's files through REDbridge; give it a `line` to start every slot with, so later lines only replace files the game already had); restart the game after it, since the game reads line ids only at its start. The subtitle shows "…" for now. Needs the `bridge` and `archives` permissions. Every person `world.spawn` makes now carries a tag of its own (`rednode_p_…`), which the slots' scenes find them by.
- **`scenes.play(fact, { people, timeoutMs })`** (experimental, #69: https://github.com/Edgemodders/REDnode/issues/69): starts one of a mod's own scenes by its quest fact and answers when the scene ends (the mod's phase sets `<fact>_done`). It refuses before starting anything when a person the scene finds by tag is not in the world, since a scene line whose speaker is missing crashes the game. A scene line is how a person REDnode spawned speaks with voice, lips and subtitle while a written workspot keeps their body, for a line whose string id is registered (a voice-over map and a subtitle map entry, as EDGEquest writes them).
- **Edit in a window's title bar**: with Mod Editor for REDnode installed, every app's title bar (its ⋯ menu, or the pencil icon when there is room) has **Edit in Mod Editor**. It opens the app's files in the Mod Editor at once; an installed app is first copied to `Documents\REDnode\Mods`, and the copy runs instead of it. REDnode's own windows and the Mod Editor itself have none. A page can leave it out of a window with the `no-edit` attribute on `rn-window`.
- **Test sessions for assistants** (#57: https://github.com/Edgemodders/REDnode/issues/57): an assistant such as Claude Code can ask, with the MCP tool `test_session_start`, to run a test in your game. REDnode's new **Test session** window shows which assistant, for how long (up to 60 minutes) and why, with Allow and Deny. While a session runs, that assistant's `test_call` runs REDnode's tools that change the game (loading a save, moving V, spawning, game calls and the rest) without asking you each time. The launcher shows a red TEST line with the time left and **End**. The session also ends at its time, when the assistant's sign-in is revoked, and when the game closes. Outside a session, those tools ask as before.
- **A window on a surface in the world** (experimental, #67: https://github.com/Edgemodders/REDnode/issues/67): `world.surface({ window, entity, offset, euler, size, fov })` draws one of a mod's windows as a picture on a rectangle that follows an entity each frame, such as the phone in V's hand, with perspective; `world.clearSurface` ends it, and it ends when the mod stops. The overlay draws it, so nothing in the game covers it, and input stays with the window where it is on the screen. It shows while the overlay is closed with F10, as pins do, and hides in the overlay's hidden mode.
- **Drop where I click** in the Pins window: press it and a yellow pin follows the mouse over the game, standing where the line from the camera through the cursor meets the world. A click drops a pin there, in the set in use, named from the name box; Shift+click drops another and goes on (numbered "Name 2", "Name 3"); a right click, Esc, F10 or the button again stops. Esc stops only the drop and leaves the overlay open; a second Esc closes it as usual. Before, Drop a pin here was the only way, at V's feet.
- **Get REDagent in the Mod Manager**: the Mod Manager lists REDagent even when it is not installed, greyed, as NOT INSTALLED. Its details have **Get REDagent**, which downloads the newest REDagent from its GitHub releases (checked against GitHub's SHA-256) into REDnode's own folder, outside the game (`%LOCALAPPDATA%\REDnode\apps`), where no mod manager clashes with it, and starts it. A mod that asks REDagent (the `agent` permission, or `"requires": { "redagent" }`) offers the same button in its details while REDagent is missing. For the copy REDnode installed, REDagent's details offer **Update REDagent** when a newer one is out, and **Remove**. A REDagent installed in the game's apps folder (from Nexus or a mod manager) wins over REDnode's copy and is never changed by these buttons.
- **Input spike** (experimental, #57 step 3): the plugin's bridge methods `input.devices`, `input.inject`, `input.state` and `input.stop` play keys, mouse moves and clicks into the game by three routes, with the game in front or not, to find how an assistant's test can give the game input. The **Input spike** sample plays them; it is not in the player zip. The tool that ships comes after the spike's run, behind the ask or a test session.

- **`world.pick` names what it hit** (experimental, #24: https://github.com/Edgemodders/REDnode/issues/24): `physicsHit.object` says whether the collision line hit an entity (a door, a person, a car), a node, or a sector's shared collision (a street lamp's, a bench's: the object is then the smallest box holding the hit), with the entity's id and its node when the world node registry knows one; that node comes first in `hits` (`fromHit`). `world.pick({ exclude })` leaves node classes out, and `world.nodeKinds()` lists the classes the registry has recorded.
- **Entities outlined and hidden** (experimental, #24): `world.highlight` and `world.setVisible` take an entity id, `{ hash }`, and outline the whole entity or hide its visual components; a street lamp's node is outlined through its entity. Hidden entities show again when your package stops.
- **Scene removals** (experimental, #51: https://github.com/Edgemodders/REDnode/issues/51): `world.load` and the MCP tool `world_load` apply a format 3 scene's `remove` edits, hiding the game's own objects through the world node registry (started if needed), and answer `removed` and `pending` (hidden when their area loads). `world.unload` shows them again, and so does your package stopping. `edits: false` leaves them out.
- **`world.setVisible` also hides a node's render proxy** (as RED Hot Tools does): some meshes, a piece of cardboard in a cooked static mesh node for one, stayed drawn when only the node was hidden.
- **`world.nodes()` and `world.lookup()`** (experimental, #24): the world's nodes around a point, nearest first, and a node by its id, its node reference (`#name`, `$/...`) or its global id. MCP tools `world_pick`, `world_nodes`, `world_node` (read only) and `world_set_visible`, `world_highlight` (asking first) bring the world node registry to assistants.
- **`world.observer(point)`** (experimental, #24) makes the game load the world around another point than V, such as an editor's free camera, and `null` gives it back. It needs the new **stream** permission; one package holds it at a time, the launcher shows a STREAM line with End while it lasts, and it is given back when the package stops, when a save loads and at the main menu. The world loads around both places, V's and the point, so V stays on loaded ground.
- **`"worldNodes": true`** in a package's manifest starts the world node registry with the game while the package is switched on, so it knows the sectors from the first load.

### Changed

- **Whole numbers to the game's whole-number types**: a number REDnode builds itself for a game call (an entity's outline colour, for one) is written whole, where `2` was written `2.000000` and refused.
- **Faster picks right after a load**: the world node registry works out the boxes of the nodes near the camera a little each frame (up to 1 ms), so the first pick after a load no longer spends seconds on them; picks read the registry without holding back the game's streaming, and answer `waitMs`.
- **A hidden door stays a working door across a save load** (#52: https://github.com/Edgemodders/REDnode/issues/52): a hidden entity node that streams in again is hidden only once its entity has come in, so showing it later brings back the working door, not its proxy alone; `world.node` answers `entityInWorld` for entity nodes.
- **`world.lookup` finds a node by its alias**: a node reference such as `#q001_door_v_flat` is resolved by the game itself (`ResolveNodeRef`), not hashed from its text, which matched no node.
- **`world.pick` casts over `["Static", "Dynamic", "Vehicle", "AI", "Ragdoll"]` by default** (it was `["Static"]`), so its line stops at props, cars and people too.
- **On game 2.51**: `world.bones`, the sound state and the Sound Tracer find their places in 2.51's code, and the world node registry (`world.pick`, `world.node`, `world.highlight`, `world.setVisible`) runs on 2.51: the sector's destructor, which 2.51's address list no longer names, is found in the sector's own vtable, and hidden nodes are hidden again when they stream back in by a check each frame, since 2.51 has no attach function to hook. Two parts are off on 2.51 for now and refuse with the reason: swapping sound archives into the running game (the 2.51 game opens its sound paks in a new way) and the weather calls (`world.weather`, `world.setWeather`, `world.resetWeather`, MCP `world_weather` and `world_weather_set`), whose place in 2.51's code is not found yet.
- **Archive swaps on game 2.51** (REDswap 1.1.0): `archives.reload`, the MCP tool `archives_reload` and written workspots swap archives into a running 2.51 game again. Sound archive swaps stay refused on 2.51.
- **Built for game 2.51**: REDnode and REDswap are built against RED4ext.SDK's game 2.51 work (wopss/RED4ext.SDK pull requests #241: https://github.com/WopsS/RED4ext.SDK/pull/241 and #246: https://github.com/WopsS/RED4ext.SDK/pull/246, from the Edgemodders fork until they are merged), so RED4ext (1.32.0 or later) loads them on 2.51 and no longer on 2.5. For a game kept on 2.5, keep REDnode 0.84.0. Every address they ask RED4ext for is in 2.51's list, apart from those of the parts above, which they look up without stopping the game. Since 0.92.3 they also take in psiberx's pull request #246 (https://github.com/WopsS/RED4ext.SDK/pull/246), which frees game objects with the game's own registry lock, as the 2.51 builds of RED4ext, Codeware, ArchiveXL and TweakXL do.
- **`world.move` on a person** (#50: https://github.com/Edgemodders/REDnode/issues/50): a person your mod spawned is now moved by their AI's own teleport, as the game's quests move people. Before, the move answered true and the person's AI put them back where they were. A person in a workspot leaves it, is moved and plays it again at the new place, on the entry `world.jumpWorkspot` last moved them to. The call answers once the person stands there, which takes as long as leaving the workspot (about 1 to 4 s), so move a person when a drag ends; a move asked for while one runs replaces its place. Props and other entities move as before.

## 0.84.0 (2026-12-01)

<!-- nexus
New: game.save() and game.deleteSave() make and delete saves; game.saves() gives each save's picture and size
New: game.saves() and game.load() list and load saves at the main menu or in a game; MCP game_saves, game_load
New: world.place() and teleports by a journal path or node name, even far from V; MCP world_place
New: game functions take a NodeRef as a string, such as "#name"; before, every such call was refused
Changed: the Console shows a Running… line with the seconds while an entry runs
Fixed: a load at the main menu shows the game's loading screen and reaches the world
Other: new optional pack Save Manager for REDnode; Mod Editor for REDnode 0.3.0 adds API Docs and completion
-->

### New

- Saving and deleting saves, for Save Manager for REDnode: `game.save()` saves the game V is in as a new manual save, as the game's Save menu does, and answers with its name once the game has written it (refused while the game does not allow saving, with the reason, at the main menu, and with no free manual slot); `game.deleteSave({ save })` deletes a save from the game as its Load menu does, then reads the list again and throws if the save is still there or another went too. Both need the **saves** permission, whose description now says it covers making and deleting saves. `game.saves()` gives each save's `size` (its data, in bytes) and `screenshot` (the game's own picture of it).

- Places by name (#63, for EDGEmobile): `world.place({ nodeRef })` or `world.place({ journal })` says where a place is, by its world node reference (`"#name"` as quest files give it, `"$/…"`, or its hash) or a journal entry's path such as `points_of_interest/safehouses/judys_apartment`, even far from V: the running game gives the place while its node is streamed in, the world's cooked map pins (read through REDbridge) otherwise. `game.player.teleport({ journal })` moves V there, and the MCP tools `world_place` (read only) and `game_teleport` with `journal` do the same for assistants.
- Every game function that takes a `NodeRef` now takes one as a string, `"#name"`, `"$/…"` or its hash, hashed as the game hashes it; before, every such call was refused, `game.player.teleport({ nodeRef })` and MCP `game_teleport` with `nodeRef` included.
- Saves and loading (#57, for tests run by an assistant): `game.saves()` lists the player's saves, newest first, from the main menu or a game, each with its name, type, time, location and tracked quest in the game's language, level, play time, life path, body, difficulty, game version and whether it is modded. `game.load({ save })` loads one by name or index, and `game.load({ last: true })` loads the last save (the game's Continue at the main menu, its quick load in a game); it waits until V is in the world and says how long it took. Loading needs the new **saves** permission, since it leaves the game the player is in. The MCP tools `game_saves` (read only) and `game_load` (asks first) do the same for assistants.

### Fixed

- A load outside a game (`game.load()`, MCP `game_load`, Saves test's Load and Continue) goes through the game's main menu as its own Load menu does, with the save's loading screen made ready first, and on the opening "press Space" screen it is refused with a note to press Space first. Before, it loaded the world behind a loading screen that never ended.
- `world.place` and MCP `world_place` give the running game's place (`from: "game"`, `loaded: true`, with a facing) when the node is streamed in; before, the game's answer was never read and every place came from the map pins.

### Changed

- The Console shows a dim **Running…** line under an entry while it runs, counting the seconds (and pointing to **Stop** after 10 s); the result takes its place, and what the entry prints shows above it. Before, only the small RUNNING in its title bar said a slow call was still going.

## 0.81.0 (2026-11-30)

<!-- nexus
New: world.bones reads the live pose of a skeleton (bones, parents, transforms); MCP world_bones for assistants
New: V as an actor: world.useWorkspot("player") plays a workspot on V, written ones too; V is given back at the end
New: MCP window_places says where each overlay window is on the screen, to crop game_image
New: Edit in the Mod Manager opens a mod in an editor, such as the new Mod Editor for REDnode pack
Changed: under Proton, far fewer overlay processes: 2.6 GB instead of 8.7 GB in our test
Changed: Get REDbridge works under Proton, with REDbridge's self-contained build
Changed: the Console is resizable, and asks before closing while its TweakDB changes are in place
Changed: a mod switched on takes the keyboard, and the Mod Manager's search has it as it opens
Fixed: a crashed overlay page loads again instead of staying blank
Fixed: when solo mode ends, the windows it hid come back above the full-screen app (#65)
Fixed: an AIPositionSpec built through api holds its place, so the game's move commands work
Other: new optional packs: Proton Tools for REDnode and Mod Editor for REDnode
-->

### New

- `world.bones(entity, { components, bones, space })` reads the live pose of an entity's skeleton: each bone's name, parent and rig, its model-space transform as the game holds it, its transform relative to its parent, and with `bind: true` its rig's bind pose, the deformation helpers included (#62, for REDcode). The MCP tool `world_bones` reads it for assistants.
- V as an actor (#47, for REDcode's Animation Tools and EDGEdir): `world.useWorkspot("player", { workspot })` plays a workspot on V, the game's own player workspots or one written with `world.writeWorkspot` on V's skeleton, and `world.jumpWorkspot`, `world.stopWorkspot` and `world.workspotState` take `"player"` too. V is given back when the workspot ends, at `stopWorkspot`, and when the package stops. Experimental: `tier` raises V's scene tier while it plays, so the player cannot walk V out of it.
- The MCP tool `window_places` (#64, for EDGEweb's Screenshot Dossier) says where each open overlay window is on the screen, front to back: its id, title, package, layer, whether it shows and what hides it, and its box in page pixels, in the game's pixels and as a share of the screen, to cut a window out of `game_image`. Every page lists what it draws inside its box, its `rn-window` panels (and the launcher's tab) with their boxes, and `drawn`, the box round the shown ones, which is the box to crop by. Packages with the `mcp` permission read it through `kernel.mcp()`.

- `tweakdb.changes()` lists a package's own TweakDB changes still in place, which REDnode undoes when the package stops, so a package can warn the player before it closes.
- **Edit** in the Mod Manager's details opens a mod in an installed editor: any package that provides the `mod-editor` role and exports `edit` from its service file, such as the new **Mod Editor for REDnode** pack.
- New `admin` calls, for packages the player allowed `admin` (the Mod Editor): `admin.packages()` lists every package with its folder, `admin.setDebug(id, on)` is a package's Debug switch, `admin.inspect(id, "mod" | "page")` opens its Node debugger or its window's DevTools, and `admin.log(id)` and `admin.onLog(fn)` read the mod log.

### Changed

- Under Proton on Linux, REDnode's overlay uses far fewer processes, since each one costs about 600 MB there against about 80 MB on Windows: app pages share one renderer, the network service runs inside the host, and Node mods share one mod process unless you set one apart in the Mod Manager. `"fewProcesses"` in the overlay's `settings.json` sets it: `"auto"` (on under Proton, off on Windows), `"on"` or `"off"`. Details: https://edgemodders.github.io/REDnode/linux.html
- `admin.restartTask` also reloads the package's page when its window is open, so a saved change to a page app shows with hot reload off.
- The Mod Manager's **In the game** for a mod's Node debugger brings it to the front when it is open already, behind other windows.
- The Console is resizable (520 x 300 at the least), and its ✕ asks before closing while TweakDB changes made from it are in place, since closing undoes them: **Close and undo** or **Keep open**.
- A click on a package's name in the launcher closes the launcher after it, and clears its filter.
- A package switched on from the launcher or the Mod Manager takes the keyboard when its window opens, and the Mod Manager's search box has the keyboard when it opens, so typing at once searches. Keys stayed with the launcher before.
- **Get REDbridge under Proton** (Linux): REDnode fetches REDbridge's self-contained build there (`-win-x64-selfcontained.zip`, .NET inside), unpacks it itself, and starts it with no .NET check, since a Proton prefix has neither PowerShell nor `tar.exe` and cannot get .NET's installer to run. A REDbridge carrying its own .NET starts without one on Windows too. Needs a REDbridge release with that zip. On Windows, unpacking still goes through Windows' `tar.exe`; without it, REDnode unpacks the zip itself instead of through PowerShell.

### Fixed

- An overlay window whose page crashed (or ran out of memory) is loaded again, up to 3 times a minute, instead of staying blank.
- An `AIPositionSpec` built by `api` (the target of the game's move commands, such as `AIMoveToCommand`'s `movementTarget`) now holds its place: REDnode sets it through the game's own `SetWorldPosition`. Filled by its fields alone it read as empty, and a person sent a move command left the world. An entity target is set through `SetEntity` and refused with a clear error if the game leaves it empty.
- The UI kit, Perf, Game state, Layers test and Fill test samples have a ✕ close button in their title bars, as every other window has.
- When solo mode ends, the windows it hid come back above the package that had it (#65). Before, they came back below it, so a full-screen package such as EDGEbuilder in Edit mode took the clicks meant for them.

## 0.75.0 (2026-11-26)

<!-- nexus
New: Load modded saves without the mod check, a launcher switch: no Mod Verification popup (off by default)
New: world.load reads EDGEbuilder's scene format 3; its edits to the game's own world are not applied yet
-->

### New

- **Scene format 3** ([#51](https://github.com/Edgemodders/REDnode/issues/51)): `world.load` and MCP's `world_load` read EDGEbuilder's scene format 3, the scenes that remove the game's own objects. The objects load as before; the world edits are not applied yet, and the answer's `notes` say how many were left out, of which kinds.
- **Load modded saves without the mod check**, a switch in the launcher's Settings (off by default): game 2.5 sends a save made with mods through its mod check and a Mod Verification popup; with the switch on, the title screen's Continue and the Load menu load it as they load any other save. It works beside other mods that change the same check, such as Remove Mods Menu.

## 0.73.1 (2026-11-25)

<!-- nexus
New: fight events: game.on('combat') and game.on('npcDowned') with the person's faction and whether V did it
New: a person spawned with world.spawn stands on the ground, so their workspot plays on the ground
New: world.ray, and world.pick over more collision groups, so objects baked by EDGEbuilder stop it
New: service.providers and service.onProviders list every mod that provides a role
New: agent.ask takes tools: false and a model (sonnet, opus, haiku); needs REDagent 0.4.6
Changed: agent.ask sends the whole context, up to 64 KB, and refuses more instead of cutting it
New: the Fight test sample
-->

### New

- **A person spawned on the ground** ([#59](https://github.com/Edgemodders/REDnode/issues/59)): `world.spawn` puts a person (and anything with `ground: true`) on the ground under the place given, since a person plays a workspot from where they were spawned and one spawned in the air played it in the air. `ground: false` keeps the place exactly; `world.spawn` answers `position`. MCP's `world_spawn` and `world.load` do the same.
- **`world.ray`** ([#59](https://github.com/Edgemodders/REDnode/issues/59), [#60](https://github.com/Edgemodders/REDnode/issues/60)): where a line first meets the world's collision, over the collision groups you name (the game's own names only; default `Static`), with the group that stopped it.
- **`world.pick` groups** ([#60](https://github.com/Edgemodders/REDnode/issues/60)): `groups` casts the physics line over more collision groups than `Static`, so objects baked by EDGEbuilder (in `Dynamic`) stop it; `physicsHit.group` names the group.
- **`service.providers` and `service.onProviders`** ([#58](https://github.com/Edgemodders/REDnode/issues/58)): every package that provides a role, switched on or not, with its folder, whether its service runs and its manifest as written, and a handler told when that list changes. For a mod that shows a button per provider, such as EDGEbuilder's Tools.
- **Fight events** ([#61](https://github.com/Edgemodders/REDnode/issues/61)): `game.on("combat")` hears V enter and leave combat (`inCombat`), and `game.on("npcDowned")` hears every person defeated or killed, with their `entity`, `record`, `affiliation` (a record id such as `"Factions.Maelstrom"`), `killed`, and `byPlayer` (V or V's companion). The game sends them as they happen, from its own handlers, never by polling. Sample **Fight test**.
- **`agent.ask` options** ([#54](https://github.com/Edgemodders/REDnode/issues/54)): `tools: false` answers from the question and context alone, with no tool calls, and `model` picks a family (`"sonnet"`, the default, `"opus"` or `"haiku"`), which REDagent maps to its newest model. Needs REDagent 0.4.6.

### Changed

- **`agent.ask` sends the whole context, up to 65,536 characters of JSON** ([#54](https://github.com/Edgemodders/REDnode/issues/54)), and refuses a bigger one, or a question over 20,000 characters, with an error. Before, REDagent cut the context at 8,000 characters and the host cut a long question, without a word.

## 0.70.0 (2026-11-25)

<!-- nexus
New: world.load takes kinds and skip, to load only a scene's people or leave objects out
New: tools can call a mod's functions through the editor channel, after the player allows it
New: pins get an id that survives a rename, and Drop a pin here saves the way V faces
New: game.player.body() says V's body type, for workspots and garments made for it
New: tooltips on ui buttons, toggles, sliders, inputs and dropdowns
Fixed: in a windowed game the overlay's cursor follows the Windows pointer in the menus
-->

### New

- **`world.load` filters** ([#49](https://github.com/Edgemodders/REDnode/issues/49), [#48](https://github.com/Edgemodders/REDnode/issues/48)): `kinds` loads only objects of those kinds, such as `["npc"]` for a baked scene whose props are already in the game's world, and `skip` leaves out objects by their id in the scene. Both are in the answer's `skipped`, and MCP's `world_load` takes them too.
- **Tools can call a mod's service** ([#48](https://github.com/Edgemodders/REDnode/issues/48)): `POST /editor/service.call` on the editor channel, after the player allows that tool and that mod in the Editor request window. `service.caller()` names the tool.
- **A pin's id and facing** ([#50](https://github.com/Edgemodders/REDnode/issues/50)): every pin in a `.pins.json` file gets an `id` that stays when it is renamed, and **Drop a pin here** saves the way V faces as `yaw`. Still format version 1; `world.pins()` lists both, and `world.pinSet` keeps them.
- **`game.player.body()`** ([#47](https://github.com/Edgemodders/REDnode/issues/47)): V's body from character creation, `"wa"` or `"ma"`, so a mod can pick the workspot or garment made for it.
- **Tooltips on ui controls** ([#55](https://github.com/Edgemodders/REDnode/issues/55)): `tip` on `ui.button`, `ui.toggle`, `ui.slider`, `ui.input` and `ui.select` shows a tooltip when the cursor rests on the control, a disabled one too, so a button that waits can say why. `set({ tip })` changes or clears it, and a tooltip already showing takes the new text. The Hello mod sample shows it.

### Fixed

- **The cursor in a windowed game** ([#56](https://github.com/Edgemodders/REDnode/issues/56)): with the game in a window smaller than the screen, the overlay's cursor now follows the Windows pointer in the game's menus, at its speed, and is not drawn outside the game's window. Full screen it moves as before. MCP's `game_state` says whether the game is windowed (`gameWindow`).
- A UI kit tooltip stayed on screen when the cursor moved from its control onto a part of the window with no tooltip of its own; it now goes.

## 0.69.0 (2026-11-21)

<!-- nexus
New: Hide on a click in the game, a launcher switch: a click outside REDnode hides it all, HUD widgets too
-->

**New**

- **Hide on a click in the game**: a switch in the launcher's Settings, off by default. With it on, a click outside REDnode's windows hides the whole overlay, HUD widgets too, instead of leaving windows pinned to the HUD on screen. F10 brings it back.

## 0.68.2 (2026-11-21)

<!-- nexus
New: A dropdown for Node mods' windows and pages (ui.select, rn-select in the UI kit)
New: Each app's window shows its version beside its title; a launcher switch turns it off
Changed: The Mod log window is resizable, and keeps its size across starts
-->

**New**

- A dropdown for windows and pages: `ui.select(label, options, { value, onChange })` in Node mods' windows, and `rn-select` with `rn-option` in the UI kit. The list opens inside the window, below the box or above it near the bottom, scrolls past about 10 options, and works with the mouse and the keys (arrows, Enter, a letter to jump, Esc to close). A page's own `<select>` likely never opens in the game, so use these. The UI kit sample has one, and the VATS spike's zoom choice is one now. Docs: https://edgemodders.github.io/REDnode/overlay-apps.html
- Each app's window shows its version, dimmed, beside its title. The launcher's Settings has **Versions in title bars** to turn them off.

**Changed**

- The Mod log window is resizable: drag the grip in its corner. Its size is kept across starts.

## 0.67.3 (2026-11-18)

<!-- nexus
New: Hide in the pause menu, on by default (F10 still shows REDnode there)
New: A key for any app: shows only that app with the cursor; full-screen apps keep their view
New: You choose which mods may call other mods' tools (Mod Manager, Calls)
New: Weather for mods: set it, hold it, give it back (blends back to the weather from before)
New: Workspots on people you spawn, and workspots written from your own clips
New: Experimental world node picking, for EDGEbuilder's inspector
Changed: The launcher's filter box takes the keyboard when the launcher opens
Fixed: Update REDbridge while it was running kept the old version
Fixed: Buttons disabled from code stayed clickable in the Key and Editor request windows
-->

**New**

- **Hide in the pause menu**, a switch in the launcher's Settings, on by default: the game's pause menu (Esc) hides REDnode, its windows and its launcher tab, and it comes back as it was when you close the pause menu. F10 in the pause menu still brings REDnode up there. Modders: `game.state().pauseMenu` says the pause menu is open.

- Your say over which mods may call another mod's tools (#22): a package lists the tools it calls in its manifest (`"calls": ["voice.speak"]`), and you allow each in the Mod Manager's new **Calls** section. A call you have not allowed is refused at once with the reason, never a prompt in the middle of play. Read-only tools stay open to every mod. The Admin Tools pack's Tools Manager gets a **MODS** switch per tool and per package (on for any mod, allowed only, or off) and **Mods: off for new packages**; its recent calls show mods' calls too. Docs: https://edgemodders.github.io/REDnode/services.html#calls-from-mods-22-built

- Experimental, for EDGEbuilder's world inspector (#24): `world.pick()` lists the world's nodes along the camera's view (buildings, street furniture, decals, lights), each with the sector and node it comes from; `world.highlight()` outlines one and `world.setVisible()` hides one for the session (shown again when your mod stops). Objects placed as entities, such as street lamps and traffic lights, cannot be picked yet. A port of RED Hot Tools' world node registry to game 2.5, started only when a mod uses it. Docs: https://edgemodders.github.io/REDnode/world.html#world-node-registry-24

- Workspots on a person you spawned (#39): `world.spawn({ record, workspot })` gives the person one of the game's poses or loops (a `.workspot` file), `world.useWorkspot(id)` plays it where they stand (another workspot spawns them again carrying it), `world.workspotState(id)` and `world.stopWorkspot(id)`. AI assistants get `workspot` on `world_spawn` and the `world_animate` tool, asking first. Gameplay workspots loop; a quest's plays once, briefly. Docs: https://edgemodders.github.io/REDnode/world.html#a2-built-rednode-0668

- Your own workspots for a person's animations (#46, for EDGEdir): `world.writeWorkspot(name, { clips })` writes a workspot holding the clips you list (any animation set, quest clips too), each looping until you move on, and swaps it into the running game; spawn a person with it and move between clips with `world.jumpWorkspot(id, name)`, which goes at once with a smooth blend (and answers false when the person is not in the workspot yet). Needs REDbridge and the `bridge` and `archives` permissions. Docs: https://edgemodders.github.io/REDnode/world.html#a-written-workspot-the-call-rednode-0669

- Weather (#46, for EDGEdir): `world.setWeather("24h_weather_rain", { blend: 10 })` sets the weather and holds it, as a quest does, until `world.resetWeather()` gives it back to the game's own cycle; `world.weather()` reads the state, who holds it and every state the world has. A `WeatherPresets` record works too (`"WeatherPresets.Fog"`). Giving the weather back, or your mod stopping, blends back over 10 s to the weather from before (a quest's weather goes back to the quest), then lets the game's cycle carry on; `world.resetWeather({ restore: false })` only releases the hold. A save made while REDnode held the weather does not stay stuck. AI assistants get `world_weather` and `world_weather_set` (which asks first). Game 2.5 has no script call for this; REDnode does what the game's quest weather node does. Docs: https://edgemodders.github.io/REDnode/world.html#weather-46-built-rednode-06610

- A key for any app: **Key binding…** in an app's title bar (the key icon, or ⋯), or **Key** in the Mod Manager's details. The key shows only that app, with the cursor; pressed again it hides the app and gives the game its input back. An app that covers the whole screen, such as EDGEbuilder, keeps its view: the key hides only its panels, so you still move what you selected with its gizmo and turn its camera with the right mouse button, and the next press brings the panels back. The app stays as it was (edit mode, solo mode, selection); F10 brings the overlay back as it was. REDnode refuses keys the game uses, read from the game's own key bindings and your changes to them (on game 2.5: F2, F6, F7, F8, F11, F12, the numpad and a few others are free). Modders: `ui.onAppKey((shown, panels) => ...)` hears it. Docs: https://edgemodders.github.io/REDnode/overlay-apps.html#an-apps-key

**Changed**

- Opening the launcher puts the keyboard in its **Filter mods...** box, so you can type a mod's name at once.
- `world.useWorkspot`'s `entry` jumps at once (it waited for the clip playing to end, which can be many seconds), and takes an entry id or a name from `world.writeWorkspot` too.
- A mod that calls another mod's `@tool` function that changes something (not `@readonly`) is now refused until it lists the call in `"calls"` and you allow it. Counter panel and Roles test show how.

**Fixed**

- **Update REDbridge** in the Mod Manager while REDbridge was running: the download finished, but the old version kept running and the button stayed, and pressing it again did nothing. The running REDbridge now stops as soon as no call waits, the next call starts the new one, and the update is no longer offered once it is downloaded.
- The UI kit's `rn-button` takes `button.disabled = true` from code, as a native button does; before, only the `disabled` attribute worked, so the Key request and Editor request windows' buttons stayed live while busy.

## 0.65.3 (2026-11-15)

For game version 2.5.

**New**

- EDGEhack's tools for in-game assistants (EDGEhack, the quickhack editor): REDagent can find and describe the game's quickhacks, make new ones, change their costs, texts and effects, write their scripts and try them live, as `edgehack__hack_*`. Its quickhacks go on EDGEhack's Desk unless a project is named. The reads run at once; every change asks the player first. EDGEhack's server shares REDnode's REDbridge. Docs: https://edgemodders.github.io/REDnode/mcp.html#edgehacks-tools-h46
- A filter box at the top of the launcher: type part of a name to find any installed package, pinned to the launcher or not, names starting with it first.
- The **Pins** window (World pins, #43): every pin in the world, nearest first, with its distance and **Go there**, which moves V beside it, facing it. **Drop a pin here** puts a named pin at V's feet. Your pins go in sets, each a `.pins.json` file you can show or hide, make new, or open from a mod project; they come back each time the game starts. **Click a pin to go there** (off by default) moves V to a pin you click while the overlay is interactive, and **Hide all** hides every pin. Docs: https://edgemodders.github.io/REDnode/world.html#wp3-build
- The controller in Node mods: `input.onGamepad(fn)` hears each change of the player's controller (buttons pressed and released, the triggers from 0 to 1, connected or gone), read by the plugin while the game is in front; `input.gamepad()` gives the last state heard. It only reads: the game still gets every button. Xbox pads through XInput; Sony pads (DualSense, DualSense Edge, DualShock 4) from their own reports over USB or Bluetooth, read only, so the game keeps their haptics, adaptive triggers and light bar.
- The **Controller test** sample, in the player zip: shows what REDnode reads from your controller (the buttons held, both triggers, which buttons have been seen) and logs each press to the Mod log.
- `secrets.askShared(service, { replace: true })` asks the player for a new key even when one is saved, in REDnode's Key request window, which shows the saved key's last 4 characters and a **Replace** button. For a key the service refused, or a "change the key" button. Denied, the saved key stays. Docs: https://edgemodders.github.io/REDnode/keys.html#keys-for-packages
- `world.goTo(id)` moves V beside a pin; `world.pinSet.save`, `load`, `show` and `remove` keep a package's pins in `.pins.json` files, the same files the Pins window opens. `world.pins()` now gives each pin's `set` and `hidden`.

**Changed**

- EDGEmat's tools for in-game assistants now share REDnode's own REDbridge (https://github.com/Edgemodders/REDnode/issues/40), so one REDbridge runs while you play: REDnode carries EDGEmat 0.3.2 and EDGEhack 0.1.2's servers. `"edgematBridge": "own"` in the host's settings gives EDGEmat its own again.
- The launcher's "more in the Mod Manager" line is gone: **Open**, beside the new filter, says in its tooltip how many more packages and new ones the Mod Manager has.
- A package's name in the launcher is a link: a click switches it on if it is off, shows the windows you closed, or brings it from another space into this one.

## 0.62.4 (2026-11-11)

**New**

- Try Live on the editor channel (https://github.com/Edgemodders/REDnode/issues/44, for EDGEhack): a tool on your PC can change the game while you play, after you allow it in REDnode's new **Editor request** window: `tweakdb.apply` (clone, create, set and append, in order), `tweakdb.reset` (puts everything that tool changed back), `quickhacks.refresh` (V's quickhack list, so changed effects apply) and `player.give`. A tool's changes are undone when REDnode stops. Docs: https://edgemodders.github.io/REDnode/overlay-apps.html#try-live-changing-the-game-from-a-tool
- Quickhack functions (https://github.com/Edgemodders/REDnode/issues/42, for EDGEhack): `quickhacks.define(items, { canUse, onLand })` gives a quickhack, or a family of them, a scan check that decides per person whether it shows usable or disabled (with your own text), and a function that runs when it lands. The function gets the target (level, health, kind) with `damage(amount)` and `addEffect(effect)` from V, and the hack (action, tier, spread). While a check waits, the hack shows "Checking..." for a second the first time V scans someone; with no answer, the game's own result stands. A package's functions go when it stops. Docs: https://edgemodders.github.io/REDnode/quickhacks.html
- `REDnode_EntityText(name, entityID, text)` for scripts: a game event with an entity and a text, which reaches mods as `entityId` and `text`.
- The Quickhack test sample, in the player zip.
- World pins (https://github.com/Edgemodders/REDnode/issues/43): a pin can follow an entity (`world.pin({ at: id, ... })`), and takes a `style`: its colour, font, title and text sizes, post height, and `scale`. `"fit"` (the default) shrinks with distance down to a smallest size and is dimmed behind walls; `"world"` has a real size and hides behind walls; `"screen"` keeps one size and shows through walls. REDnode tells walls apart with the game's own ray casts. `world.pinStyle` restyles one pin or sets the style for all of a package's pins.
- `label` on `world.spawn` pins what it spawns: the pin follows the entity and goes when it is removed. `world.load(scene, { label: true })` labels every object of a scene with its id.
- MCP tools `world_pin`, `world_unpin` and `world_pins`: assistants can drop pins at a place or on an entity. They only draw, so they do not ask first.

**Changed**

- Each pin colour now has its own post and edge arrow (they were always the HUD's cyan).

**Fixed**

- Vortex can install REDnode: its deploy stopped with "Invalid package ...\host\resources\app.asar". Vortex is an Electron app, and Electron treats any file named `.asar` as an archive to look into, so it could not link or copy REDnode's. The overlay host's code now ships as a plain `host\resources\app` folder, with no `.asar` file. This also ends a deploy failing on that one file while the game ran. After updating by hand, the old `host\resources\app.asar` can be deleted; it is no longer used.
- Try Live: `tweakdb.apply` keeps a record an earlier try made (TweakDB cannot remove one) and sets its flats again, so a tool can send the same try again in one session.
- `tweakdb.set` takes text keys: an item's `displayName` and other `gamedataLocKeyWrapper` flats accept a number, `"LocKey#27968"` or a named key such as `"LocKey#MyMod-Name"`, and read back as `"LocKey#<number>"`. Before, they were refused with "cannot be set from JSON yet".

## 0.59.1 (2026-11-10)

For game version 2.5.

**New**

- World pins, experimental (https://github.com/Edgemodders/REDnode/issues/43): `world.pin({ at, title, text?, color?, height? })` drops a glowing post with a label (its title, a line of text and the distance) that can be seen from any distance and through walls; out of view, the label waits at the screen's edge with an arrow to turn toward. `world.unpin`, `world.pins` and `world.clearPins` go with it. REDnode's overlay draws them, placed each frame where the pin is, so they change nothing in the game. A package's pins go when it stops, and every pin goes when the game session ends.

**Fixed**

- F10 showed only the cursor, with no launcher or apps, when the game was started from VS Code (EDGEdeck's Run game, a terminal or a Claude session): the game passed VS Code's `ELECTRON_RUN_AS_NODE` setting on to REDnode's overlay host, which then quit at once without a log. The plugin now starts the host without it.
- REDnode's overlay host now ends as soon as the game starts to quit, instead of with the game's process. When a quit stalled and left the game's process open, the host stayed too and kept its files locked, so a mod manager could not deploy over REDnode (its error named `host\resources\app.asar`) until the stuck game was ended in Task Manager.

## 0.58.0 (2026-11-05)

For game version 2.5.

**New**

- Title-bar buttons for Node mod windows (https://github.com/Edgemodders/REDnode/issues/38): `ui.window({ titleButtons: [{ id, label, icon, onClick }] })` puts buttons of the mod's own beside close, with an icon from the UI kit (`key`, `settings`, `back`, `refresh`, `help`, `pin`...) or the label as text, and `on: true` for a lit switch. The window's own actions move into its ⋯ menu when there are more than three. Page apps get the same with the UI kit's `rn-window` `titleButtons` property.
- `win.set({ title, titleButtons, children })` changes an open Node mod window in place, with the same place and size and no flicker, so one window can hold several views (https://github.com/Edgemodders/REDnode/issues/38). Nodes taken out keep their state.
- `world.spawn` and `world.load` take `alwaysSpawned: true`, and the MCP tool `world_spawn` takes it too: it asks the game to keep an object spawned wherever V is, for objects far from V such as around an editor camera (https://github.com/Edgemodders/REDnode/issues/41).
- A sample, **Views mod**: one window with two views, swapped with `win.set`, and three title-bar buttons.

**Changed**

- EDGEmat's tools for in-game assistants use REDnode's own REDbridge instead of starting a second one beside it (https://github.com/Edgemodders/REDnode/issues/40), so one REDbridge runs while you play. It needs an EDGEmat newer than 0.3.1. This release still carries 0.3.1, so nothing changes yet: a later REDnode release with the newer EDGEmat turns it on. `"edgematBridge": "own"` in the host's settings gives EDGEmat its own again.

**Fixed**

- When another program holds REDnode's MCP port (41820) as the game starts, REDnode now tries again every 10 seconds instead of giving up for the session, and the launcher's Settings say which program holds it. Before, an assistant signing in reached that other program, and no Connect window showed in the game.

**Other**

- Port 41820 is kept for the game's REDnode: a host run from the repo or started by a test uses 41821 (`--mcp-port=<n>` for another).

## 0.56.1 (2026-11-03)

For game version 2.5. With it, the first release of the [UI Tools](https://www.nexusmods.com/cyberpunk2077/mods/36958) pack: the UI Workbench inspects the game's own UI and builds native UI of your own.

**New**

- Ink markup: a native HUD panel can be written as an `.ink.html` file, with REDnode's ink tags as HTML (`<column gap="10">`, `<text style="label">{title}</text>`, `<list items="contracts" key="id">`), and put on the game's UI with `ink.load("board.ink.html", handlers, data)` or `ink.parse(source)`. `{name}` reads named data and a list item's fields; `view.set(data)` sends only what reads the changed data. A mistake is refused with its file, line and column. The first step of UI Tools. See https://edgemodders.github.io/REDnode/ink.html#ut1-build-rednode-0510
- A sample, **Ink markup**: a HUD panel with a health bar and a list of contracts from `board.ink.html`. Also in the player zip.
- Esc for a page that asks for it (https://github.com/Edgemodders/REDnode/issues/34): with the web's Keyboard Lock API, `navigator.keyboard.lock(["Escape"])`, Esc comes to the focused page as a key instead of leaving interactive mode, so an editor can cancel a drag or a move with it; `navigator.keyboard.unlock()` gives it back. F10 always leaves. See https://edgemodders.github.io/REDnode/overlay-apps.html#keys-and-modifiers
- A test sample, **Input test**: modifiers on clicks, a page's own edit keys beside a text field's, and Take Esc.
- Reading the game's own UI (needs Codeware): `ink.layers()` lists the game's ink layers and HUD pieces, `ink.read()` reads a tree of widgets in one call (class, name, visibility, box on screen, controller, text), `ink.inspect(id)` gives one widget in full (path, its parents, controllers, the `.inkwidget` file it came from, every property, and an `api` reference), `ink.at(x, y)` finds the visible widgets under a point, and `ink.boxes()` gives every visible widget's box in one call, for a page that highlights what is under the cursor as it moves. Reads only. They are what REDnode UI Tools' UI Workbench is built on. See https://edgemodders.github.io/REDnode/ink.html#ut2-build-rednode-0530

- For admin pages: `admin.setOpen(id, open)` switches a package on or off, as the launcher's switch does, and `admin.projectsFolder(name)` makes a folder under `Documents\REDnode` and watches it as a development folder. `ink.check(source)` checks ink markup without putting it on the game's UI, and answers the first mistake with its line and column. A package's own page may now connect to its own service. What the UI Tools pack's editor is built on.
- `world.spawn({ ..., wait: false })` resolves as soon as the entity is created, without waiting for it to be in the world (far from V, or still streaming in), and keeps it as the package's spawn: move, remove, the respawn after a swap and the clean-up at stop all work. `world.spawned()` says whether each one is in the world (`attached`), and `world.load(scene, { wait: false })` loads a far scene in full (https://github.com/Edgemodders/REDnode/issues/35).

- `ui.image(src, { width, alt, onClick })` in the UI builder: a picture in a Node mod's window, from a file in the package's folder or its data folder (`pkg.dataDir`), a `data:` URL or the picture's bytes. `set({ src })` shows another one, or the same file again after the mod wrote over it; a picture that cannot be shown says why. For a mod that makes or fetches pictures, such as a before and after (https://github.com/Edgemodders/REDnode/issues/37). See https://edgemodders.github.io/REDnode/overlay-apps.html
- A sample, **Image mod**: pictures from the package, from bytes and drawn into the data folder, a larger view on click, and two that cannot be shown.

- On a page that covers the game view (`"fill": "screen"`), an `rn-window` with `resizable` resizes inside the page by its corner grip, with `min-width` and `min-height`, its size kept for the page and **Reset position and size** in its title bar. See https://edgemodders.github.io/REDnode/overlay-apps.html
- `ui.slider(label, onChange, { live: true })` in the UI builder: `onChange` also gets the value while the player drags, about 20 times a second, not only when they let go. For a slider that drives something the player watches move.
- `ink.read(from, { props: true })` gives each widget's layout and look as well (anchor, margins, size, tint, opacity, a text's font size, weight, case and alignment, an image's atlas and part), with texts whole: what ink markup needs to copy a piece of the game's UI.
- `ink.try(id, prop, value)` changes one property of one of the game's own widgets, live (`visible`, `opacity`, `tint`, `size`, `margin`, `padding`, `translation`, a text's `text` and `fontSize`), and keeps the value it had; `ink.reset()` puts it back, and REDnode puts everything back when the package stops. For packages the player allowed `admin`, such as the UI Workbench.
- The UI kit's `rn-input` takes `clearable`: a ✕ inside the field while it holds text empties it, sending `input` and `change` as typing it away would.

**Changed**

- Keys knows **Tripo** (`tripo`, the 3D service EDGEmat's Wardrobe Designer uses), so a player can set its key before any tool asks for it (https://github.com/Edgemodders/REDnode/issues/23).
- The **Mod Manager**'s details are 300 wide (were 262), and the edge between them and the table drags to make them wider or narrower; the width is kept, and a double-click puts back 300.
- The **Mod Manager**'s search puts the strongest matches first: names that start with what you typed, then names with a word that starts with it, then names that hold it, then matches by id, author or description. The column's sort orders each group. Its search box has a ✕ that clears it.
- Ctrl+Z, Ctrl+Y, Ctrl+A, Ctrl+C, Ctrl+V and Ctrl+X reach the page as keys (https://github.com/Edgemodders/REDnode/issues/33): a text field edits as before, and a page with its own undo or copy hears them and takes them with `preventDefault()`. Before, the overlay ran the editing command itself and the page never heard the key.

**Fixed**

- The **Mod Manager**'s details cut 26 pixels off on the right: their padding and border were added to a width the drawer around them did not have.
- A double-click reaches pages in the game: every press went to the page as a single click, so a page never heard `dblclick` (a text field's double-click on a word, a page's own double-click actions). Presses of the same button within 450 ms and 6 px now count up, as the title bar's double-click does.
- A name passed to the game as a CName (through `api`, or the ink driver's own) now reads back as text: it was only hashed, so the game knew it by number alone, and the ink driver's mounts had no readable name.
- A `world.spawn` that times out before the entity is in the world now removes the entity before it throws, so a failed spawn leaves nothing behind. Before, the entity stayed in the game with no id given back, and showed up when V got near (https://github.com/Edgemodders/REDnode/issues/35).
- Clicks, moves and the wheel in overlay windows now carry Ctrl, Shift and Alt (`ctrlKey`, `shiftKey`, `altKey`), read from Windows at each event, so Ctrl+click, Shift+drag and Alt+click work (https://github.com/Edgemodders/REDnode/issues/33).

## 0.50.2 (2026-11-01)

**New**

- A page that covers the whole game view at any aspect ratio (https://github.com/Edgemodders/REDnode/issues/32): `"fill": "screen"` in `rednode-app.json` makes the page 1080 high and as wide as the view (1920 at 16:9, 2580 at 21:9, 3840 at 32:9), at the top-left, and resizes it when the game's resolution changes. For an editor's see-through canvas over the world, such as EDGEbuilder's. See https://edgemodders.github.io/REDnode/overlay-apps.html#a-page-that-covers-the-whole-game-view
- Frames from another address get the mouse and keys (https://github.com/Edgemodders/REDnode/issues/31): a page that shows a page from `http://127.0.0.1:<port>`, another site or a sandboxed frame in an `<iframe>` can now be used in the game. Clicks, the wheel, hover, drags and typing reach the frame, through CSS transforms and frames inside frames, as real input. See https://edgemodders.github.io/REDnode/overlay-apps.html#frames-from-another-address
- Two test samples: **Fill test** and **Frame test**.
- On a page that covers the game view, a draggable window (`<rn-window draggable>`) moves inside the page, its place kept across starts, with **Reset position** in its title bar. The page and whatever else it draws stay put.

**Fixed**

- Dragging the **Layers test**'s window moved its full-screen tint with it. It now covers the game view with `"fill": "screen"`, so the tint stays and only the window moves.

## 0.49.5 (2026-10-31)

**New**

- The **Console**, built into REDnode: a command line for the game, like a browser's developer console, opened from the launcher. Type JavaScript with the whole `rednode` package ready (`game`, `api`, `tweakdb`, `world` and the rest, no imports), and Enter runs it: top-level `await`, variables kept between entries, results you can fold open, game objects you can call from the next entry (`$1`, `$_`), errors in red, history with Up and Down, Tab completion. Shortcuts for routine jobs: `addItem("Items.Pants_01_basic_01")`, `removeItem`, `pos()`, `tp(x, y, z)`; `help()` lists them. The code runs in the Console's own Node mod, so an endless loop stops only the Console: **Stop** starts it again. No Cyber Engine Tweaks needed.
- The editor channel (https://github.com/Edgemodders/REDnode/issues/17): tools on the player's PC, such as EDGEwave in VS Code, can play a game sound event in the running game, and stop it, with the game's own mix. While REDnode runs it writes `%LOCALAPPDATA%\REDnode\editor.json` with a local port and a token made new each run; the calls are `POST /editor/sound.play`, `/editor/sound.stop` and `GET /editor/info`. Local only, refused to web pages; `"editorChannel": "off"` in REDnode's settings turns it off. See the Overlay apps guide, "Editor tools".
- `game.player.addItem(id, count?)` and `game.player.removeItem(id, count?)` put items in V's inventory, or take them out, by their TweakDB id, as Cyber Engine Tweaks' `Game.AddToInventory` does. `addItem` refuses an id with no record, so a typo is not given as an empty item.
- `api.$null` passes no object on purpose, for an object parameter the game does not mark optional (MCP: `{"$null": true}`).
- Roles (https://github.com/Edgemodders/REDnode/issues/20): a package can provide a role, such as `"provides": ["voice"]`, answered by its service file, and any mod reaches it with `use("voice")` without knowing which package that is. When two installed packages provide a role, the player picks the one that answers in the Mod Manager's new **Provides** section.
- `audio.play` plays a file from the package's data folder (`pkg.dataDir`) by its full path, for sounds a package makes while it runs, such as spoken lines.
- `ui.input({ password: true })`: a text field that shows dots, for a key or a password.
- The **Roles test** sample checks all three.
- **Keys** in the launcher's Settings, a panel that slides out beside them (https://github.com/Edgemodders/REDnode/issues/23): the player's AI service keys (Anthropic, Google Gemini, OpenAI, ElevenLabs, or any other by its id), set once in the game and read by every EDGE tool on the PC. Each line shows only the key's last 4 characters and which tools have used it, with **Set**, **Replace** and **Remove**; an Anthropic or OpenAI key that does not start the right way is refused. Keys are kept encrypted for the Windows user in `%APPDATA%\Edgemodders\keys`. See https://edgemodders.github.io/REDnode/keys.html
- EDGEmat's material tools for in-game assistants: REDnode now ships EDGEmat's MCP server (`@edgemodders/edgemat-mcp` 0.3.1) and runs it when an in-game assistant such as REDagent first needs it, with REDnode's own Node, the game folder and REDbridge. Its tools are listed as `edgemat__mat_*`: searches and descriptions run without asking, edits and new materials ask the player first, and the Tools Manager switches them. Desktop assistants such as Claude Code get EDGEmat through EDGEchat instead (`"edgematTools": "all"` in REDnode's settings lists them there too). See https://edgemodders.github.io/REDnode/mcp.html#edgemats-tools-e1
- `game.state().world` (https://github.com/Edgemodders/REDnode/issues/25): true only while V is in the world, false while the game starts, at the main menu and from the start of every load, the pause menu's too, sent through `game.onState` as it changes. Mods read the world's systems (time, weather, districts) only while it is true.
- `loc.text(key)` (https://github.com/Edgemodders/REDnode/issues/26): the game's own text for a LocKey, such as a district's or an item's name, in the player's language: `await loc.text("LocKey#10963")` gives "Little China" in English. An array of keys is read in one round trip, and an unknown key gives `null`. `loc.language()` gives the language.
- Packages can use the player's shared keys (https://github.com/Edgemodders/REDnode/issues/23): list `"keys:anthropic"` (or any other service) in `permissions`, read it with `secrets.shared("anthropic")`, and ask for it with `secrets.askShared("anthropic", { reason, offer })`, which opens REDnode's own **Key request** window: the player allows the package and, when no key is saved, pastes one, or moves the key the package kept itself. The package never sees the window's box, and never writes the store. The Mod Manager shows and withdraws the permission. See https://edgemodders.github.io/REDnode/keys.html
- The **Keys test** sample checks shared keys with a made-up service.
- `api` calls take `script_ref` parameters: pass the value itself, as in `api.GetLocalizedText("LocKey#10947")`.
- Resizable windows: `"resizable": true` in a package's `rednode-app.json` (with `minWidth` and `minHeight`) gives its `rn-window` a grip in the bottom-right corner. REDnode keeps the size with the window's position, and **Reset position and size** in the title bar goes back to the manifest's. See https://edgemodders.github.io/REDnode/overlay-apps.html#resizable-windows
- The Mod Manager is resizable, its table shows as many rows a page as fit, and its columns are resized by dragging the edges in the header. The details beside the table slide shut to the right, and open again, with the tab between them. Column widths and the shut details are kept for the next visit.
- The Mod log has a close button.

**Changed**

- An archive swap with the inventory open refreshes the inventory's preview of V on its own (https://github.com/Edgemodders/REDnode/issues/28). With V's clothes in the base slots, the game hides V's own items while the inventory shows, so the preview was skipped and kept the old look until the item was taken off and put on again.
- `world.move` keeps the new place of the package's own spawns, and a respawn after an archive swap reads where the entity is now, so an entity moved since its spawn (by `world.move`, physics or a script) comes back there, not where it was first spawned (https://github.com/Edgemodders/REDnode/issues/27). Assistants' spawns through MCP do the same.

- The launcher's window is wider (1040 pixels, was 690) to make room for Keys beside Settings; its empty parts stay see-through and click through to the game. A launcher you moved goes back to its corner once.
- While V is not in the world, `api` refuses the game's global and static functions that take a `GameInstance` (the gates to the world's systems, such as `GameInstance.GetWeatherSystem`) with "V is not in the world yet", where some crashed the game (https://github.com/Edgemodders/REDnode/issues/25). `GetPlayer` and `GetSettingsSystem` stay allowed: they answer safely without a world.
- Until the game first says what it shows, `game.state()` reports the main menu, so a mod linked while the game starts never takes it for a loaded save.
- Keys: while a key is encrypted and saved (about a second), its line says "Encrypting the key…" in place of the box, and "Removing the key…" while one is removed.
- Keys: **Other service id** refuses what looks like a key (long, a key's prefix such as `sk-` or `AIza`, a long run of digits) and clears the box, so a key pasted there by mistake never becomes a file name or a log line. Service ids are now 1 to 24 characters.
- Counter service 0.3.0 provides the `counter` role.
- A plain `null` for an object parameter the game does not mark optional is refused with an error naming the parameter, instead of being passed as an empty object: many game functions use such a parameter without checking it, and `GetItemName` with a null item data crashed the game (https://github.com/Edgemodders/REDnode/issues/18). The game API's types no longer allow `null` there.

**Fixed**

- An archive swap through REDswap that replaces an archive with one holding fewer files now lets the files it left out load from the game, or another mod, again (https://github.com/Edgemodders/REDnode/issues/29). Before, they kept the old archive's version until the game restarted, so a mod could not restore the game's own look by swapping its file out. Comes with REDswap 1.0.3.
- A drag inside an overlay page now holds on when the cursor leaves the element it started on: mouse moves tell the page which button is held (`buttons` is 1 while the left button is down), so `setPointerCapture` works. Before, a page's own drags, such as a resize grip, stopped after a few pixels.
- The Console showed only `Uncaught:` for an error whose first line is longer than 80 characters, such as "V is not in the world yet: ...": the whole message shows now.
- A static function's full name now works with `class` (`api.$static("UIItemsHelper", "GetItemName;TweakDBIDgameItemData", ...)`, or the MCP tools' `class` and `fn`), with or without the class in front.
- The MCP tool `api_read` accepts a full name that starts with its class, such as `gameUIItemsHelper::GetItemName;TweakDBIDgameItemData`.

**Other**

- The Nexus release tool (`tools/nexus/nexus.mjs`) takes an optional `"tag"` in `nexus.json`, the prefix of a page's own release tags, such as `"wardrobe-designer-v"`, for a page released apart from its repo's `v<version>` tags (https://github.com/Edgemodders/REDnode/issues/30).
- Shared keys, first part (https://github.com/Edgemodders/REDnode/issues/23): one store for the player's AI service keys that every EDGE tool on the PC can read, `%APPDATA%\Edgemodders\keys\<service>.txt` encrypted for the Windows user, and a small MIT library for tools to copy, `tools/keys/keys.mjs`. Packages reach it with `secrets.shared` and `secrets.askShared` (above). See https://edgemodders.github.io/REDnode/keys.html

## 0.41.0 (2026-10-27)

**New**

- REDswap, a plugin installed with REDnode (`red4ext/plugins/REDswap`), swaps archives into the running game on game 2.5, so `archives.reload` and the MCP tool `archives_reload` no longer need RED Hot Tools, which has no 2.5 build. Its swap is ported from RED Hot Tools (MIT, by psiberx). The answer says `via: "redswap"`. RED Hot Tools is still used when REDswap is not loaded. REDswap has its own version (1.0.0), changelog, docs page (https://edgemodders.github.io/REDnode/redswap.html) and Nexus page (https://www.nexusmods.com/cyberpunk2077/mods/36172), and its own zip beside REDnode's in each release.

**Fixed**

- A game function with overloads of the same name can be called by the plain name when that is one overload's full name (such as `DelaySystem.DelayEventNextFrame`); it was refused as ambiguous, though the error said to use the full name.
- After an archive swap, the inventory's preview of V now shows the new version of what V wears too, with the inventory open or closed (it kept the old look until the item was put on again). The answer of `archives.reload` lists it in `preview`. Needs Codeware.

## 0.40.1 (2026-10-26)

**New**

- `world.spawn({ mesh })` spawns a prop from a mesh alone, and a `Character.*` record now stands where it was placed and stays friendly to V. `keep: true` keeps a spawn in the save.
- `world.load()` and `world.unload()` load an [EDGEbuilder scene file](https://edgemodders.github.io/EDGEbuilder/scene.html) into the running game: its meshes, entities and NPCs (lights not yet).
- `world.near()` lists the entities near V with the files each one uses, read in the game in one call; `world.files()` reads one entity's files; `world.spawned()` lists your package's spawns.
- What a package spawns is removed when the package stops.
- After an archive swap (`archives.reload`), your spawns that use a swapped file are spawned again (`world.onRespawn` tells you their new ID), and the game's entities within 30 m of V that use one switch appearance and back, so they show the new version. The answer lists them in `world`. Untested in game until RED Hot Tools supports game 2.5.
- MCP tools `world_near` and `world_spawned` (read), and `world_spawn`, `world_remove` and `world_load` (ask first).
- Connect Claude Code (or another MCP client) without copying a token: it asks to connect, your browser shows a code, and REDnode shows the same code in the game with **Allow** and **Deny**. The connection stays across restarts; the launcher lists connected assistants with **Revoke** ([#19](https://github.com/Edgemodders/REDnode/issues/19)). **Copy setup** still works for clients without sign-in.

**Fixed**

- A Node mod's window with a `ui.list()` log and more controls than fit no longer squeezes the log to nothing: the log keeps at least 160 px and the window scrolls to reach it.

## 0.38.1 (2026-10-25)

**The first release for game version 2.5.** It needs RED4ext 1.31 or later. For game 2.31, use REDnode 0.37.0.

**Changed**

- REDnode moves to game version 2.5: it needs RED4ext 1.31 or later and no longer loads on 2.31 (REDnode 0.37.0 is the last for 2.31).
- On 2.5, sound archive swaps and the Sound Tracer find the game's audio code again (the Tracer's hook on Wwise's PostEvent needed a new pattern).
- The `api` types and the [game API reference](https://edgemodders.github.io/REDnode/game/) now come from game 2.5. 2.5 adds optional parameters to some functions (such as `EquipmentSystem.GetActiveItem`, for dual wielding) and renumbers some enums, which `api` passes by name, so calls written for 2.31 keep working.
- Hot swaps of archives (`archives.reload`, the MCP tool `archives_reload`, the Hot swap app) wait for a RED Hot Tools release for 2.5.

**Fixed**

- UI kit: typing in an `rn-input` or moving an `rn-slider` sent a page two `input` events, one of them the browser's own with no `detail`, so handlers reading `e.detail.value` threw (seen in Sound Tracer and Sound Search).

## 0.37.0 (2026-10-24)

**The last release for game version 2.31.** Game version 2.5 is not supported yet: RED4ext will not load this REDnode on 2.5. The next release moves REDnode to 2.5, as soon as RED4ext, redscript and Codeware support it.

**New**

- **Development folders**: in the launcher's Settings drawer, with Developer mode on, add folders from your own projects. Their packages run from there, with hot reload, instead of their installed copies, so a mod can be developed outside the game folder. The Mod Manager marks such a package **DEV** and names the copy it hides. A folder can be one package or hold several. See [Development folders](https://edgemodders.github.io/REDnode/overlay-apps.html#development-folders).
- **Mod services**: a package names a service file in its manifest (`"service": "service.mjs"`), and every function it exports can be called by other packages through REDnode with `service.connect("<package id>")`, with timeouts, Stop, the caller's name and events (`service.emit`, `$on`). Overlay pages can call too. `requires` takes other REDnode packages by id. Samples: **Counter service** and **Counter panel**. See [Calling other packages](https://edgemodders.github.io/REDnode/overlay-apps.html#calling-other-packages).
- **Service descriptions**: the JSDoc above a service's functions describes them. REDnode checks each call's arguments against it before the function runs, the Mod Manager lists a package's functions, `service.describe(id)` answers it, and `@tool`, `@readonly`, `@timeout` and `@event` mark what an assistant may call, what only reads, a longer timeout and the events. `rednode describe` writes `service.json` from the source for bundled and TypeScript packages. See [Describing a service](https://edgemodders.github.io/REDnode/overlay-apps.html#describing-a-service).
- **Mods' tools for AI assistants**: each service function marked `@tool` is offered to every assistant on REDnode's MCP server (Claude Code, REDagent) as `<package>__<function>`, with the author's description; `@readonly` ones run without asking, the rest ask the player first. `mod_services`, `mod_read` and `mod_call` reach tools of mods started later. See [Mods' tools and the Tools Manager](https://edgemodders.github.io/REDnode/mcp.html#mods-tools-and-the-tools-manager).
- **Tools Manager**, in the new optional **REDnode Admin Tools** pack (its own zip): every tool an assistant can see through REDnode, REDnode's own and each mod's, with what it does and whether it asks first; switch any tool or mod off for every assistant (kept across starts), or start new mods' tools off; see which assistants connected and their recent calls.
- **Task Manager**, in the Admin Tools pack too: every running package with its CPU, memory, its thread's load and heap, game calls and service calls; **End task** stops one, even one stuck in an endless loop, and **Restart** starts it again.
- The **admin** permission: a package that asks for it, once the player allows it in the Mod Manager (with a warning), may see what every package costs, end or restart any package, and switch AI assistants' tools on and off, through `admin` in the `rednode` package. The Admin Tools pack's apps use it. See [Admin Tools](https://edgemodders.github.io/REDnode/admin-tools.html).
- The UI kit's `rn-window` takes `drawer`: a panel that belongs to the page's main window, such as a settings drawer beside it. It has no title-bar actions but close, which only hides it, and the main window keeps its space, pin and reset actions.

**Changed**

- A package can be a Node mod with only a service file and no `main`.
- The launcher's settings (GPU sharing, Hot reload, MCP server, Developer mode, Open at start, Tooltips) moved to a **Settings** drawer beside it, opened with the gear at the right of the Theme row, one setting a row with a line on what it does. The launcher's title is now just **REDNODE**, so it no longer gets cut off. Its version line reads "Version 0.32.3" rather than repeating the name.

**Fixed**

- The docs site's example previews load again: since 0.32.0 every preview stopped at a script error.

**Other**

- The player zip's README says to switch the samples on in the Mod Manager. The docs correct several out-of-date pages: sound archives do swap (since 0.26.8), TweakDB writes exist, the manifest table lists every permission and field, and permissions are allowed in the Mod Manager.

## 0.32.1 (2026-10-23)

**For game version 2.31 only.** Game version 2.5 is not supported yet: RED4ext will not load this REDnode on 2.5. REDnode moves to 2.5 as soon as RED4ext, redscript and Codeware support it.

**New**

- The `ink` API (experimental, needs Codeware): Node mods build trees of the game's own UI widgets on the HUD (`ink.mount`, `ink.column`, `ink.text` and the rest), drawn by the game rather than the overlay. REDnode builds them again after a save load and removes them when the mod stops. The game look comes from the game's own style sheet: a text `style` (`title`, `label`, `value` and the rest) or a `tone` (`normal`, `accent`, `danger` and the rest) gives the game's exact sizes and colors with no styling by hand. Layout with `gap`, `pad`, `align` and `grow`; the game's icons by TweakDB record. Game values bound to texts and bars (`bind: "player.health"`, `ink.bar`), read by the plugin every frame with no update code in the mod; lists from data (`ink.list`, `mount.update`) that send only what changed. See [Native game UI](https://edgemodders.github.io/REDnode/ink.html). Text in the player's language: an ink text set to `"LocKey#…"` shows the game's own translation, and `t()` takes a package's own text from `locales/<language>.json`, with parameters, plurals and V's gender, and follows a language change. `game.language()` and the `language` event give the game's language. Samples: **Ink Coords**, **Ink vitals**, **Ink styles**, **Ink list** and **Ink language**.
- Swapping an archive now shows the new version on the clothing V wears at once, without taking it off: `archives.reload` applies the worn items' appearance again after the swap, in the base game's slots and Equipment-EX's (with Equipment-EX in use only its slots, so items it hides stay hidden). `{ refresh: false }` skips it; the answer's `refreshed` lists what was refreshed. The MCP tool `archives_reload` takes `refresh` too.
- A package's `requires` can name `rednode` with a version, for app packs that need a REDnode new enough. The overlay host answers with its own version.
- Each release on GitHub also carries the app packs' zips, such as REDnode Sound Tools, each as its own file.
- The MCP tool `api_read` reads from the game without asking: it runs functions named like reads (`Get`, `Is`, `Has`, `Can`, `Find`) and a TweakDB record's methods, and refuses the rest. See [the MCP server](https://edgemodders.github.io/REDnode/mcp.html).
- The Quest API, for testing a quest in the running game: `quests.fact`, `quests.facts` and `quests.setFact` read and set the game's quest facts, `quests.watch` hears each change of named facts as the game makes it (with no polling, kept across save loads), `journal.entry`, `journal.setState`, `journal.track` and `journal.tracked` read and change journal entries, and `game.player.teleport` moves V to a position or a world node. MCP tools for assistants: `game_facts` and `game_journal` read without asking; `game_facts_set`, `game_journal_set` and `game_teleport` ask first. See [Quest API](https://edgemodders.github.io/REDnode/quests.html). Sample: **Quest test**.
- New samples in the download, off until you switch them on: **Ink Coords** and **Ink vitals** (the game's own UI, need Codeware) and **Quest test**.
- The **Test timer** is now a sample in the download, off until you switch it on: a stopwatch whose **Mark** writes the step and the time to the Mod log and `red4ext/logs/rednode-mods.log`, to match log lines to what you did while testing a mod.

**Changed**

- Claude Code now asks you before every call of the MCP tools `api_call` and `archives_reload`, in every permission mode, auto mode included. Reads go through the new `api_read`, which never asks.

**Fixed**

- The MCP tool `api_read` no longer refuses reads whose names hold a word like `Equip`, `Start` or `Open` as a noun, such as `GetItemInEquipSlot` or `IsQuickHackPanelOpen`, which then went through `api_call` and asked you first. It refuses only reads that also change something, such as `GetOrCreate…`.
- Sending many game calls at once (more than 256 in one frame) no longer leaves the extra ones unanswered until they time out after 5 seconds: the plugin runs 256 a frame and carries the rest to the next frames, and refuses past 4096 waiting with a message.
- The game no longer crashes when quitting after a Node mod held objects made by another plugin, such as Codeware's: REDnode lets go of every object it holds when the game stops, while the other plugins are still loaded.
- `api.$new` with properties on a class written in redscript no longer breaks the object it makes (and crashes the game at its next use): script fields are now set where the game keeps them, as `$get` and `$set` already did.
- `archives.reload` and the MCP tool `archives_reload` refuse, with a message, a swap that the official RED Hot Tools would get wrong and end the game with: replacing an archive in a mod folder with both upper- and lowercase names. The [Edgemodders build of RED Hot Tools](https://github.com/CyberbuildsAI/cp2077-red-hot-tools/releases) fixes it, and with it REDnode swaps as before.

**Other**

- REDnode's own native calls into the game remember the functions they find, so reading game values every frame costs less.
- REDnode's scripts keep the root widgets of a few HUD and menu screens (`REDnodeInk.reds`), the first part of the coming ink API for the game's own UI. Nothing changes on screen.
- During an archive swap, `red4ext/logs/rednode-faults.log` now also names whatever ends the game (TerminateProcess, ExitProcess or a fail-fast), with its status, its stack and the game engine's last error message, for crashes that leave no crash report.

## 0.26.15 (2026-10-20)

Folds in 0.26.2, which was not released on its own.

**New**

- Swapping sound into the running game: `archives.reload` and the MCP tool `archives_reload` now swap archives that change the game's sound paks (`.opuspak`, `.opusinfo`, such as EDGEwave's sound overrides). The swap runs with the game paused and its audio held, then REDnode loads the game's sound index again, so the new sounds play without a restart. A sound that played just before the swap may keep its old version until the game loads it again (for a weapon, equip it again). The answer's `sound` field says how it went.
- `ui.list()` in the UI builder: a list of lines that scrolls on its own, for a log or a live feed in a Node mod's window. It keeps its newest lines, follows the newest one unless the player scrolls up, and fills the window's free height, so the window itself never scrolls. See the new **Live log mod** sample.
- `ui.copy(text)` in the `rednode` package puts text on the Windows clipboard, from a Node mod or an overlay app.
- Experimental, for the coming REDnode Sound Tools: `audio.trace(onTrace)` lists the events the game posts to its audio engine, named where REDnode knows the name, and the sounds it loads, as they happen; every one is also written to `red4ext/logs/rednode-sound-trace.log`.
- Experimental: `audio.playGame(id)` plays one of the game's own recordings by its sound id through REDnode's engine; `audio.playGame({ event })` plays an event's recordings in turn, heard wherever the sound is in the game; `audio.eventSounds(event)` lists them.
- Experimental: `audio.searchSounds(query)` searches the game's sound events by words of their name or tags, by event id, or by sound id (the events that play it).
- Experimental: `audio.event(name)` posts a game sound event through the game, on V so positional sounds are heard (`{ on: "none" }` for none), and returns `stop()`. When a package stops, REDnode stops the events it posted.

**Fixed**

- The overlay's arrow could vanish in the game after a save loaded on some NVIDIA setups, while the windows still showed. It is now drawn from a texture, the same way as the windows.

**Changed**

- The Welcome window warns that F9, right beside F10, is the game's Quick Load.

**Other**

- The plugin watches for faults, and breakpoints (a failed assert in the game), around each archive swap and writes what it finds to `red4ext/logs/rednode-faults.log`, for bug reports.
- The host log of the last game session is kept as `red4ext/logs/rednode-overlay.prev.log`, so a crash's log survives the next start.
- `archives.soundState()` in the `rednode` package reads the game's sound pak index, the paks it has open and the sounds it holds loaded, without changing them (a sound's fields are `offset`, `headerSize`, `length` and `decodedBytes`): an experimental diagnostic. See [swapping archives](https://edgemodders.github.io/REDnode/overlay-apps.html#swapping-archives-in-the-running-game).

## 0.26.1 (2026-10-19)

**New**

- Hot-loading archives: `archives.reload()` in the `rednode` package swaps `.archive`, `.xl` and `.yaml` files into the running game through [RED Hot Tools](https://github.com/psiberx/cp2077-red-hot-tools), with checks and a queue around it. A package needs the new `archives` permission, which the player allows in the launcher. Also the MCP tool `archives_reload`. See [hot-loading archives](https://edgemodders.github.io/REDnode/world.html).
- A Welcome window at the first start that teaches F10. It shows once.

**Fixed**

- An archive path pasted from Windows' **Copy as path**, with its double quotes, is accepted.

**Other**

- The plugin log reports the overlay's cursor every 5 seconds in interactive mode, for bug reports. If the overlay's arrow blinks with DLSS on, update the GPU driver: an older NVIDIA driver caused it on one laptop.

## 0.25.0 (2026-10-17)

**New**

- **Get REDbridge** in the Mod Manager fetches REDbridge and .NET 10 for the current user, so players no longer need VS Code for packages that read the game's archives. A manifest can list `"redbridge"` in `requires`.
- A **Tooltips** switch in the launcher.

**Changed**

- REDnode finds REDbridge in EDGEdeck's storage (`edgemodders.edgedeck`), no longer REDdeck's.

**Fixed**

- Tooltips show in overlay windows: inside the UI kit's controls and on the title-bar icons.
- HUD widgets no longer show on the loading screen at boot.

## 0.24.3 (2026-10-16)

**Fixed**

- REDnode finds REDbridge under REDcode's store id since REDcode 0.8.2, `edgemodders.redcode-cyberpunk`.

## 0.24.2 (2026-10-16)

The first release. The RED4ext plugin, the HTML overlay host and six samples (Hello mod, Ask mod, UI kit, Vitals, Coords, Perf).

- HTML overlay windows, apps with manifests, HUD widgets, a launcher, a Mod Manager and spaces (named sets of windows), drawn into the game. F10 cycles passive, interactive and hidden.
- Node mods: each package runs in its own process with the `rednode` package, a `ui` builder and hot reload.
- The game API: call game functions and read properties, with generated types; the World API to build objects; TweakDB reads and writes (through TweakXL); REDnode's own sound engine; pointer lock.
- An MCP server so Claude Code can see and drive the overlay and the game.
