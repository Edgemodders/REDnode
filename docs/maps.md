# Maps: new 3D city maps

Status: **research, 2026-11-27; nothing built in REDnode. Spike MP1 (a Hong Kong test archive) built on 2026-11-28; it passed in game the same day (Hong Kong's meshes show on the game's map). MP5 (Hong Kong on a screen of its own, opened from the hub's HONG KONG button) passed in game the same day, all 8 steps. MD1 (five districts, borrowed from Night City's for the engine's hover and outline) passed in game the same day. MD2 (irregular district shapes, editable in the Blender scene) looked good in game. MD3 (district icons) passed with the drawn badges (2026-11-29, called passed by the owner on 2026-12-06); gangs per district wait for the owner's names. MN1 (three pins of Hong Kong's own, by script) is built and awaits its test. Then the `maps` API.** The owner wants new cities to have a map like Night City's: a 3D model of the city in the red HUD look, with the same menus, buttons, tooltips and quest tracker. The first case is a fictional Hong Kong. This page records how the game's own map works, what a second map can reuse, what a modder would supply, and the spikes that decide the build.

Sources: the game's files read through REDbridge (game 2.5), the 2.5 game API dump (`gameapi/2.5/rtti.json`), TweakDB as the game ships it, and a decompile of the game's scripts from an earlier version (2.5 may differ). Nothing here has been tried in the game: everything is unverified unless it says otherwise.

Where it stands today: the **Maps test** mod (`E:\Modding\Cyberpunk 2077\Projects\MapsTest`, outside this repo, its own in-game test not yet run) turns the hub's MAP cell into MAPS with NIGHT CITY and HONG KONG buttons, and draws Hong Kong as about 800 flat ink shapes projected by its script. That proves the hub entry. It is not the game's map: no meshes, no native camera, pins, tooltips or quest tracker.

## The short answer

**The game's map is an ordinary entity filmed by a camera, shown as a picture in an ink screen.** The city model is one entity file with plain mesh components. A camera component on it renders to a texture, and the map screen shows that texture as an image with the ink widgets (pins, tooltips, filters, quest tracker) laid over it.

| Question | Answer |
|---|---|
| Can a map show my own building meshes? | Yes, by this reading. The Phantom Liberty landmarks (the obelisk, the pyramid, the statue) are ordinary meshes added to the map entity, each with a map material |
| Do I duplicate special game files? | Two kinds of file at most: the map entity (`3dmap_view.ent`) and, for a screen of its own, the map screen's widget file (`world_map.inkwidget`). The materials, the environment, the cursor, the pin widgets and the animations are referenced as they are, never copied |
| Do I need the game's baked district format? | No. Night City's district buildings are baked into data textures read by a special shader. A new map can use plain meshes instead |
| What cannot be reused as it is? | Districts (a fixed list in the engine), the game's pins (they sit at Night City's coordinates) and the one menu entry named `world_map` |

The recommended build has REDnode own the plumbing: a modder gives **mesh files in an archive and one map description** (name, meshes by role, districts as outlines, pins), and REDnode puts them on the game's own map screen. Which route gets there is decided by the spikes below.

## How the game's map works

| Step | What | Where |
|---|---|---|
| 1 | The hub opens the menu named `world_map` | `menu.inkmenu` entry; `MenuScenario_HubMenu` |
| 2 | The screen's root controller starts, stops the game world's time and makes V invulnerable | `gameuiWorldMapMenuGameController` (script name `WorldMapMenuGameController`) in `world_map.inkwidget`, item `Root` |
| 3 | It spawns the item `EntityPreview` from the same file | controller property `entityPreviewLibraryID` |
| 4 | That item's controller spawns the map entity and the cursor entity | `gameuiWorldMapPreviewGameController`: `viewTemplate`, `cursorTemplate`, `viewEnvironmentDefinition` |
| 5 | The entity's camera renders the model to a dynamic texture each frame | `entRenderToTextureCameraComponent` writing `world_map_texture.dtex` |
| 6 | An ink image shows that texture, full screen | image `MapImage`, part `map` of `world_map_atlas.inkatlas` |
| 7 | The controller projects each mappin's world position through the map camera and places its widget | spawn container `Content/SpawnContainer`; pin widgets from `mappins\default_mappin.inkwidget` |
| 8 | The cursor entity moves over the model; the district trigger it is inside is the hovered district | `3dmap_cursor.ent` (a trigger activator), the entity's trigger areas |

The model is at world scale: one unit is one metre, and a pin at a place in Night City lands on the same place of the model. The map entity lives in a render layer of its own (`WorldMap`), so nothing of the real world shows in the picture.

### Files

| File | What it is | A new map |
|---|---|---|
| `base\gameplay\gui\fullscreen\world_map\world_map.inkwidget` | The screen: 12 library items (`Root`, `EntityPreview`, `Tooltip`, `PoliceTooltip`, `DistrictOutline`, `GangListItem`, `FiltersListItem`, input hints and debug outlines) | Reuse, or copy and change two fields (route B) |
| `base\entities\cameras\3dmap\3dmap_view.ent` | The map entity: 96 parts (table below) | The file to copy and empty, or to add to at run time |
| `base\entities\cameras\3dmap\3dmap_cursor.ent` | The cursor: one trigger activator, radius 0.5, height 250 | Reuse |
| `base\weather\24h_basic\3dmap.envparam`, `3dmap.env` | The map's lighting and colour: most of the look | Reuse |
| `base\materials\3d_map_solid.mt` | Flat colour shader: roads, borders, see-through overlays | Reuse through material instances |
| `base\materials\3d_map_terrain.mt`, `3dmap_terrain.mi`, `3dmap_water.mi` | Terrain with contour lines; water is the same with `Brightness` 0.7 | Reuse |
| `base\entities\cameras\3dmap\3dmap_mesh_static.mi` | Landmark material: `metal_base_proxy.mt`, pink base colour and emissive | Reuse for buildings |
| `base\materials\3d_map_cubes.mt` | District buildings shader (reads a data texture) | Not needed |
| `base\materials\3d_map_metro.mt` | Metro lines | Reuse if the city has lines |
| `base\gameplay\gui\fullscreen\world_map\world_map_texture.dtex` | The render target: 1280 x 720, scaled to the viewport | Reuse |
| `world_map_animations.inkanim`, `world_map_style.inkstyle`, `mappins\*.inkwidget`, `floorplan.inkwidget` | Animations, colours, pin widgets | Reuse |
| `base\gameplay\gui\fullscreen\world_map\world_map_entity.ent` | An older preview entity (a particle mesh and a box); the screen does not name it | Ignore |

### The map entity, part by part

`3dmap_view.ent` has one game object (`gameuiWorldMapGameObject`) and 95 components:

| Parts | Count | What they do |
|---|---|---|
| `virtual_camera_comp` | 1 | The render-to-texture camera: layer `WorldMap`, environment `3dmap.envparam`, far plane 30,000, quality `PreviewLow`, bound to `target_point` |
| `target_point` | 1 | What the camera looks at; the native controller moves it to pan |
| District buildings (`city_center_data`, `watson_data`, ...) | 8 | One per district, all the same small mesh (`3dmap_triangle_soup.mesh`, 256 vertices) drawn 2,000 or 2,100 times, each with its own appearance |
| `3dmap_roads`, `3dmap_roads_borders`, `3dmap_metro` and their `_seethrough` twins | 6 | Plain meshes with `3d_map_solid.mt`. The see-through twins draw the same mesh again, additive and on top, so roads show faintly through buildings |
| `terrain_mesh`, `water_mesh`, `3dmap_cliffs` | 3 | Plain meshes: terrain 16 km square (about 250,000 vertices in 5 chunks), water one flat sheet |
| Landmarks (`obelisk`, `statue_splash_a`, `monument_ave_pyramid`, the ferris wheel, the North Oak sign, ...) | 8 | Ordinary game meshes with an appearance that uses the map material. **This is the pattern a new city's buildings follow** |
| `coll_roads`, `coll_buildings`, `coll_buildings2`, `coll_buildings3` | 4 | Physics meshes (preset `Interaction Object`): what the cursor and the pins rest on, so they sit on rooftops (their exact use is unverified) |
| District trigger areas (`watson_trigger`, `kabuki_trigger`, ...) | 38 | An outline of up to 50 points and a height each, one per district and subdistrict, with backups |
| Transforms | 22 | Parents that place the triggers |
| `highlightEffects` | 1 | Effects that set a material parameter on one district's buildings for 0.25 s: the glow of the hovered district |
| `EnvProbe6824`, `mappin_geo`, a hidden box | 3 | A global light probe, the 3D pin bulb, a workaround |

The game object carries the list that ties it together: `districts`, 26 pairs of a district (`Watson`) and a trigger component's name (`watson_trigger`).

### District buildings: baked, and not needed

Each district's material (`3d_map_cubes.mt`) names two textures: `WorldPosTex`, such as `base\fx\textures\3dmap\static\westbrook_data.xbm`, and `BaseColor`, such as `c_westbrook_m.xbm` (512 x 512, greyscale). The data texture is 591 x 197, 16 bits a channel, uncompressed: three 197 x 197 blocks side by side, with `PointCloudTextureHeight` 197, and `TransMin`, `TransMax` and `CubeSize` to turn its values back into metres. The shader moves the small mesh's vertices to places read from that texture, so each district is a cloud of boxes drawn in one go, with an edge glow (`EdgeColor`, `EdgeThickness`) and a dissolve near the camera and at the map's edge. What each block holds (likely place, turn and size) is unverified.

It is a way to draw about 30,000 boxes cheaply. A new city with a few hundred to a few thousand buildings does not need it: merge the buildings into a few meshes and use a map material. The same shader also accepts ordinary static meshes (`MVF_MeshStatic` with `Is3DMap`), which may give plain meshes the same edge glow: spike MP1 tries it.

### The look

| Part of the look | Comes from |
|---|---|
| Dark red and pink city, cyan roads | Material colours: buildings base `(242, 145, 156)` with emissive, roads `(28, 179, 191)`, terrain `(86, 108, 136)` with lighter lines |
| Glowing edges on buildings | `3d_map_cubes.mt` |
| Haze, contrast, colour grade | The environment `3dmap.envparam` on the camera |
| Roads seen through buildings | The additive, on-top twins of the road meshes |
| Dark corners and top band | Ink: image `vignette`, rectangle `upperBg` |
| Buildings fading at the map's edge | `MapEdgeDissolveRadiusStart` 4,500 and band 1,500 in the cubes shader; `DarkEdgeWidth` 4,500 on the terrain |

### The screen's widgets

All of these are in `world_map.inkwidget`, item `Root`, wired to the controller by name:

| On screen | Widget | Fed by |
|---|---|---|
| The 3D map | `Content/EntityPreviewContainer` | The preview item's image |
| Pins | `Content/SpawnContainer` | The mappin system, natively |
| GPS lines | `GPSPathContainer` (quest, player-tracked, Delamain) | Natively |
| District outlines and icons | `DistrictsContainer`, `SubDistrictsContainer`, item `DistrictOutline` | Natively, from the trigger outlines |
| Time, district name and icon, gangs | `LocationAndGangsBar` | Script: `OnUpdateHoveredDistricts`, `ShowGangsInfo` |
| Quick filter with arrows and four dots | `filterSelector` | Script and TweakDB `WorldMap.WorldMapQuickFiltersList` |
| Custom filter list | `Filters`, item `FiltersListItem` | Script and `WorldMap.WorldMapCustomFiltersList` |
| Quest tracker (quest, objective, Open Journal) | `QuestContainer` | Script: `UpdateTrackedQuest`, the journal |
| Pin tooltip, police tooltip | `TooltipContainer` | Script: `worldMapTooltips` |
| Fast travel and Delamain banners | `FastTravelInstructions`, `DelamainTaxiInstructions` | Script |
| Button hints | `InputHintsContainer` | Script: `RefreshInputHints` |
| Loading spinner | `loading_progress` | Script: `WorldMapPreloader` |

Because the script side is plain redscript, every one of these can be wrapped: a text replaced, a list filled differently, a part hidden.

### Camera settings

The controller names one TweakDB record, `settingsRecordID = WorldMap.DefaultSettings`:

| Setting | Value |
|---|---|
| Cursor bounds | X -5,500 to 6,050, Y -7,300 to 5,000 |
| Zoom levels | 6 (`ZoomLevelDistricts` at 11,000 down to `ZoomLevelExtraMappins`), each with a zoom, a rotation, an icon scale and the pin groups it shows |
| Free camera | Zoom 800 to 10,500, default 3,000; field of view 25; pitch -30 to -85 |
| Transitions | Zoom 0.25 s, camera mode 0.35 s |

A new map needs its own bounds and zoom range when its size differs. Records can be made with TweakXL (`tweakdb.clone`); whether the controller reads the record at each open or once is unverified.

## What is hard-wired

| Limit | Why it matters | Way round |
|---|---|---|
| The entity file is named inside the widget file (`viewTemplate`) | A second map cannot be chosen by a call | Fill or swap the entity at run time (route A), or a copy of the widget file (route B) |
| Districts are a fixed list (`gamedataDistrict`) tied to trigger names on the entity | Hong Kong's districts are not in it | REDnode's own hover test against the map description's outlines, writing the name into the game's district label |
| Pins are the game's mappins at Night City's coordinates | They would show over Hong Kong | Hide them by script while another map shows (`UpdateVisibility` is script); show the map's own pins |
| The player marker | V is not in Hong Kong | Hide it, unless the map says where V is |
| One menu entry, `world_map` | A second screen needs a second entry in `menu.inkmenu`, a file only one mod can replace | Route A needs no entry. Route B ships one generic entry for every map |
| Fast travel, Delamain, GPS lines | They act on the real world | Off on other maps to start with |

## Three routes

| | A. Swap the stage | B. A second screen | C. Own screen (as Maps test) |
|---|---|---|---|
| How | Open the game's own `world_map`; while another map is chosen, hide Night City's parts on the map entity and add the map's meshes to it | A copy of `world_map.inkwidget` with its own `viewTemplate` and settings, opened by a new menu entry | A Codeware popup; REDnode spawns its own entity with a render-to-texture camera, moves it, and places pins with its own projection (as world pins do) |
| Game files replaced | None | `menu.inkmenu` (once, by REDnode) | None |
| Files a modder ships | Meshes and a description | Meshes and a description (or an entity file) | Meshes and a description |
| Native zoom, pan, rotate, cursor, controller support | Yes | Yes | Rebuilt by hand |
| Native pins, tooltips, filters, quest tracker | Yes | Yes | Rebuilt by hand |
| Depends on | Reaching the spawned map entity and changing its components while it shows | The same, or a full entity file per map; plus adding a menu entry | A dynamic texture shown by an ink image made in script |
| Risk | Leftovers if the swap is not undone when the screen closes; the baked districts' effects | Conflicts over `menu.inkmenu` | The most work, and it never matches the game exactly |

**Recommended: A, with C's hub entry from the Maps test.** It replaces no game file, reuses every widget, and asks the least of the modder. B is the fallback if the stage cannot be changed cleanly at run time; C if neither can.

## What a modder would supply for Hong Kong

| Part | Format | Notes |
|---|---|---|
| Buildings | `.mesh` files in the mod's archive, merged by area (one mesh per district is a good size) | Modelled in metres, Z up, placed where they stand; a few thousand boxes with simple roofs is the game's own level of detail |
| Roads | One mesh of flat strips | Drawn twice by REDnode: solid, and the faint see-through pass |
| Terrain and water | One mesh each | Water is a flat sheet just under 0 |
| Landmarks | Any game or custom mesh | Given the map material at run time, or an appearance named for it |
| Districts | Outlines as point lists, with a name, an icon and a line of text | In the description, not in a file |
| Pins | Places with a name, an icon and a tooltip | In the description, or added by code |
| The description | A JSON file in the package (`hongkong.map.json`) | Name, size and bounds, start view, which mesh plays which role, colours if not the default |

No shader, environment, widget or entity file is written by the modder. EDGEfab and Blender make the meshes; REDbridge's `project.import` turns them into `.mesh`.

A sketch of the description and the calls (names open):

```js
import { maps } from "rednode";

await maps.define({
  id: "hongkong",
  name: "Hong Kong",
  bounds: { min: [-1500, -1350], max: [1500, 1350] },
  view: { zoom: 2400, yaw: 20 },
  layers: [
    { role: "terrain", mesh: "mod\\hongkong\\map\\terrain.mesh" },
    { role: "water", mesh: "mod\\hongkong\\map\\water.mesh" },
    { role: "roads", mesh: "mod\\hongkong\\map\\roads.mesh" },
    { role: "buildings", mesh: "mod\\hongkong\\map\\kowloon.mesh", district: "mong-kok" },
    { role: "landmark", mesh: "mod\\hongkong\\map\\clock_tower.mesh", position: [310, -120, 0] },
  ],
  districts: [{ id: "mong-kok", name: "Mong Kok", outline: [[-150, -1200], [520, -1200], [520, -820], [-150, -820]] }],
  pins: [{ id: "ferry", name: "Star Ferry", position: [40, -90, 0], icon: "FastTravelVariant" }],
});

await maps.open("hongkong"); // also from the hub's MAPS panel
```

## Spikes

Each is a small test with one question. MP1 needs no code at all.

| Spike | Question | How |
|---|---|---|
| MP1 Look | Does an ordinary mesh show on the game's map in the right look, and which material suits buildings: `3dmap_mesh_static.mi`, `3d_map_solid.mt`, or `3d_map_cubes.mt` on a static mesh? | A test archive that replaces `3dmap_view.ent` with a copy plus three boxes over Night City, one per material. Open the map and look. Removed after |
| MP2 Reach | Can script or the plugin get the spawned map entity while the screen is open, and switch its components off and on? | Find the entity (by class from the plugin, or through the preview controller); toggle `watson_data`; add a mesh component at run time (Codeware's `AddComponent`, or the plugin) |
| MP3 Stage | With Night City's parts off and a test city's meshes on: do pan, zoom and the cursor behave, with new bounds from a cloned settings record? Is everything back at the next open? | The Maps test's data turned into three meshes; a cloned `WorldMap.DefaultSettings` |
| MP4 Pins and districts | Can the game's pins be hidden and the map's own shown through the mappin system at map coordinates? Does a hover test from the cursor's place give districts, and can the district label take the name? | Script wraps of `UpdateVisibility` and `OnUpdateHoveredDistricts`; one registered mappin |
| MP5 Second screen (only if MP2 or MP3 fails) | Does a copy of the widget file with another `viewTemplate` open from a new menu entry? | Route B's files, made with REDbridge |

## MP1: built

Built on 2026-11-28 from the owner's Hong Kong scene (`HONG_KONG_Blender.zip`: a Blender file of real map data, 6.3 km by 6.8 km, 386 mesh objects, 767,283 vertices). The project is `E:\Modding\Cyberpunk 2077\Projects\HongKongMap`, outside this repo; its README lists the files and how to build them again. Awaiting its in-game test.

| Part | How |
|---|---|
| Geometry | Blender 5.3 run headless (`tools/export.py`): the scene's layers joined, cut into submeshes of at most 20,000 triangles, written as GLB. 9 files' worth: terrain, water, roads, paths and four building quarters; 934,000 triangles in all |
| Game meshes | REDbridge's `project.import` over the game's obelisk map mesh as the template. WolvenKit's importer refuses a GLB without tangents and a vertex colour (it answers not ok and writes nothing), so the export adds both and two UV sets |
| Materials | Written into each mesh as local instances of the game's map materials: `3dmap_terrain.mi`, `3dmap_water.mi`, `3d_map_solid.mt` for roads (with the game's see-through twin) and paths. The template's collision body is removed |
| Buildings | Three appearances in each quarter's mesh: `default` (`3dmap_mesh_static.mi`), `solid` (`3d_map_solid.mt`, pink), `cubes` (`3d_map_cubes.mt` with `Is3DMap`). The entity shows `default` on two quarters, `cubes` on the south-east and `solid` on the north-west, to compare them |
| Entity | The game's `3dmap_view.ent` with its 25 visible Night City mesh components hidden by `chunkMask` 0 and nine Hong Kong mesh components added (layer `WorldMap`, no shadows; water lifted 1 m, paths 1.5 m, roads 2 m over the terrain against depth fighting). The camera, the target point, the cursor's collision meshes, the 38 district areas and the 26 district pairs are unchanged, on purpose: the first run changes as little as it can |
| Archive | `HongKongMap.archive`, 9 files, 13.6 MB. It replaces the game's map entity while installed |

Expected and not faults: Night City's pins and V's marker still show, at their Night City places; the district bar names Night City districts as the cursor crosses their unseen areas; the cursor may ride at the height of Night City's unseen buildings.

### MP1 test

Needs nothing from REDnode. The archive goes into the game's `archive\pc\mod` before the game starts, and comes out after.

1. Load any save and open the map (M). Does it open without a crash, and is there a city?
2. Is it Hong Kong: harbour across the middle, hills, towers on both shores? Is anything of Night City's model still drawn?
3. Zoom from far to near with the wheel, pan and rotate. Does the camera behave as on Night City's map? Does anything flicker (roads or water against the ground)?
4. Look at the terrain: contour lines, colour, the dark edge. Look at the water.
5. Roads: cyan, and faintly visible through buildings? Are the footpaths too much?
6. Compare the building quarters: south-west and north-east (the landmark material), south-east (the district shader on a plain mesh), north-west (flat pink). Which is closest to Night City's look? A screenshot of each helps.
7. Move the cursor over the city: does it sit on the ground, or float?
8. Close the map and open it again; then quit. Any hitch on opening, compared with before?

### MP1 test: first run

2026-11-28, by the owner, dev PC, game 2.5, from one screenshot of the map at the top-down zoom. Steps 1, 2, 5 and 6 are answered; the camera's feel (3), flicker, the cursor's height (7) and the hitch on opening (8) were not reported.

| Step | Result |
|---|---|
| 1 Opens | **Pass.** The map opened with the archive installed, no crash |
| 2 Hong Kong | **Pass.** Hong Kong's terrain, shore, roads and buildings are drawn where the meshes put them; nothing of Night City's model shows. The owner: "Overall it looks pretty good" |
| 5 Roads | Cyan road lines read well over the dark ground at this zoom |
| 6 Materials | One quarter is clearly brighter pink than the rest and looks wrong beside them: taken to be the flat `3d_map_solid.mt` one, from its place and its flat look (not confirmed by switching it). The landmark material and the district shader on a plain mesh were not told apart, so the district shader works on a plain mesh without breaking it |
| As expected | Night City's district outlines, pins, GPS line, V's marker and the district bar ("Pacifica, Coastview") all still show over Hong Kong |

What it decides:

| Question | Answer |
|---|---|
| Do ordinary meshes draw on the game's map? | **Yes.** About 934,000 triangles in eight meshes, with the game's own map materials |
| Which material for buildings? | The landmark material (`3dmap_mesh_static.mi`). Not the flat one |
| Is the baked district format needed? | No |
| Does the game's camera fit another city as it is? | Yes for a city this size, centred on the origin |

The owner's answers to the rest, the same day: the camera feels like Night City's map and nothing flickers (3); the cursor floats while panning, "totally fine" (7); no noticeable hitch on opening (8). **MP1 is done.**

After the run the archive was built again with the landmark material on every quarter (`HK_LOOK=cubes` or `solid` for `tools/makeent.mjs` picks another for all four). Next: the link to the hub's HONG KONG button (MP5's second screen, or MP2's swap), and hiding Night City's pins, outlines and district bar while another map shows.

## MP5: a second screen, built

Built on 2026-11-28, straight after MP1, at the owner's word to continue: route B, since it needs no way to reach the spawned entity. Night City's own map is no longer replaced. Awaiting its in-game test.

| Part | How |
|---|---|
| Entity | `mod\hongkong\map\hk_3dmap_view.ent`: MP1's entity under its own path, the landmark material on every building quarter, and `Transform5641` (the parent of Night City's district areas) lowered 15 km, so the cursor enters none of them |
| Screen | `mod\hongkong\map\hk_world_map.inkwidget`: the game's `world_map.inkwidget` with `viewTemplate` naming that entity, and four parts hidden in the file (`visible` 0): `SpawnContainer` (every pin and V's marker), `GPSPathContainer`, `DistrictsRoot`, and the district name's `hPanel` in the location bar. Each library item is stored twice in the file (`package` and `packageData`); both are changed alike. The clock, the quest tracker, the filter bar and the button hints stay |
| Menu entry | `base\gameplay\gui\fullscreen\menu.inkmenu` with a 61st entry, `hongkong_map`, a copy of `world_map`'s with the new widget. **This replaces a game file**: another mod that replaces the menu list would conflict |
| Hub button | The Maps test's HONG KONG button now carries `fullscreenName = n"hongkong_map"` and goes through the hub's own click handler, as BACKPACK does; its ink-shapes popup is no longer opened. Checked with redscript-cli beside Codeware and REDnode, and the game's `scc.exe` |
| Install | Both through EDGEdeck: `hong-kong-map` (the archive, 11 files) and `maps-test-2` (the script) |

Unverified until the run: whether a menu entry added to the list opens from the hub; how the hub's tab bar shows a button with an id it does not know; whether the native controller minds its pin container being hidden; the cursor and Esc on the new screen.

### MP5 test

1. Load a save, open the hub (Tab), hover **MAPS** and click **NIGHT CITY**. Expected: Night City's own map, as before the tests, with its pins. Esc back to the hub.
2. Click **HONG KONG**. Expected: the map screen opens on Hong Kong, every building quarter the same pink.
3. Look for what should be gone: no pins, no V marker, no GPS line, no district outlines, no district name or gang list. Still there: the clock, the tracked quest at the top right, the button hints.
4. Zoom, pan and rotate. Move the cursor about: does the game's map cursor show and move as on Night City's map?
5. Look at the top tab bar and the filter bar on the left: anything odd (wrong tab lit, an empty list)?
6. Press **Esc**. Expected: back to the hub. Open HONG KONG again, then press **Tab** or **M**: the hub closes.
7. Open **NIGHT CITY** once more after Hong Kong: its pins and districts are all back.
8. Press **M** in the world. Expected: Night City's map, unchanged.

If the HONG KONG click does nothing or the screen is black, say which; `r6\logs\redscript_rCURRENT.log` and the game's own log are the first places to look.

### MP5 test: results

2026-11-28, by the owner, dev PC, game 2.5: **passed, all 8 steps.** "The HONG KONG button opens the map."

| Question | Answer |
|---|---|
| Does a menu entry added to `menu.inkmenu` open from the hub? | **Yes**, through the hub's own click handler, with the menu's name in the button's `fullscreenName` |
| Does a copy of `world_map.inkwidget` with another `viewTemplate` work? | **Yes.** The native controller runs the copy as it runs the game's: camera, cursor, Esc and the hub's keys |
| Can Night City's parts be hidden in the widget file alone? | **Yes**: pins, V's marker, GPS lines, district outlines and the district name, with no script. The native controller does not mind its pin container being hidden |
| Is Night City's map untouched? | **Yes**, from the hub and from M, before and after Hong Kong |

So route B works end to end with files alone, plus one line of script for the button. What is left for a real second map: its own pins (the hidden container hides every pin, so they need a container of their own or a filter by script), its own districts (hover, outlines, names), camera limits from a settings record of its own, and the `maps` API that makes these files from meshes and a description. The replaced `menu.inkmenu` stays the weak point: one generic entry shipped by REDnode would keep it to one mod.

## MD1: districts, built

Built on 2026-11-28 at the owner's word, with placeholder districts while the owner works out Hong Kong's real ones. Awaiting its in-game test.

**The idea: borrow, do not rebuild.** The engine's hover test, its outlines and its "hovered district" callback all work from the map entity's own list of district and trigger pairs. The list of districts is fixed, but what area a district covers is just a trigger component on the entity. So each Hong Kong district borrows one of Night City's main districts: the engine does the hover and draws the outline, and a script swaps the name.

| Part | How |
|---|---|
| Areas | Six `gameStaticTriggerAreaComponent`s on `hk_3dmap_view.ent`, each an outline of points (counter-clockwise, as the game's are) from 100 m under the ground to 1,200 m over it. Placeholders: a 2 by 3 grid of sectors over the city, 25 m apart |
| The list | The game object's `districts` holds only Hong Kong's six pairs: `Watson`, `Westbrook`, `CityCenter`, `Heywood`, `Pacifica` and `SantoDomingo`, each tied to one new area. Night City's own 38 areas stay on the entity, 15 km down and named by nothing |
| The screen | `hk_world_map.inkwidget` shows `DistrictsRoot` and the district name again (only the pins container and the GPS lines stay hidden), and its root widget is renamed `HongKongMapRoot`: that name is how a script knows which map it is on |
| Names | `r6\scripts\HongKongMap\HongKongMap.reds`: a wrap of `WorldMapMenuGameController.OnUpdateHoveredDistricts` that, on the Hong Kong screen only, writes the Hong Kong name for the borrowed district and hides the district icon, the subdistrict line and the gang list; and a wrap of `WorldMapDistrictLogicController.OnInitDistrict` that hides Night City's district icon on each outline. Checked with redscript-cli and the game's `scc.exe`, beside the Maps test and Codeware |

Limits of borrowing, as read (unverified): a main district has no parent in TweakDB, and Night City has about eight of those, so a map gets about eight top-level districts this way; subdistricts (districts with a parent) are many more and would give a second level. Outline colours come from the borrowed district's `UiState`. The outlines show at the game's two far zoom levels, where a 6 km city is small: a settings record of its own would fix that.

**The owner's five districts replaced the placeholders the same day**, before any run. The scene states its projection (UTM zone 50N, with an origin), so a real place's latitude and longitude give its map coordinates: the scene's International Commerce Centre lands 3 m from its real place. `tools/mkdistricts.mjs` in the project writes `tools/districts.json` (name, borrowed district, outline), which `tools/makeent.mjs` reads.

| District | Borrows | Where on the map | Placed |
|---|---|---|---|
| Central | `CityCenter` | South-west of centre, x -861 to 501, y -1948 to -760 | Real |
| Tsim Sha Tsui | `Westbrook` | Centre-east, x 613 to 2132, y -317 to 985 | Real |
| Mong Kok | `Watson` | North, x 296 to 1705, y 2019 to 2900 | Real, its north end cut at the model's edge |
| Sham Shui Po | `SantoDomingo` | North edge, x -545 to 1104, y 2950 to 3355 | Moved about 700 m south: the real district is north of the modelled area |
| Kowloon Walled City | `Pacifica` | North-east corner, x 2350 to 3125, y 2700 to 3355 | Moved about 800 m south-west and made larger: the real site is north-east of the modelled area and only about 200 m across |

The modelled area ends about 600 m short of the real Sham Shui Po and Walled City. A scene that reaches 1 km further north (and 200 m further east) would hold both at their real places.

Unverified until the run: whether the engine accepts a district list with only five entries; whether an area with no parent transform and four points works as Night City's do; whether the outline is drawn from the new area; whether the name can be set after the game's own localized text.

### MD1 test

1. Open the hub, MAPS, **HONG KONG**. Does the map open as before, with no crash?
2. Move the cursor over each district. Expected: the location bar (bottom right, over the clock) names it: Central (the island's north shore, south-west of the middle), Tsim Sha Tsui (the tip of the peninsula, middle right), Mong Kok (north), Sham Shui Po (the north edge) and Kowloon Walled City (the north-east corner). No Night City district name, no district icon, no gang list.
3. Move the cursor between districts, and onto the harbour. Expected: the name goes, or reads as the game's "no district" text. Say which.
4. Zoom all the way out. Expected: five four-sided outlines, with no Night City icons on them. What colours are they? Does the hovered one light up?
5. Zoom back in: do the outlines fade as Night City's do?
6. Esc, then open **NIGHT CITY**. Expected: its districts, names, icons and gangs all as they always were.

### MD1 test: results

2026-11-28, by the owner, dev PC, game 2.5, with the five districts as four-sided shapes: **passed, all 6 steps.**

| Question | Answer |
|---|---|
| Does the engine accept a district list with five entries, on areas of its own? | **Yes** |
| Does a district borrowed from Night City hover and outline on Hong Kong's area? | **Yes**: the engine's hover test, outline and callback all follow the new area |
| Can a script put Hong Kong's name in the location bar? | **Yes**, after the game's own text, with Night City's icon, subdistrict and gangs hidden |
| Is Night City's map untouched? | **Yes** |

So districts need no native code: areas on the entity, a pair per district in its list, and a name by script.

## MD2: district shapes from the scene, built

Built on 2026-11-28 after MD1's pass. The owner: the districts should be irregular, as a real city's are and Night City's. Awaiting its in-game look.

| Part | How |
|---|---|
| Shapes | A first set drawn by Claude: Central, Tsim Sha Tsui and Mong Kok from points along the shore and main roads (6 to 10 points each, given as latitude and longitude, approximate); Sham Shui Po and the Walled City as irregular blocks inside the modelled area |
| In the scene | `tools/districts_to_blend.py` adds a collection to `hong_kong.blend`, named 05 Districts with a bar between, as the scene's other collections are: one flat outline object per district, 600 m up so it shows over the hills, drawn as wire, with custom properties `hk_name`, `hk_id`, `hk_borrow`, `hk_text`. It never replaces a district already there |
| Back out | `tools/districts_from_blend.py` reads each object's one face into `tools/districts.json` (counter-clockwise, at most 50 points, as the game's own areas), and `tools/makeent.mjs` builds the areas from it. **The scene is the master for districts from here on** |

To change a district: move its points in Blender (or add points along its edge), save, and run the two steps again. To add one: a new single-face object in the collection, named `District | <name>`; it takes the next free borrowed district.

Expected in the game: the same five names, with outlines that follow each district's shape.

Looked at in game on 2026-11-28 by the owner: "The outlines look good." **MD2 is done.**

## MD3: district icons, built

Built on 2026-11-28, asked for by the owner: a glyph per district, at the centre of its outline and beside its name in the location bar. Awaiting its in-game look.

| Part | How |
|---|---|
| Glyphs | `tools/icons.py`, run by Blender's Python with numpy alone: five 256 px glyphs, white on clear, drawn from rectangles, circles and polygons at four times the size and averaged down. Central: three towers. Tsim Sha Tsui: the clock tower. Mong Kok: signboards on a pole. Sham Shui Po: a chip. Kowloon Walled City: one dense wall of blocks. A first set, to be replaced by drawn art if wanted. Preview: the project's `docs\district_icons_preview.png` |
| Texture | `hk_district_icons.png` (1024 x 512) imported as `mod\hongkong\map\hk_district_icons.xbm`, group `TEXG_Generic_UI` |
| Atlas | `mod\hongkong\map\hk_district_icons.inkatlas`: the game's `district_icons.inkatlas` with its slots pointed at that texture and five parts by UV (`tools/makeatlas.mjs`) |
| Script | `HongKongMap.reds` sets the atlas and the part on the outline's icon (`OnInitDistrict`) and on the location bar's icon (`OnUpdateHoveredDistricts`), with `inkImageRef.SetAtlasResource` and `SetTexturePart` |

Looked at in game on 2026-11-28 by the owner: **the icons show in both places, but too big.** The cells are 256 px; the game's own parts are about 128 px for the location bar (`ico_district_watson_large`) and about 64 px on the outlines, and the widgets take their size from the part. The game's district icons are full-colour badges in the texture itself (checked by decoding `district_icons.xbm`: each district has its own frame shape, colour and lettering, drawn at both sizes), so the widgets do not tint them and Hong Kong's can be any colours. Fix, with the owner's own art (they are drawing it): two parts per district, 128 px and 64 px, from one source picture each.

**The badges, 2026-11-29** (built, deployed as `hong-kong-map-15`; they passed in game the same day, a sensible size in both places, and the owner called MD3 passed on 2026-12-06). Another session drew a badge per district in the game's manner (each its own frame shape and colour, white skyline art, short blocky lettering, the name in Traditional Chinese) at 512 px, shown on the owner's District Icons page at 112 px and 74 px. Those two sizes went into the atlas in place of the glyphs:

| Part | How |
|---|---|
| Sheet | `source\raw\mod\hongkong\map\hk_badges_sheet.png` (560 x 186: five badges at 112 px, the same five at 74 px under them), taken from the page |
| Texture and parts | `tools/badges.py` (Blender's Python) lays the sheet on the 1024 x 512 picture and writes ten parts: `<district>` at 112 px and `<district>_small` at 74 px. Imported over the same `.xbm`; `makeatlas.mjs` as before |
| Script | Unchanged in what it sets: the 112 px part in both places |

A correction to the sizes above: the game's map uses the **large** part in both places. A district record's `uiIcon` is `ico_district_<name>_large` (read from `Districts.Watson`), and both the outline's icon and the location bar's icon are set from `UiIcon()` (`worldMap.swift`). The small parts are for other screens. So the first build of the day (`hong-kong-map-14`, the 74 px part beside the name) was replaced at once. The 512 px masters are with the session that drew them; the atlas holds only the two small sizes. To check in the look: the badges' size in both places against Night City's on the game's own map, and that nothing tints them.

Before that first look, unverified: the icons' size and tint in both places (the widgets were sized for Night City's logos), and whether the part names resolve from an atlas with the same texture in every slot.

## MN1: pins, built

Built on 2026-11-28 as a script-only spike, on the owner's choice of three kinds: a fast travel point, a vendor and a quest marker. Awaiting its in-game test.

| Part | How |
|---|---|
| Hong Kong's pins | Real game map pins: `MappinSystem.RegisterMappin(MappinData, position)` at Hong Kong's map coordinates, in a wrap of the map controller's `OnInitialize` on the Hong Kong screen, and `UnregisterMappin` in `OnUninitialize`. They exist only while that screen is open, so they never reach Night City's world, minimap or map |
| Telling them apart | Each carries a `HongKongPinData` (a `MappinScriptData` with a title and a text) in the pin's `scriptData` |
| Filter | A wrap of `BaseWorldMapMappinController.UpdateVisibility`: on the Hong Kong screen a pin without that data is hidden, V's marker included |
| Tooltip | A wrap of `WorldMapTooltipController.SetData` writes the pin's own title and text after the game's |
| Screen | Nothing is hidden in the widget file any more: the pin layer is back, and the GPS lines are on, to see what path the game draws |

| Pin | Kind | Definition and variant | Place |
|---|---|---|---|
| Star Ferry Pier | Fast travel | `Mappins.FastTravelStaticMappin`, `FastTravelVariant` | Tsim Sha Tsui's tip (853, -150) |
| Golden Arcade | Vendor | `Mappins.DefaultStaticMappin`, `ServicePointClothesVariant` | Sham Shui Po (300, 3150) |
| Lippo Centre | Quest marker | `Mappins.QuestStaticMappinDefinition`, `DefaultQuestVariant` | Central (330, -1740) |

Unverified until the run: whether a pin registered as the screen opens is picked up by it; which icon each kind gets; whether each shows at every zoom (the game filters kinds by zoom level and by the filter bar); whether a quest-type pin made this way behaves as the game's quest pins do; the tooltip; tracking; and the path.

### MN1 test: first run, a crash

2026-11-28, by the owner: the game crashed at step 1, as the Hong Kong screen opened (an access violation reading address 0x38).

| Found in the dump | What |
|---|---|
| Where | The game's code at `+0x7ae209`, in a script-native thunk that calls a virtual of its object (`vtable + 0x180`) and reads a handle from the pointer it answers. The answer was 0x38: a member's address inside an object that was not there |
| Reading | That shape fits `IMappin.GetScriptData()` on a pin with no data object behind it. The first build called it on every pin of the map, to tell Hong Kong's from the game's. The call stack itself could not be read, so this is the likely cause, not a proven one |

**Never call `GetScriptData()` on the game's own pins.** The second build (`hong-kong-map-7`) does not call it at all: a small `ScriptableSystem`, `HongKongPins`, keeps the ids, titles and texts of Hong Kong's pins, and a pin is Hong Kong's when its `GetNewMappinID()` is in that list. To change one thing less, all three pins are now made with `Mappins.DefaultStaticMappin` and differ only by variant; the fast travel and quest definitions can be tried one at a time once this runs.

### MN1 test: second run

2026-11-28, by the owner, dev PC, the second build (`hong-kong-map-7`): no crash, and the pins work. So the crash was the script-data call (or the special definitions, changed in the same build; not told apart).

| Step | Result |
|---|---|
| 1 Opens | **Pass.** No crash; Night City's pins and V's marker are not drawn |
| 2 The pins | **Pass.** All three show, and follow the zoom levels |
| 3 Tooltips | **Pass.** Each shows its title and its text |
| 4 Filters | **Pass.** They follow the filter bar |
| 5 Tracking | A path is drawn to a tracked pin: blue for most, a white dotted line for the vendor. It starts from V's own place, which on Hong Kong lies in the sea, and looks as if it follows Night City's road data (the owner is not sure) |
| 6 The quest's line | **Seen**: the tracked quest's own line from Night City is drawn over Hong Kong when the map opens. No marker for the quest's destination, and none for V, as intended |
| Fault | **Night City's hidden pins still answer the cursor**: hovering where they lie shows their tooltips |
| 7, 8 After | **Pass.** The minimap and the world are Night City's as always; Night City's map has all its pins and none of Hong Kong's |

What it decides: a map's own pins can be real game pins, made and removed with its screen, by script alone. The game's GPS lines are no use on a map without a playable world under it: they run from V's real place along the real world's roads.

The third build (`hong-kong-map-8`): a wrap of `CanSelectMappin` answers false for a pin hidden on the Hong Kong screen, so it gives no tooltip; and `GPSPathContainer` is hidden in the widget file again (`HK_HIDE=` for `tools/makescreen.mjs` shows it).

**Road pathing for a map of its own** is then a piece to build, not to borrow: a path worked out over the map's own roads (the scene has them as meshes; a road graph would have to be made from the source data) and drawn as a line on the map. Not started.

**The third build's two checks passed (2026-12-31, EDGEweb, REDnode 0.107.1, with game_input's point step).** No tooltip at five places where Night City's pins lay, while Hong Kong's own pins (Salisbury Road's fast travel pin, Lippo Centre's job pin) gave theirs; no GPS lines on the Hong Kong map, zoomed in and out, with Nocturne Op55N1 tracked (on Night City's map its yellow line shows). MN1 is done.

### MN1 test

1. Open the hub, MAPS, **HONG KONG**. Does it open with no crash? Are Night City's pins and V's marker gone?
2. Look for three pins: at the tip of Tsim Sha Tsui, in Sham Shui Po at the north edge, and in Central. Which show, and with what icons? Zoom in and out: do any come and go with the zoom?
3. Hover each. Expected: a tooltip with its name (Star Ferry Pier, Golden Arcade, Lippo Centre) and one line of text. Say what else the tooltip shows.
4. Use the filter bar on the left (Q and E, and the custom list). Do the three pins follow the filters as Night City's kinds do?
5. Click or right-click a pin to track it. What happens: is it marked as tracked, and is a path line drawn? If a line is drawn, from where to where, and does it follow Hong Kong's roads or cut across in Night City's shapes?
6. Is the tracked quest's own line (from Night City) drawn over Hong Kong?
7. Esc, close the hub, and look at the world and the minimap: no Hong Kong pin anywhere, and nothing left tracked that should not be.
8. Open **NIGHT CITY**'s map. Expected: all its pins back, none of Hong Kong's, V's marker in place.

## Gangs: what the lore gives

Asked by the owner on 2026-11-28: one to three gangs per district, from the tabletop lore where it has them. A web search by a research agent the same day; the Cyberpunk wiki refused direct reads, so these are from search summaries of its pages and need checking before they are quoted.

| Found | What |
|---|---|
| Who runs Hong Kong | The Triads, as a bloc: allied with the corporations against the Maoist Loyalist Cabal, then holding the west side of the peninsula from 2013. Each triad has its own dragonhead, with no ruling council |
| Triads placed in Hong Kong | Sun Yee On, 14K, and the Golden Lotus Triad (whose Golden Lotus Tong is its branch in Night City's Little China) |
| Others in the city | The Neo-HK Merc Force (the privatised Gurkha garrison), the corporations WNS, Arasaka, EBM and WorldSat, and the defeated Maoist Loyalist Cabal |
| Not Hong Kong | The Eastern Tigers Triad and the Weng Fang Tong (the owner's own search found these names) are Night City groups by this reading |
| Roles | The Pacific Rim Sourcebook adds Pirate, Private Investigator, Spy and Runners, and its cover speaks of "commerce, smuggling, piracy, and revolutions"; none is tied to Hong Kong alone |
| Districts | Nothing on Central, Tsim Sha Tsui, Mong Kok or Sham Shui Po. The Walled City appears only as the likely model for a Night City location |
| Later eras | From 2025 the lore makes Hong Kong a walled plague ruin: no street gangs at all in the RED and 2077 years |

So the canon is thin: three triad names for the whole city and none per district. One to three per district means inventing most of them, with the canon triads as city-wide umbrellas if wanted. The owner decides the names and lore.

On the screen, a gang row is the game's `GangListItem` (a name and an icon, set from an affiliation record by `WorldMapGangItemController.SetData`); Hong Kong's rows can be spawned the same way and filled by the script, with an icon atlas like the districts'.

## The bigger picture: the owner's goals

From the owner on 2026-11-28, written down while fresh. **Goals, not a design:** the design work comes later, and none of this is agreed in detail or scheduled.

**The near path.** Keep going as now: understand the map system and test Hong Kong's separate parts fully, including every kind of map pin, and perhaps road pathing. The owner's observation to check: a path drawn from V's place to a marker seems to follow Night City's roads (V's place lands in the sea on Hong Kong).

**Map tools: an app pack for REDnode**, following the conventions of the other tool packs (Sound Tools, Admin Tools, UI Tools).

| Idea | What |
|---|---|
| A Map tool | Perhaps one app with a tab per map feature, to create and manage each: one of the designs to weigh |
| Map markers | Placing markers on the map and choosing their kind. Perhaps a Map Markers tool of its own |
| Selecting buildings | Select a building on the map: it highlights, and a preview or details drawer shows, much as EDGEbuilder does. Or an **Edit** button and mode for the map while Map Tools is loaded, where things can be highlighted and selected. Likely tied to REDcode's sector editor |
| A spike | Add new models from EDGEbuilder's library onto the map, place them, then bake the map into a project |

**From the city map down to the playable sectors.** All of it leads to changing and building the city from its map down into the sectors that draw the game for V.

- The map's buildings are stylized and low-poly, which makes them easy to select and view. That is fine for the map.
- The city map and the playable map should correspond to one another (the same map underneath?).
- A modder would select a building on the city map, jump to that building in the playable view, highlighted in EDGEbuilder, and either replace it whole or work on its parts one at a time, such as giving its features materials.

**Built by many people.**

- A central repository collects the edits of every author. Some are chosen, by the owner, to be merged into the mod that provides the full experience.
- The remote API is run by the EDGEmods server (its session is local on the dev PC). Contributors are logged in to the website while they work on the city map in REDnode and EDGEbuilder.
- It is a way of crowd-sourcing the build-out of the city and the conversion of its textures to game materials for all its parts, with EDGEbuilder and EDGEmap.
- How contributions are selected and merged into the single modpack is mostly for later; some tool will be involved.

The owner: there are many pernicious details, but the principle looks doable.

**V is on one map at a time** (the owner, 2026-11-28). For marker pathing on a map, V first fast travels to a place on that map; then V's marker shows on it and pathing should work. This can be simulated until real map sectors are connected (possibly loaded, made or baked with REDcode's sector editor). The owner's next step, even as a spike: turn the Hong Kong map into sectors, put a marker in one of them, and make it a fast travel point V can load into.

What this asks of the present work, as Claude reads it (to settle in the design): a building on the map needs an identity that survives from the scene to the game mesh (today the export merges buildings into chunks and drops the scene's per-building source references, which the scene does carry); the map's coordinates need a stated tie to the playable world's; and a map should be data a tool can edit and bake, which is the map package the `maps` API and EDGEmap are heading for.

## Two layers: the map and the playable city (the owner's direction)

From the owner on 2026-12-02, agreed with Claude's three recommendations. **A direction, not yet a design.**

| Layer | What it is |
|---|---|
| The map | The untextured low-poly city, for the map screen. It stays intact |
| The playable city | Starts as a copy of the map. Modders replace it piece by piece with real buildings (LODs, game materials), roads, props and surfaces. What is not yet built stays a placeholder in the map's shape |

What follows from it:

| Point | Consequence |
|---|---|
| One coordinate frame for both | As Night City's own map and sectors have |
| Each building has a state | Placeholder or built. The unit of work, and of a contribution, is one building or one block |
| Placeholders must be separable | The playable copy needs one object per building or block, with an id from the scene. Today's export merges buildings into chunks of up to 20,000 triangles; that stays fine for the map copy only |
| The id links the layers | The same id on the map building, the placeholder and the replacement, so a pick on the map opens the right thing in EDGEbuilder |
| The map changes only on purpose | A new or removed building reaches the map through a deliberate "publish to map" step with a low-poly stand-in |
| Who owns the ids | The Blender scene gives the first ids; after that the map package is the master, so a new building needs no Blender |
| Roads and ground | Continuous surfaces, not objects: their own system, below |

### Roads first (the owner's priority)

The owner, 2026-12-02: the ground and roads are "a thing unto itself" and the first priority, since they lay the groundwork for everything else. The hope: Night City's roads turned into a palette an author paints onto the full-scale map where Hong Kong's roads are. Hong Kong's roads are thought simpler than Night City's multi-level system.

A first look at the game's files (2026-12-02, file names only, nothing opened; what the names mean is unverified):

| Under `base\worlds\03_night_city\sectors\_external\road_meshes\` | Files | Reading of the names |
|---|---|---|
| `bended\br_<hash>_rt_<profile>.mesh` | 1,038 | Road templates by cross-section: `rt_1x1_with_sidewalks_12m`, `rt_2x2_with_sidewalks_6m`, `rt_1way_1lane_with_left_sidewalk`, `rt_2lanes_highway_12m`, with variants (cracks, parking lane start and end, tunnel, bridge, ramps). Likely straight segments the engine bends along a curve (the engine has a bended mesh node), which would be the palette |
| `r_roadsplinenode_<n>_<hash>\` | 4,194 | Per-road baked files (proxies such as `prx.mesh`): one folder per road spline in Night City |
| `i_roadintersection_<n>_<hash>\` | 2,231 | Per-intersection baked meshes: each intersection looks unique, so intersections are the hard part |

So the game's roads look authored as splines with a template each, and intersections as one-off meshes. Questions for the spike: is a `bended` mesh a straight tile bent by the node at run time, or already bent; what a sector's road node holds (curve, template, collision); how intersections were made and whether a few can be reused; what the traffic lanes (the GPS and cars) need.

The owner, 2026-12-02: EDGEmap does most of the map editing for laying roads onto the full-scale map (the copy V walks).

### Road spike R1: reading the game's files (2026-12-02)

Read with REDbridge from game 2.5, nothing run in the game. One sector read: `base\worlds\03_night_city\_compiled\default\exterior_-1_0_0_1.streamingsector`.

| Question | Answer |
|---|---|
| Is a `bended` mesh straight or already bent? | **Straight.** Three meshes read all have a stock box: the length along Y, the road's width along X (`rt_1x1_with_sidewalks_12m`: X ±11.8 m; `rt_2lanes_highway_12m`: X -5.5 to 7.0 m), Z ±5. Materials are local instances (`ml_street_a_…_masksset`, `cracks_1x1`, `clean`). Three LODs (0, 36, 60 m) |
| What bends it? | The sector node `worldCookedBendedMeshNode`. One node holds a buffer for a whole run of road: `InnerNodes` (one per piece: mesh, appearance, `deformationDataStartIndex`, `deformationDataCount`, shadows, `removeFromRainMap`), `DeformationData` (matrices) and `DeformedBoxes` (one box per piece). Each piece is also a node data entry of its own (position, rotation, `instanceIndex` naming its inner node, flag `FLAG_Road`, streaming distance 187.5) |
| What are the matrices? | A chain of cross-sections along the piece, about one every 3 m, in the piece's own space: a 12 m piece has 5 (at Y 0, 3, 6, 9, 12), a 6 m piece 3, a 30 m metro piece 11. Each is a rotation and a place: the mesh is bent like a skinned strip. A straight road has identity rotations |
| How is a road tiled? | By pieces in a row along the curve: a `…_start` piece, the plain piece repeated, an `…_end` piece (seen: `rt_2lanes_with_median_6m_rodeo_pl_both_start`, four plain, `_end`), each entry about 6 m on from the last |
| The uncooked form | The class `worldBendedMeshNode` (mesh, `deformationData`, `deformedBox`, `isBendedRoad`, `navigationSetting`) exists beside the cooked one. Which of the two a mod's sector can use is not known |
| Intersections | Each is its own baked mesh: a folder `i_roadintersection_<n>_<hash>` holds `s0_re.mesh` (the surface) and `prx.mesh` (the far proxy). 2,231 files, so about 1,100 intersections. They are plain meshes, usable whole where the angles fit; none was opened yet |
| Far view | `r_roadsplinenode_…\prx<n>.mesh` are proxies per road spline, drawn from about 1 km (`worldCookedGenericProxyMeshNode`); `r_roadspline_…_occ<n>.mesh` are occluders |
| Collision | Not on the bended node. The sector has 140 `worldCookedCollisionNode`s; which hold the road's surface is not read yet |
| Traffic lanes | No node with Traffic in its class in this sector: the lanes live elsewhere (not found yet) |

**What it means.** The palette exists: 1,038 straight road templates, and a node type whose whole job is bending them along a curve. An author's road is then a line and a template name; a tool works out the pieces and their matrices. Open before a build: whether a mod's sector may hold a bended node (cooked or not) that the game draws, how the road's collision is made, and what to do at intersections (reuse the game's, or generate a patch from the meeting roads).

**Next (R2):** one road in Hong Kong: a sector with a single bended node (a straight run, then a curve) at a Hong Kong road line, added through ArchiveXL, with V standing on it. It answers the first two open points at once, and is also MS1's step d in small.

### The first milestone (the owner, 2026-12-02)

Painting the roads on a map, adding buildings, baking it and deploying it into the game, so it shows up like Hong Kong and is playable: the first real set of features EDGEmap and the map tools aim for. EDGEmap's repo setup is on the list for when the design needs a home (CLAUDE.md, the EDGEmap note).

### Road spike R2: one bended road in a Hong Kong sector (built)

Built on 2026-12-02; in EDGEdeck's library as `hong-kong-roads`, **not deployed, not run**. The project is `E:\Modding\Cyberpunk 2077\Projects\HongKongRoads` (outside the repo).

| Part | What |
|---|---|
| `tools/bake.mjs` | REDbridge's `sector.build` (the call EDGEbuilder's bake uses) makes the sector, its streaming block and the ArchiveXL file from a scene of one object: the road template as a plain mesh node, 40 m east of the landing. That is the control: does a road template draw unbent? |
| `tools/addroad.mjs` | Adds one `worldCookedBendedMeshNode` to the sector's JSON: 10 pieces of `rt_1x1_with_sidewalks_12m_cz_a`, 122.8 m: 36 m north from the Star Ferry landing, a right turn of 90 degrees on a 40 m radius, 24 m east. Each piece has an entry at its start (flag `FLAG_Road`) and five cross-section matrices worked out from the centre line. The fields not worked out are copied from one of the game's own nodes |
| The archive | `hongkong_roads.archive` (the sector and the block, under `edgebuilder\hongkong_roads\`) and `hongkong_roads.archive.xl` (`streaming: blocks:`) |

Guesses the run tests: that a mod's sector may hold the cooked bended node; that matrix k places the mesh's cross-section at k quarters of its length, in the piece's own space, with rows as the axes then the place; that a piece on the curve (12.57 m) stretches as the game's do. The road is drawn only: V stands on the unseen ground under it, and the road's height (z 38.8) is a guess 0.3 m over the landing.

### R2 test

`hong-kong-roads` deployed (EDGEdeck, the game closed), then the game started, a save loaded, **Map place spike** on with **Keep Hong Kong in the world** on.

1. Does the game start and the save load with no crash?
2. Travel to Hong Kong (hub, MAPS, HONG KONG, click **Star Ferry Pier**). Is there a road under or near V, running north (away from the pier's tip)? At, above or below V's feet?
3. Follow it north about 36 m. Does it turn right in a smooth curve, with no gaps or overlaps between pieces, then run east?
4. Look 40 m east of the landing: is there one straight 12 m piece of the same road on its own (the control)?
5. The look: asphalt, markings and sidewalks as in Night City, or missing textures (black, pink, flat grey)?
6. Walk onto a sidewalk and across the road: V has no collision with the road itself, so V walks at the ground's height. Anything odd?

### R2 test: results

Run by the owner on 2026-12-02, dev PC, steps 1 to 6. **The road shows and it bends.**

| Guess | Result |
|---|---|
| A mod's sector may hold the game's cooked bended road node | **Yes.** The game loaded the sector and drew the road |
| The reading of the bend matrices (cross-sections along each piece, in the piece's own space) | **Holds**: the road turns as laid out. The owner reported no gaps or twisted pieces |
| The road's height (0.3 m over the landing) | As built: the road's surface is above V's ankles, since V stands on the unseen ground below it and the road has no collision |

| Seen | Reading |
|---|---|
| V's feet are below the road, which comes up above V's ankles | Expected from the build: V walks on the ground boxes, about 0.3 m under the road's surface. A road needs its own collision, or the ground at its height |
| On the sidewalk V fell through; on the road V stood | Unverified. The road and its sidewalks have no collision at all, so "solid" is the ground under the road. The ground is 100 m cells, each a flat box at its cell's height: the road's turn crosses the cell lines at local x 900 and y -100, and a sidewalk raised over a lower neighbouring cell would look like a fall through it. Where it happened, and how far V fell, are asked of the owner |

Not reported: the control piece (step 4) and the look of the textures (step 5).

**What it settles:** an author's road can be a line and a template name, written as a bended road node in a mod's own sector. **Next for roads:** collision (read how Night City's `worldCookedCollisionNode`s carry a road, or bake a collision mesh from the bent pieces), so V stands on the road's surface and its sidewalks.

### Road spike R3: the road's collision (built, deployed as `hong-kong-roads-2`)

Built on 2026-12-02 while the owner retested the sidewalk. Read from the game's files first:

| Found | Meaning |
|---|---|
| The road templates carry no collision (`parameters` is empty on `br_…_rt_1x1_with_sidewalks_12m`) | A bended road is drawn only; its collision is elsewhere |
| Night City's sectors hold `worldCookedCollisionNode`s (140 in the sector read) | Their shapes are cooked data; not read further, and not something a tool can write for a new road yet |
| `physicsColliderBox` has a `localToBody` transform with an orientation | A box collider can be turned, so boxes can follow a curve. Whether the game honours the turn is what R3 tests |
| The template's cross-section, from its vertices | Roadway from x -5.6 to 5.6 at height 0; a kerb at 5.6 to 5.8 rising 0.2 m; sidewalk from 5.8 to 11.8 at about 0.2 |

**The build** (project `Projects\HongKongRoads`): `tools/makecollision.mjs` writes `mod\hongkong\roads\hk_road_r3_col.mesh`, whose collision is 369 boxes: every metre of the centre line (`tools/line.mjs`, shared with the bended road) one box for the roadway and one per sidewalk, 1 m thick, turned to the road's heading and lengthened on the turn's outer side. The entity `hk_road_r3_col.ent` carries it unseen, as the Hong Kong ground's entity does (both files start from the ground's). The bake puts the entity in the road's sector as a `worldEntityNode` at the road's start. Deployed through EDGEdeck on 2026-12-02 as `hong-kong-roads-2`, in place of R2's build.

| Unverified | |
|---|---|
| An entity node in a mod's sector holds a solid, unseen physical mesh | The ground's entity works when spawned by an app; as a sector node it is untried |
| Turned boxes | The ground's boxes are all unturned |
| The node names the appearance `default`, which the entity does not have | Likely ignored |

### R3 test

`hong-kong-roads` (R3's build) deployed with the game closed, then as R2's test: a save loaded, **Map place spike** on with **Keep Hong Kong in the world** on.

1. Travel to Hong Kong (hub, MAPS, HONG KONG, click **Star Ferry Pier**). Does V stand on the road's surface, feet on the asphalt and not sunk into it?
2. Walk onto a sidewalk. Does V step up the kerb and stand on the sidewalk?
3. Walk north along a sidewalk, round the turn and to the road's east end. Any hole, bump or invisible wall, mostly in the turn?
4. Cross the road in the middle of the turn, from the inner sidewalk to the outer one. Solid all the way?
5. Walk off the road's end and off a sidewalk's outer edge. Does V drop to the ground below (about 0.3 to 0.5 m)?
6. Fire at the road and the sidewalk. Do bullets hit the surface (marks, sparks)?

### R3 test: results

Run by the owner on 2026-12-02, dev PC (`hong-kong-roads-2`). **Passed.**

| Step | Result |
|---|---|
| 1 | V stands on the road's surface, not sunk into it |
| 2 | V steps up the kerb onto the sidewalk |
| 3 | No hole or bump. A pink wall stands at the end of the turn; V walks through it and the road goes on. The owner's reading: one of the map's own meshes standing in the road (unverified) |
| 4 | Solid across the middle of the turn |
| 5 | V drops to the ground off the road's end and off a sidewalk's edge |
| 6 | Bullets hit the surface |

**What it settles:** turned box colliders work, and a sector's entity node may hold an unseen solid. A road's collision can be generated from the same centre line as the road, with the template's cross-section.

**Raised by the owner: footstep sounds.** The game picks footstep and bullet-hit sounds and marks by the collider's physical material (`material` on each collider, a name from `base\physics\physicsmaterials.physmatlib`, 83 of them: `asphalt.physmat`, `concrete.physmat`, `tarmac.physmat`, `metal_road.physmat`, `plastic_road.physmat`, `dirt.physmat`, `grass.physmat`, `sand.physmat`, `water.physmat` and more). R3's boxes kept the copied prop's `metal_hollow.physmat`, and so does the whole Hong Kong ground, so V's steps there sound like hollow metal. `makecollision.mjs` now gives the roadway `asphalt.physmat` and the sidewalks `concrete.physmat` (packed in the project, **not deployed**; that the sounds follow is unverified until heard). The shoe side of the sound is the game's own and needs nothing from a map. The ground's material is still to change (`makeground.mjs`, the Hong Kong map's archive).

### Surfaces, and the map's opening (deployed 2026-12-02, awaiting a look)

Deployed with the game closed as `hong-kong-roads-3` and `hong-kong-map-17`:

| Change | Where |
|---|---|
| The road's boxes: roadway `asphalt.physmat`, sidewalks `concrete.physmat` | `hong-kong-roads-3` |
| The ground's 4,211 boxes: `concrete.physmat` (`tools/groundmaterial.mjs` on the built ground; `makeground.mjs` sets it on a rebuild) | `hong-kong-map-17` |
| Hong Kong's map, with V elsewhere, opens on the Star Ferry Pier, not the city's origin (which is in the harbour: the owner saw it open on water, zoomed in) | The script's `OnEntityAttached` focus |
| The same opening is zoomed out: `JumpToZoomLevel(1)` on the map's preview after the game's own move (`OnMapNavigationDelay` wrapped). The settings record's zoom levels run from 0, districts (farthest), to 5; 1 is sub-districts. Unverified that the jump holds, and that the pier's pin shows at that level | The script |

The owner on `hong-kong-map-16` the same day: no hub flash seen on travelling in (still watching for it). Not yet reported: where each map opens with V in Hong Kong, and the way back by a Night City fast travel pin.

**The look:**

1. In Night City, open Hong Kong's map (hub, MAPS, HONG KONG). Does it open on the Star Ferry Pier, zoomed out enough to see the city round it? Is the pier's pin showing?
2. Travel in. Walk on the road, then a sidewalk, then the bare ground beside the road. Three different footstep sounds (asphalt, concrete, concrete), and none like hollow metal?
3. Fire at the road and at the ground. Do the hits look and sound like asphalt and concrete?
4. With V in Hong Kong, open Hong Kong's map: where does it open? Then Night City's map: where does it open?
5. On Night City's map, click a fast travel pin. Does V travel back?

**Results (the owner, 2026-12-02, dev PC, `hong-kong-map-17`, `hong-kong-roads-3`): all five passed.**

| Step | Result |
|---|---|
| 1 | The map opens on the pier, zoomed out better. So `JumpToZoomLevel` after the game's own move holds. The pier's pin shows at that level |
| 2 | The footsteps sound right on the road and the sidewalk: they follow the collider's physical material. No bare ground was found beside the road to compare (the ground is unseen; what shows there is the map's own model) |
| 3 | Hits look and sound right |
| 4 | With V in Hong Kong, Hong Kong's map opens on V's marker, and Night City's opens on the city's middle |
| 5 | A click on a Night City fast travel pin takes V back |

With the owner's "no hub flash" on `-16`, every fault left from MS1 e and f's fourth run is fixed: **MS1 e and f are done.** The three guesses in `-16` held: a hub scenario answers a script-added event, a focus set at opening is honoured with V in either city, and the game's `PerformFastTravelRequest` works outside fast travel mode.

### Road fill spike F1: real streets round the pier (built, deployed as `hong-kong-roads-4`)

Asked for by the owner on 2026-12-02 ("can you map the road tiles to the roads on the Hong Kong map, to auto-fill the roads?"; agreed as the next step the same day). Built in `Projects\HongKongRoads`; deployed through EDGEdeck the same day as `hong-kong-roads-4`, in place of the R3 test road. Agreed with the owner: a look at this build first, then a street-level ground.

**The source.** The scene's roads are meshes, so the lines come from where the scene's came from: OpenStreetMap, fetched for Tsim Sha Tsui through the Overpass API (`tools/osm-query.txt`, `data/tst-roads.osm.json`; ODbL, not for release as it is). `HongKongMap\tools\geo.mjs` turns latitude and longitude into the scene's metres.

| The data (401 ways, 22.5 km) | |
|---|---|
| One-way | 20.1 km of 22.5: wide streets are two one-way lines, one per carriageway |
| Lanes | Tagged on nearly every way: 1, 2 or 3 mostly, up to 5 |
| Sidewalk | Tagged on about half: `left` 5.4 km (Hong Kong drives on the left), `both` 4.5 km, `no` 1.5 km |
| Other levels | Bridges 0.9 km, tunnels 0.7 km, `layer` set on 1.6 km: skipped by the fill |

**The palette.** The game has 124 road profiles in its bended templates (`tools/profiles.mjs`): one-way with 1, 2 or 3 lanes, two-way `1x1` and `2x2`, highways of 1 to 4 lanes, each with sidewalks on both sides, one side or none, mostly in 3, 6, 12 and 24 m lengths. Measured from their vertices (`tools/templates.mjs`, `data/templates.json`):

| Template | Roadway | With sidewalks |
|---|---|---|
| One-way, 1 lane | 5 m | 19 m (6.6 m of sidewalk a side) |
| One-way, 2 lanes | 10 m | 23.6 m |
| One-way, 3 lanes | 15 m | no sidewalk version found at 12 m |
| Two-way `1x1` | 11 m | 23.6 m |
| Two-way `2x2` | 21 m | 33.6 m |

**Night City's sidewalks are 6 m and more a side, far wider than Hong Kong's streets have room for.** So F1 lays roadways without sidewalks, picked by lanes alone (1, 2, 3 or more). Narrow sidewalk profiles exist (`1x1_with_narrow_sidewalks3m`, `sidewalk_1m`) and are the next thing to try.

**The fill** (`tools/fill.mjs`, then `tools/fill-sector.mjs`):

| Step | How |
|---|---|
| Area | Every way with a point within 600 m of the pier, laid whole: 120 ways |
| Streets | Ways of one street joined end to start: 58 |
| Junctions (51) | One road goes through, the highest ranked by width, class and length; every other stops at its edge. So junctions are gaps in the side roads, not built |
| Shape | Corners rounded (two passes of corner cutting), cut into pieces near 12 m, five cross-sections a piece, as R2 |
| Height | The terrain's cell heights, read smoothly and averaged over 120 m of road, plus 0.32 m |
| Collision | A box per 2 m of road for each strip of the template's cross-section (R3's way), 2,956 boxes in one unseen entity at the pier, asphalt |
| Result | 54 runs, 5.9 km, 487 pieces in 54 bended road nodes |

**Found on the way: the terrain is not street level.** Its heights rise from 8 m at the pier to 46 m at Nathan Road, 400 m away, with up to 30 m of relief inside one 100 m cell. Tsim Sha Tsui is flat in life: the terrain's source (SRTM) measures roofs in a dense city. Roads that follow it climb up to 15% and will sit in and out of the visible ground; V walks on the ground's 100 m boxes wherever those are higher than the road. A playable city needs a street-level ground before roads can look right: heights taken from the streets (real ones are within a few metres of sea level here), the terrain smoothed to them, and the map's buildings set on it. That is a change to the scene, and the owner's call.

**Also seen:** the collision file's new handle ids must be clear of every id in the file it starts from (the first build reused 8426, the render blob's, and the converter refused the file).

### F1: first run (2026-12-02, `hong-kong-roads-4`)

By the owner, dev PC. The game starts and the save loads. Two things seen:

| Seen | Cause |
|---|---|
| No road at the pier, and V dropped under the city model (z 30.3 at scene 849, -96) | Not the roads. This build has no road at the pier (the nearest is Salisbury Road, 75 m east), and the landing is 1 m from the edge of its 100 m ground cell: the cell to the west is 8.2 m lower (a sea cell, its top at 30.3). The R3 test road had bridged that edge. The stepped ground again |
| On Salisbury Road (reached by a Console teleport): a road under V, but further on the pieces break apart, do not line up, and a few float off to the side | The pieces were written as one bended road node per run (54 nodes). On paper every piece meets the next (`tools/fill-check.mjs`: no gap, no heading jump) and the file reads back as written. The game's own sectors hold **one** bended node for every road piece in the sector, of any mesh (20 pieces of 6 meshes under node 6 in the sector read). Likely cause, unverified: with several such nodes in a sector, pieces read another node's cross-sections |

Read from the game's own node on the way (`tools/game-matrices.mjs`): a piece's cross-sections need not start at its entry's place nor number five (a 12 m template stretched over 26.7 m with nine, about 3.3 m apart, in a frame shared along the road), and on a slope the Y and Z rows tilt with the road.

**Second build** (deployed through EDGEdeck on 2026-12-04 as `hong-kong-roads-5`; since 2026-12-13 also inside the Hong Kong player mod, whose `mod.json` takes its streets from `Projects/HongKongRoads/source/archive`): every piece of every run in one bended road node (487 pieces, 2,435 cross-sections).

### F1: second run (2026-12-29, the second build)

By EDGEweb's run in the owner's test session, REDnode 0.105.3, game 2.51, in daylight; all six steps. **One bended node for all pieces mends the broken streets.**

| Step | Result |
|---|---|
| 1. Start and load | As expected |
| 2. Roads where the map's streets are, pieces meeting | As expected. From (-11001, -73) east, Salisbury Road is one unbroken three-lane road with its lane lines running through every join, as far as can be seen, with the second carriageway beside it; nothing floats aside; Canton Road the same. At the step's own point (-11073, -137) the road is not seen: V stands on a dark flat sheet of the map's ground lying over it, and the road comes out from under it further on |
| 3. Walking, and the type's fit | As expected. V walked 6 s along it over the joins without falling or catching. Three lanes fill the space between the buildings at Salisbury Road; Canton Road's right edge runs close to a building wall, with no room for a sidewalk |
| 4. Junctions | **Not as expected for one kind.** A side road meeting the side of a main road stops as planned (Canton Road's end at Salisbury Road). Where a road meets another road's end, half the main road's width is left open too: run 47's end (-11040, -95) to run 15's start (-11038, -88), about 7.5 m of nothing across the whole street. `fill.mjs` likely stops at an edge that is not there. EDGEweb's count from `fill.json`: 15 of 103 road ends near another road are over 3 m from that road's edge, 3 by more than its width |
| 5. Where it is wrong | Heights at the junctions: 68 of those 103 ends are more than 1 m higher or lower than the road they meet; the worst seen, run 33's start (-10924, -74, z 46.1) to run 22's end (-10919, -75, z 50.4), a 4.3 m step in one carriageway, and two carriageways side by side at different heights. Under the roads only the stepped ground: V would drop through every gap. The street-level ground question |
| 6. Frame rate | 68 to 74 a second on the roads (53 at the save's own place in Dogtown just before): it holds |

What it decides: a sector's bended road pieces belong in one node, as the game's own sectors hold them. Left: the end-to-end junction gaps (a fix in `fill.mjs`: stop a run at the other road's real edge, or join it when they meet end to end), and the heights, which need the street-level ground; whether to build that next is the owner's decision.

**Decided by the owner on 2026-12-29** (through EDGEweb, "Yes to both and with your suggestions"): fix the end-to-end junction gaps in `fill.mjs` now; the street-level ground is later, on the maps roadmap, not next.

### F1: third build, the end-to-end junctions (2026-12-29; in the game by 2026-12-31, passed)

The fault: at a junction where no road runs through (every road there ends at that point, end to end), `fill.mjs` still cut the others back to the leading road's edge, and the leading road ends there too, so half its width was left open. Now such roads meet at the point with no cut (`endToEnd` in `fill.mjs`); a road meeting the side of a road that runs through still stops at its edge. 27 of the 51 junctions are end to end. The fill now lays 58 runs (54 before: some cut runs had fallen under the 5 m minimum), 6.2 km, 512 pieces and 3,109 collision boxes; the collision mesh and entity, the sector (one bended node, 512 pieces) and `packed/.../hongkong_roads.archive` are rebuilt. A rough check (scratchpad `gapcheck.mjs`, the distance from a run's end to the nearest piece start of another run, which sit 12 m apart): ends over 15 m from another run went from 29 to 8. Heights are unchanged (the street-level ground is later).

How it reaches the game: the Hong Kong player mod takes its streets from `source/archive` (HongKong's `mod.json`), so its next build carries the fix. Until then, staged as `hong-kong-roads-6` (the archive only, no `.xl`, since the Hong Kong mod's own `.xl` adds the block), to go above the Hong Kong mod in EDGEdeck so its sector wins. **In the game since 2026-12-31 07:03, at the owner's yes** (by EDGEweb's deploy, after MP13 passed: EDGEdeck mod `hong-kong-roads-6-after-mp13`, above Hong Kong 0.0.1, with REDnode 0.107.1); step 4's look waits for a test session. Before that: not added or deployed (the Hong Kong mod's MP13 is under test, and a deploy is the owner's). To look at: run 47's end (-11040, -95) to run 15's start (-11038, -88), and the other end-to-end meetings: the street should run on with no gap.


**Its run (2026-12-31, EDGEweb, REDnode 0.107.1): step 4 passed.** At the join near (-11040, -95) and (-11038, -88), run 47 runs into run 15 with no gap, seen from both ends, and V stood on both. The roads beside it at other heights are as before (the street-level ground, later: RN57). With steps 1, 2, 3 and 6 from the second run, F1 is done.

### F1 test

1. Does the game start and the save load? (487 road pieces and 2,956 boxes are new.)
2. Travel to the pier, then go to Salisbury Road with the Console (the pier has no road in this build): `await game.player.teleport({ x: -11073, y: -137, z: 41 })`. Are there roads round V, where the map's flat roads are, and do the pieces meet each other along a street?
3. Walk along one. Does the road type fit the street (lanes, width between the buildings)?
4. At a junction: does the side road stop at the main road's edge, with a gap no wider than the main road?
5. Where is it wrong: roads buried, floating, climbing, cutting through buildings?
6. Does the frame rate hold?

## MS1: a place V can stand in Hong Kong (proposed)

Proposed by Claude on 2026-11-28 in answer to the owner's "V is on one map at a time". **Not agreed, nothing built, and every line below is unverified.**

**The idea: one world, each city at its own place in it.** The game has one world and one V. A second city is then a region of that same world, far from Night City, and its map is the same model drawn at the same place. Three things follow:

| Follows | Why |
|---|---|
| The map and the playable city agree by construction | A pin, V's marker or a path at a world position lands on the same spot of the map model, as it does for Night City |
| "V is on one map at a time" needs no rule of its own | V's marker is on the map whose region V stands in; the other maps do not show it |
| Fast travel between cities is the game's own fast travel | A point in the other region, and a teleport |

**Where Hong Kong could go.** World positions are fixed-point numbers that reach about 16.4 km from the origin on each axis. Night City and the Badlands fill the middle; the sea to the west looks free. Hong Kong is 6.3 km wide, so centred near x -12,000 it would span about -15,200 to -8,800: inside the limit, clear of Night City's coast by some kilometres. Whether the game allows V there (the sea's own planes, kill volumes, streaming bounds, what the sky and the far city look like from there) is the first thing to find out.

**The spike, in the smallest steps that each say something:**

| Step | Question | How |
|---|---|---|
| a | Can V stand at the chosen place at all? | Teleport there with REDnode (`game.player.teleport`), with a spawned platform under V. No files |
| b | Does the Hong Kong model show at full size in the world? | The map's own meshes spawned at the offset with `world.spawn` (`alwaysSpawned`): the scene is in real metres, so the map's low-poly city is a full-size city. No collision yet |
| c | Can V walk on it? | Collision for the terrain and one district: a physical mesh, or the solid nodes EDGEbuilder's bake writes through REDbridge |
| d | Does it hold as sectors? | The same content as streaming sectors in an archive (ArchiveXL's sector list), instead of spawns, so it loads with the game and streams by distance. REDcode's sector editor and REDbridge's sector calls are the tools to try |
| e | Is the map still right? | The Hong Kong map entity's model moved to the same offset, with a settings record of its own for the camera's bounds there. V's marker and Hong Kong's pins should then sit right with no filter tricks |
| f | Can V fast travel in? | A fast travel point registered at a place in Hong Kong, shown on its map, taking V there |
| g | Does the game path there? | With V in Hong Kong, track a pin. The game's GPS needs road data in the sectors (traffic lanes), which the spike will not have: expected to draw nothing or a straight line, and that tells what road data a city must bring |

Steps a to c need no new archive format and could be run in one session; d is the real unknown and may be a spike of its own.

**Agreed by the owner on 2026-11-28:** one world, each city at its own place; start with steps a to c.

### MS1 a to c: built

The **Map place spike** app (`packages/overlay/apps/map-place-spike` 0.1.0, through `api` and `world` only, no REDnode change, runs on 0.77.0). Awaiting its in-game test.

| Button | What it does |
|---|---|
| City origin (x, y, z) | Where the city's own origin sits in the world. Default -12,000, 0, 30: 12 km west of Night City's centre, 30 m up |
| Go, with a platform | Remembers V's place, spawns a platform (the level-design kit's 1 m box as an `entPhysicalMeshComponent`, scaled to 40 m square), and teleports V 3 m over it, at the spot of the map's Star Ferry pin |
| Go, nothing under V | The same with no platform: what does the game do with V out there? |
| Spawn the city | The Hong Kong map's terrain, water, roads and four building quarters at the origin, with `world.spawn({ mesh, alwaysSpawned })`. Full size, no collision. Needs the Hong Kong map archive |
| Where is V? | V's position, also shown 1.5 s and 6 s after each Go |
| Back to where V was | Teleports V back to the place before the first Go |
| Remove everything | Takes the platform and the city away (stopping the mod does too) |

Unverified: whether a physical mesh component built this way collides at all, and whether its collision scales with `visualScale`; whether the map's materials draw in the world (they were made for the map's own render layer); how seven large meshes behave as spawned entities.

### MS1 a to c: first run

2026-11-28, by the owner, dev PC, app 0.1.0: steps 1 and 2 only. **The game took V back** after each Go, so the owner stopped. The app's log has the three presses (two with nothing under V, one with the platform) but not V's positions, so how long V stayed, how far V fell, and where V was put back are not known.

Two readings, to tell apart in the next run: the game returns a V who falls too far (then the place is fine and V only needs ground that holds), or the game does not allow V that far out at all (then the place must change). The platform may not have held V either way: it was a physical mesh component built at run time with its collision settings left at their defaults.

App 0.1.1, for the next run:

| Change | Why |
|---|---|
| V is followed for 15 s after each Go, four times a second | The Mod log gets V's place each second, and the moment and the two places when the game takes V away |
| The platform has a **Solid setup** by default: `simulationType` Kinematic and a `physicsFilterData` with the preset `Device solid visible` | That is how EDGEfab's solid props are set up in their entity files, which hold V in game. Building it at run time with `api.$new` is the unverified part; **Plain** is the 0.1.0 platform |

### MS1 a to c: second run

2026-11-28, by the owner, dev PC, app 0.1.1. From the app's log:

| Go | What V did |
|---|---|
| Nothing under V, at x -11,147 | Fell freely from z 33 to z -87 in 6 seconds, with no water on the way, and was then put back at the place V had started from in Night City (-1,384, 1,271, 123) |
| With the platform, same place | The platform was never made (below); the same fall and the same return, to the metre |
| At x -7,147 | Fell into the sea and swam, at z about -1, for the whole 15 seconds. The owner: nothing else in the water |

What it decides:

| Question | Answer |
|---|---|
| Does the game allow V 11 km west of Night City's centre? | **Yes.** V is there for as long as V does not fall too far |
| What took V back? | **A fall rescue**: below about z -90 the game returns V to the last safe place. Not a boundary |
| Is there sea out there? | At 7 km west, yes (the surface is at about z -1). At 11 km, no: nothing at all under V. Where it ends in between is not known |
| Can a collider be built at run time with `api.$new`? | **Not this way.** `api.$new("physicsFilterData")` does not answer a reference, so it cannot be given as the component's `filterData` ("expected an object reference"). A collider needs an entity file |

So the place is usable, and a city there needs its own ground and its own sea.

**The ground, built the same day** (`hong-kong-map-9`, app 0.2.0): `mod\hongkong\map\hk_ground.mesh` carries one box collider, 6.3 by 6.8 km and 2 m thick, its top 5 m over the model's sea level, and `hk_ground.ent` holds it as an unseen `entPhysicalMeshComponent` (Kinematic, filter `World Static` on the box). Both are copied from a solid prop EDGEfab made, which holds V in game, with the box's size changed (`tools/makeground.mjs`): a box collider needs no cooked collision data. One flat slab for the whole city: the hills are not walkable yet, and the visible ground will not match it everywhere. The app spawns it, waits 3 seconds, then sends V 3 m over it.

### MS1 a to c: third run

2026-11-28, by the owner, dev PC, app 0.2.0, the archive swapped into the running game through REDswap (101 ms).

| Step | Result |
|---|---|
| Ground | **V stands.** The slab holds: a box collider in an entity file works 11 km out, at 6 km across |
| The city | **It spawns**, at full size around V, red. Seven large meshes as spawned entities are no trouble |
| V's height | V stood **under** the city's ground and saw little: the slab was at 5 m and the terrain at the landing is at 6.2 m, with the roads another 2 m up |
| The air | Bright but hazy, low visibility. The game's weather was `24h_weather_fog`, held by a quest (`sq004_camp_drive`); the owner asked for sunny |
| Back | V returned to Night City safely, and the map shows V's marker there |

What followed, the same hour:

| Change | What |
|---|---|
| Weather | Set to `24h_weather_sunny` through REDnode's MCP `world_weather_set`, held until given back |
| The terrain's heights | Measured from the scene (`tools/heights.py`): 6.2 m at the landing, 21.9 m in Mong Kok, 68.5 m at the Central pin; the middle cell is at 13.4 m and the hills reach 526 m. A flat slab cannot serve |
| Ground 2 | `hk_ground.mesh` now carries **4,211 box colliders**, one per 100 m cell at that cell's middle height plus 0.3 m, each reaching down to -30 m (`tools/makeground.mjs` from `tools/heights.json`). Stepped, not sloped: flat districts walk well, hillsides are stairs of 100 m treads. Whether one body holds that many shapes is unverified |
| App 0.2.1 | Sends V to the landing cell's height (8.5 m) plus 3 m |

Swapped in through REDswap again (119 ms).

### MS1 a to c: fourth run, passed

2026-11-28, by the owner, dev PC, app 0.2.1, in sunny weather. **Steps a to c are done.**

| Step | Result |
|---|---|
| Ground | **V stands**, at z 38.5 as built (the landing cell's 8.5 m over the origin's 30). 4,211 box colliders in one body load and hold |
| The city | Spawned in 517 ms, seven meshes. It looks better in clear weather. V is on the ground; the owner still sees some difference in height in places (a cell is flat at its middle height, the terrain under it is not) |
| Size | **The buildings seem the right size** beside V |
| Walking | The ground holds. The owner ran into an unseen wall or edge: a step between two cells, as expected of stepped ground |
| The horizon | **Night City shows on the horizon.** The owner: the real thing will probably get some smog to hide it |
| Back | V returned safely; everything removed |

The weather was given back afterwards: it returned to the quest's fog.

What it decides:

| Question | Answer |
|---|---|
| Can a second city stand in the same world as Night City? | **Yes**, 12 km west, at full size, with V walking in it |
| Does the map's model serve as the place itself? | **Yes** for size and layout: it is in real metres. Its look in the world is the map's flat red, and its ground needs a collider of its own |
| What does a city out there have to bring? | Its own ground and collision, its own sea (there is none past about 7 km west), its own weather or haze if Night City should not show, and later its roads for pathing |
| What is still crude? | Ground in 100 m steps, no collision on buildings, everything spawned by an app each time and not part of the world |

## MS1 e and f: the map at the city's place, and a way in (built)

Built on 2026-11-28 at the owner's word, after a to c passed. Awaiting its in-game test.

| Part | How |
|---|---|
| One origin | The city's origin in the world is x -12,000, y 0, z 30, written in three places that must agree: `tools/makeent.mjs` (`HK_ORIGIN`), the script's `HongKongMapData.Origin()`, and the app's `ORIGIN` |
| The map's model | `hk_3dmap_view.ent`: the nine Hong Kong mesh components and the five district areas moved by the origin. The model on the map is now at the same world place as the city V walks in |
| Camera settings | `r6\tweaks\HongKongMap\hongkong_map.yaml` (TweakXL): `WorldMap.HongKongSettings`, the game's `WorldMap.DefaultSettings` with the cursor's bounds round the city (x -15,400 to -8,600, y -3,600 to 3,600). `hk_world_map.inkwidget`'s root controller names it in `settingsRecordID` |
| Opening | A wrap of `OnEntityAttached`: when V is not in the city, the camera is sent to its middle with the preview controller's `MoveTo`; when V is there, the game's own opening stands |
| Pins | Registered at the origin plus their own place |
| V's marker | No longer filtered out on the Hong Kong screen: it is on this map exactly when V is in Hong Kong. The game's other pins stay hidden there |
| A way in | A wrap of `HandleHoldInput`: on the Hong Kong screen, holding the game's fast travel key (`world_map_menu_fast_travel`) on a Hong Kong pin of the fast travel kind teleports V 1.5 m over the pin and closes the hub. A plain teleport, no loading screen, no fast travel system |
| Ground to land on | **Map place spike 0.3.0**: with **Keep Hong Kong in the world** on (the default), it spawns the ground and the seven city meshes whenever a save is loaded. **Go to Hong Kong** and **Back to Night City** remain |

Unverified until the run: whether the settings record loads and the screen opens with it (a missing record could crash the map: check it in TweakDB first); whether `MoveTo` puts the camera on the city; whether the hold action reaches the script outside the game's fast travel mode; whether V's marker shows on the Hong Kong map once V is there; what always keeping seven large meshes in the world costs, and whether Hong Kong shows from Night City's coast.

### MS1 e and f: first run

2026-11-28, by the owner, dev PC (`hong-kong-map-10`, app 0.3.0): step 1 and step 3 only.

| Step | Result |
|---|---|
| 1 Opens | **Pass.** The screen opens with the settings record of its own, on the city, at its place 12 km west |
| V's marker | **Fault.** With V in Night City the marker showed at the right edge of the screen: the game pins a marker that is off the view to the edge, pointing the way |
| 3 Fast travel | **Failed.** The owner clicked the Star Ferry pin; nothing happened. The build answered only a hold of the game's fast travel key, which likely reaches the screen only in the game's own fast travel mode (opened from a terminal) |

The next build (`hong-kong-map-11`, script only, so it needs a restart):

| Change | What |
|---|---|
| V's marker | Hidden on the Hong Kong screen unless V is in the city (`GetPlayer(...)` inside the city's bounds) |
| Travel | On the **press** of the left button with a Hong Kong fast travel pin under the cursor (`click`, or the map's own `world_map_menu_move_mouse`, which is the same button and starts the map's drag; a release cannot tell a click from a drag's end). A press of the fast travel key is taken too. The pin's tooltip says "click to travel" |

### MS1 e and f: second run

2026-11-28, by the owner, dev PC (`hong-kong-map-11`, app 0.3.0).

| Step | Result |
|---|---|
| V's marker, V in Night City | **Pass.** No marker on the Hong Kong map, the edge included |
| Opening | **Fault.** The map opened off the city's right (east) side, not on it: the `MoveTo` called in `OnEntityAttached` did not take |
| Travel | **Pass.** A click on Star Ferry Pier teleported V at once. No hold, so none of the game's hold animation |
| On arrival | **Fault.** The sky so bright that everything was white; a few shapes, no clear view of the city. The weather was the quest's fog again (given back after the last run), far worse at arrival than in the earlier foggy run |

What follows (`hong-kong-map-12` and app 0.4.0, both waiting for the game to close):

| Change | What |
|---|---|
| Opening | The game's own way: a `MapMenuUserData` with `m_moveTo` at the city's middle is put in `m_initMappinFocus` before the game's `OnEntityAttached`, which then queues the move for when the camera is ready (as it does for "show on map" from the journal) |
| The city's weather | The app reads V's place every 2 seconds. On V's arrival in the city it sets `24h_weather_sunny` (`world.setWeather`, a 2 s blend) and on leaving gives the weather back (`world.resetWeather`). This is also how the app knows V came in by the map's pin |

A city needs weather of its own: Night City's weather reaches out here, and a quest can hold fog for hours.

### MS1 e and f: third run

2026-11-29, by the owner, dev PC (`hong-kong-map-12`, app 0.4.0). Every step passed but the arrival.

| Step | Result |
|---|---|
| Opening, V in Night City | **Pass.** The map opens on the city, with no marker for V. The game's own `m_initMappinFocus` works for a map of its own |
| Travel | **Pass with a fault.** A click on Star Ferry Pier takes V in, but the hub menu showed for a moment first, and on arrival everything was bright haze and V could not move, until the owner opened the hub menu and closed it; then the city showed clear and V moved |
| V's marker, V in Hong Kong | **Pass.** On the Hong Kong map, at the pier |
| Night City's map, V in Hong Kong | V's marker is gone from it (not pinned to its west edge) |
| Back to Night City | **Pass.** The weather is given back, the marker gone from Hong Kong's map and in place on Night City's |
| Seen from Night City | Hong Kong shows on the horizon from Night City |

The arrival fault's likely cause (from the game's scripts, unverified until the next run): the hub's scenario answers `OnCloseHubMenu` from a screen inside the hub by closing that screen and opening the hub again (`MenuScenario_HubMenu.GotoIdleState`); only a close on the hub itself leaves the menu. So one close left V in a half-open hub: the haze is the menu's own, and the game takes no movement. The fix, script only (`hong-kong-map-13`): the close is followed by a broadcast `ForceCloseHubMenuEvent`, which closes the hub the first one opened. The hub may still show for a frame; a fade or the game's fast travel loading screen is for the real travel flow, later.

The owner agreed on 2026-11-28 that a plain click to travel is fine for now.

Deployed on 2026-11-29 with the game closed, as `hong-kong-map-15` (the same script fix, with the district badges, MD3). Awaiting its run: click Star Ferry Pier from Night City; does V arrive able to move with the city in view, and does the hub still show on the way out.

### MS1 e and f: fourth run

Run by the owner on 2026-11-29 on the dev PC with `hong-kong-map-15`. **The arrival is fixed, and the badges pass** (MD3: a sensible size in both places, in their own colours). Four things were left:

| Seen | Cause, from the game's scripts | Fix in `hong-kong-map-16` |
|---|---|---|
| The hub still shows for a moment before the teleport | The game's close from a screen inside the hub always opens the hub again (`GotoIdleState`), so two closes show it between them | A callback of our own on both hub scenarios, `OnHKLeaveHub`: it closes the screen, names the hub as the open menu and switches to `MenuScenario_Idle`, as the game does from the hub itself. Unverified: that a scenario answers an event name added by a script |
| Hong Kong's map, with V at the pier, opens off the city's east side in empty space | The game's own opening on V lands there (the same place a direct `MoveTo` at attach gave on 2026-11-28); only the move queued through `m_initMappinFocus` works | A focus is always set: V's place when V is in the city the map shows, else that city's middle |
| Night City's map, with V in Hong Kong, opens zoomed on its west edge | The game opens on V, held inside the map's bounds: the west edge is the nearest point to V, 12 km away | The same: Night City's map then opens on its middle (-1300, 300) |
| On Night City's map a click or a hold on a fast travel pin does not travel; it sets a waypoint, whose line is cut off | The game's own behaviour: the map travels only in fast travel mode, entered from a fast travel terminal. The path runs from V, who is not on that map | With V in Hong Kong, a click on a Night City fast travel pin sends the game's own `PerformFastTravelRequest` for that point, with the fast travel loading screen. Unverified: that the fast travel system takes the request outside its mode, and from 12 km away |

Built on 2026-11-29, script only; in EDGEdeck's library as `hong-kong-map-16`, **not deployed** (the game was running; scripts need a restart). To check in its run: no hub on the way into Hong Kong; Hong Kong's map opens on V at the pier; Night City's map opens on its middle; a click on a Night City fast travel pin from Hong Kong brings V there with a loading screen, and the weather is given back (the Map place spike's watch).

If the click on the pier leaves the map open with V already moved, the new event did not reach the hub: Esc closes it, and the fix goes back to two closes.

### MS1 e and f: test

The game restarted (new script and settings), a save loaded, **Map place spike** on with **Keep Hong Kong in the world** on.

1. Open the hub, MAPS, **HONG KONG**. Does it open with no crash, on the city, with its districts and three pins as before? V's marker should not be there.
2. Pan to each edge of the city. Does the camera stop a little past the city on every side?
3. Click **Star Ferry Pier**. Does the map close and V arrive in Hong Kong, standing at the tip of Tsim Sha Tsui?
4. Open the hub, MAPS, **HONG KONG** again, with V in Hong Kong. Is V's marker on the map, at the Star Ferry pin? Walk a little, open it again: does the marker follow?
5. Open **NIGHT CITY**'s map while in Hong Kong. Where is V's marker: gone, or at the far west edge?
6. Press **Back to Night City** in the app. Is V back and fine? On Hong Kong's map, V's marker is gone again; on Night City's, it is in place.
7. From Night City's west coast, or a high place: can Hong Kong be seen on the horizon?

### MS1 a to c: test

App 0.2.1, with the Hong Kong map archive swapped in or deployed (`hong-kong-map-9` in EDGEdeck's library is one build behind: add `packed` again before the next deploy). A Go logs V's path by itself: wait 15 seconds after each before the next press.

Save the game first. Switch **Map place spike** on in the launcher (F10) and allow it if asked.

1. (Done in the second run: with nothing under V, V falls and the game returns V.)
2. Press **Go, with ground** and wait 15 seconds. Does V land and stand? The ground is unseen: V stands on nothing visible until the city is spawned. Walk about: does it hold everywhere?
3. Look around from the platform: sea, sky, Night City in the distance? Anything broken (no water, black sky, a wall)?
4. Press **Spawn the city**. Does Hong Kong appear around V at full size? In what colours? Any long hitch?
5. Look at the buildings near V (V stands at the tip of Tsim Sha Tsui): are they the right size beside V? Walk toward one and into it: buildings have no collision yet, so V passes through walls. Is the visible ground near V's feet, or does V wade through it or float over it?
6. Press **Back to where V was**. Is V back in Night City and fine? Is Night City unchanged?
7. Open the map (M). Where does V's marker show? Then press **Remove everything**.

## Open questions

1. **Which route**, once MP1 to MP3 have run. Recommended: A.
2. **Where it lives.** The owner made the repo [EDGEmap](https://github.com/Edgemodders/EDGEmap) on 2026-11-28 for a maps tool. Recommended split: REDnode keeps what runs in the game (the `maps` API, the screen, pins, districts, the hub's MAPS panel, one generic menu entry); EDGEmap gets the tool that makes a map package from a scene (the conversion scripts, district and pin editing) and Hong Kong as its first sample. Move in once districts and pins have settled what a map package holds.
3. **Is Hong Kong only a map, or a place V can go?** If a playable area comes later at its own world coordinates, the map should be built at those coordinates from the start, so the game's own pins and the player marker work there unchanged.
4. **The district glow and outlines.** The game's hover glow is tied to the baked districts; a plain-mesh city needs its own (a material parameter per district mesh). Wanted for the first version?
5. **Fast travel on other maps**: off to start with, as recommended above?
