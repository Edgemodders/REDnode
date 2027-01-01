// The kernel MCP server: REDnode's tools for AI agents, served by the overlay
// host on localhost. Claude Code on the desktop uses it while the game runs, and
// REDagent, the in-game assistant, will use the same tools.
//
//   http://127.0.0.1:41820/mcp   Streamable HTTP, stateless; every request needs
//                                Authorization: Bearer <token>: one an MCP client got by
//                                signing in with OAuth, the player allowing it in the game
//                                (oauth.js, #19), or the launcher's Copy setup token
//
// Tools: logs, apps, game_state, perf, gameapi_lookup, window_text, window_image,
// window_console, game_image, api_read, api_call, api_get, tweakdb, archives_reload,
// the quest tools, and (SV3, docs/services.md) every package's @tool functions as
// <package>__<function>, with mod_services, mod_read and mod_call, and (E1) the tools of the
// MCP servers REDnode runs, such as EDGEmat's (attached.js). The player switches any of them
// off in the Tools Manager. See docs/mcp.md.

'use strict';

const http = require('node:http');
const { execFile } = require('node:child_process');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');

const INSTRUCTIONS = `These tools reach REDnode, a Node.js modding runtime for Cyberpunk 2077, while the game runs.
REDnode runs overlay apps (web pages drawn on top of the game) and Node mods (Node code in the REDnode host, outside the game), both installed as packages in the apps folder and both using the "rednode" package: game (events, state, the player), ui (windows built from Node), and api (any game function, typed from the game's own data).
- logs: what Node mods printed, and their crashes.
- apps: the installed apps and mods, their state and memory; open, close, restart.
- game_state, perf: what the game shows, and what the overlay costs.
- gameapi_lookup: game types and functions with the exact signatures api uses. Look before calling.
- window_text, window_image: what an overlay window shows. window_console: what its page logged. window_controls lists its buttons, fields and tabs with their boxes; window_input clicks, hovers, scrolls, drags and types in it, and asks first.
- game_image: the game's screen as the player sees it, with or without the overlay.
- tweakdb: TweakDB flats and records, read from the running game.
- archives_reload: swaps changed archives into the running game (through REDswap, installed with REDnode), for seeing an asset change without a restart. Afterwards what V wears, REDnode's spawns and the game's entities within 30 m of V that use a swapped file show the new version. Archives that change the game's sound paks are swapped with the game paused and its sound index loaded again; a sound that just played may keep its old version until the game loads it again (for a weapon, equip it again).
- world_near, world_spawned: the entities near V (with the files they use), and what REDnode spawned. world_spawn, world_remove and world_load (EDGEbuilder scene files) place things in the world, and world_animate plays a workspot on a spawned person; they ask first. world_weather reads the weather and its states; world_weather_set sets and holds one, or gives it back to the game's cycle, and asks first. world_bones reads the live pose of an entity's animated components (bone names, parents, local and model-space transforms), read only. world_place finds a place by its node reference or a journal entry's path, even far away (the world's map pins), read only; game_teleport takes the same. world_pick, world_nodes and world_node read the world node registry (the game's own objects: buildings, props, decals, each with its sector and node id), read only; world_set_visible and world_highlight hide or outline one, and ask first.
- world_pin, world_unpin, world_pins: glowing pins with a label, drawn by the overlay (they change nothing in the game, so they do not ask), at a place or following an entity, seen from far away and through walls.
- api_read, api_call, api_get: live calls into the game. Game objects come back as {"$ref": n, "$type": "..."}; pass {"$ref": n} back as self. Most functions take the game instance first: pass {}. 64-bit numbers are strings. References die when a save loads.
For a quest: game_facts and game_journal read facts and journal entries; game_facts_set, game_journal_set and game_teleport change the player's save or move V, and ask first.
For tests: game_saves lists the player's saves (read only, from the main menu too); game_load loads one by name or index, or the last save, waits until V is in the world, and asks first.
game_input plays keys, mouse moves and clicks into the game, in front or not, and asks first; look with game_image afterwards. sound_trace reads the names of the sound events the game posts for some seconds (read only, nothing recorded): proof a voice line or sound was started, not that it was heard. overlay_mode sets the overlay's mode (hidden, passive, interactive) as F10 does, and asks first.
For a test of many steps: test_session_start asks the player, in the game, for a test session of up to 60 minutes; while it runs, test_call runs the tools that ask first (game_load, game_input, overlay_mode, window_input, game_teleport, api_call, the world_* changes and the rest) by name without asking. test_session_end ends it when the test is done.
Use api_read for reads: it runs functions named like reads (Get, Is, Has, Can, Find) and a TweakDB record's methods, and refuses the rest. api_call runs any function and can change the player's game, such as their money or health; archives_reload replaces files in the game's mod folder. Both ask the player before every call.
Installed mods offer tools of their own, named <package>__<function>, described by the mod's author: those marked read-only run without asking, the rest ask the player first. mod_services lists every mod's tools, including ones started after this list was read; mod_read and mod_call call them by package and function.
For in-game assistants, REDnode also runs EDGEmat's tools, named edgemat__mat_*: find a garment's materials by its in-game name, describe and recolor its layers, and make new materials, saving into the player's WolvenKit project. Its searches and descriptions run without asking; edits, new materials and library builds ask the player first.
REDnode also runs EDGEhack's tools for them, named edgehack__hack_*: find and describe the game's quickhacks, make new ones, change their costs, texts and effects, write their scripts, pack the mod and try it live in the game. With no project named, a new quickhack goes on EDGEhack's Desk, which the player adds to a project in VS Code. hack_find, hack_describe and hack_effects run without asking; the rest ask the player first.
Guide: https://edgemodders.github.io/REDnode/overlay-apps.html`;

const text = (t) => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
const READ = { readOnlyHint: true, openWorldHint: false };
// Claude Code asks the player before every call of a tool with this, in every permission mode.
const ASK_FIRST = { 'anthropic/requiresUserInteraction': true };
// The key of an attached server's own answer in what host.callModTool returns (E1).
const MCP_RESULT = Symbol.for('rednode.mcpResult');

// api_read's rule. The game's own const flag cannot tell reads from changes (in 2.31, 1,865
// const functions are not getters, such as SetAIRole, and two thirds of the getters are not
// const), so the name decides: a read starts with one of READ_START, unless a change word is
// joined to it with Or, And or Then (GetOrCreate..., GetOrAdd...). A change word elsewhere is
// most often a noun (GetItemInEquipSlot, GetStartTime, IsQuickHackPanelOpen): refusing those
// sent 543 of 2.31's 9,504 read names to api_call; this refuses 7, all of them changes.
// TweakDB records' methods only read flats.
const READ_START = /^(Get|Is|Has|Can|Find)(?=[A-Z0-9_]|$)/;
const CHANGE_WORDS =
  /(Or|And|Then)(Create|Spawn|Set|Add|Remove|Apply|Request|Give|Take|Kill|Destroy|Delete|Clear|Reset|Start|Stop|Trigger|Send|Queue|Register|Unregister|Activate|Deactivate|Enable|Disable|Toggle|Load|Unload|Equip|Unequip|Consume|Drop|Teleport|Push|Pop|Change|Modify|Update|Increment|Decrement|Init|Initialize|Release|Acquire|Lock|Unlock|Play|Fire|Notify|Commit|Save|Spend|Award|Grant|Force|Kick|Open|Close|Show|Hide)(?=[A-Z0-9_]|$)/;
const RECORD_TYPE = /^gamedata\w*_Record$/;

/** Whether api_read may run fn; selfType is the $type of self when known. */
function isRead(fn, selfType) {
  const name = String(fn).split(';')[0].replace(/^.*::/, ''); // a full name starts with its class
  if (selfType && RECORD_TYPE.test(selfType)) return true;
  const m = READ_START.exec(name);
  return !!m && !CHANGE_WORDS.test(name.slice(m[0].length));
}

// A JSON Schema from a service description (describe.js's subset) as zod, which the MCP SDK
// takes for a tool's input.
function zodOf(s = {}) {
  let out;
  if (s.anyOf?.length) out = s.anyOf.length === 1 ? zodOf(s.anyOf[0]) : z.union(s.anyOf.map(zodOf));
  else if (s.enum?.length) {
    out = s.enum.every((v) => typeof v === 'string')
      ? z.enum(s.enum)
      : s.enum.length === 1
        ? z.literal(s.enum[0])
        : z.union(s.enum.map((v) => z.literal(v)));
  } else {
    switch (s.type) {
      case 'string':
        out = z.string();
        break;
      case 'number':
        out = z.number();
        break;
      case 'integer':
        out = z.number().int();
        break;
      case 'boolean':
        out = z.boolean();
        break;
      case 'null':
        out = z.null();
        break;
      case 'array':
        out = z.array(s.items ? zodOf(s.items) : z.unknown());
        break;
      case 'object':
        if (s.properties) {
          const shape = {};
          for (const [k, v] of Object.entries(s.properties)) shape[k] = s.required?.includes(k) ? zodOf(v) : zodOf(v).optional();
          out = z.object(shape).passthrough();
        } else out = z.record(z.string(), z.unknown());
        break;
      default:
        out = z.unknown();
    }
  }
  return s.description ? out.describe(s.description) : out;
}

/** The input shape of a service function as an MCP tool: its parameters by name. */
function toolInput(fn) {
  const shape = {};
  for (const p of fn.params ?? []) {
    const described = { ...p.schema, description: [p.description, p.default !== undefined ? `Default: ${p.default}.` : ''].filter(Boolean).join(' ') || undefined };
    shape[p.name] = p.optional ? zodOf(described).optional() : zodOf(described);
  }
  return shape;
}

/** A package function's MCP tool name: <package>__<function>, letters, digits and _ only, 64 at most. */
const modToolName = (pkg, fn) => `${pkg}__${fn}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64);

/**
 * @param {object} host  functions from main.js: log, version, logs, apps, setOpen, restart,
 *                       state, perf, lookup, webContentsOf, consoleOf, captureGame, call,
 *                       reloadArchives; for SV3: modTools, callModTool, toolOff, seen
 */
/** Which program listens on a port of 127.0.0.1, as "electron.exe (pid 68180)", through netstat and tasklist. */
function portHolder(port) {
  const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? '' : String(out))));
  return run('netstat.exe', ['-ano', '-p', 'TCP']).then(async (out) => {
    const line = out.split(/\r?\n/).find((l) => new RegExp(`\\s(127\\.0\\.0\\.1|0\\.0\\.0\\.0):${port}\\s.*LISTENING`, 'i').test(l));
    const pid = line?.trim().split(/\s+/).pop();
    if (!pid || !/^\d+$/.test(pid)) return 'another program';
    const name = (await run('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])).split('","')[0]?.replace(/^"/, '').trim();
    return `${name || 'a program'} (pid ${pid})`;
  });
}

const RETRY_MS = 10 * 1000;

function createMcp(host) {
  let server = null;
  let current = { enabled: false, port: 0, token: '' };
  // While another program holds the port: since when, who (found once), and the next try.
  let waiting = null;
  let retry = null;
  // The $type of each object reference the tools handed out, so api_read knows a TweakDB record.
  const refTypes = new Map();

  function noteRefs(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 6) return;
    if (typeof value.$ref === 'number' && typeof value.$type === 'string') {
      refTypes.set(value.$ref, value.$type);
      if (refTypes.size > 5000) refTypes.delete(refTypes.keys().next().value);
    }
    for (const v of Array.isArray(value) ? value : Object.values(value)) noteRefs(v, depth + 1);
  }

  async function gameCall({ fn, class: cls, self, args }) {
    const params = { fn, args: args ?? [] };
    if (cls) params.class = cls;
    if (self !== undefined) params.self = { $ref: self };
    const r = await host.call('rtti.call', params);
    noteRefs(r);
    return r;
  }

  const CALL_INPUT = {
    fn: z.string().describe('The function name, or its full name for overloads, such as "Cast;EntityID;StatsObjectID"'),
    class: z.string().optional().describe('For a static function: the class, such as "GameInstance"'),
    self: z.number().int().optional().describe('For a method: the object reference number ($ref)'),
    args: z.array(z.unknown()).optional().describe('The arguments. The game instance is {}; 64-bit numbers are strings; enums are member names. null for an object is refused unless the parameter is optional (the game may use it unchecked and crash): pass real data, or {"$null": true} for none on purpose'),
  };

  // who: the assistant making this request, { name, kind }, from its token (SV3). With
  // all, REDnode's own tools are built even when switched off: the Tools Manager lists them.
  // ctx: the request's own { token, client }, for test sessions (#57 step 2).
  function build(who = { name: 'An assistant', kind: 'unknown' }, all = false, ctx = null) {
    const mcp = new McpServer({ name: 'rednode', version: host.version }, { instructions: INSTRUCTIONS });
    // The player's switches in the Tools Manager: a REDnode tool switched off is not offered.
    // REDnode's own tools offered are kept by name, for test_call.
    const registerTool = mcp.registerTool.bind(mcp);
    const own = new Map();
    mcp.registerTool = (name, config, cb) => {
      if (!all && host.toolOff?.(`rednode:${name}`)) return null;
      own.set(name, { config, cb });
      return registerTool(name, config, cb);
    };

    mcp.registerTool(
      'logs',
      {
        title: 'Mod log',
        description: 'What REDnode Node mods printed, newest last, as the Mod log app shows it. Crashes keep only the stack lines in the mod\'s own code.',
        inputSchema: {
          mod: z.string().optional().describe('Only this mod id'),
          errorsOnly: z.boolean().optional().describe('Only errors and crashes'),
          limit: z.number().int().min(1).max(500).optional().describe('How many lines, newest last. Default 100'),
        },
        annotations: READ,
      },
      async ({ mod, errorsOnly, limit }) => {
        const lines = host
          .logs()
          .filter((e) => (!mod || e.id === mod) && (!errorsOnly || e.level === 'error'))
          .slice(-(limit ?? 100))
          .map((e) => `${e.time} [${e.id}]${e.level === 'error' ? ' ERROR' : ''} ${e.text}`);
        return text(lines.length ? lines.join('\n') : 'No lines.');
      },
    );

    mcp.registerTool(
      'apps',
      {
        title: 'Apps and mods',
        description:
          'Lists the installed overlay apps and Node mods: open or running, a mod\'s state (running, crashed, not-responding), process and memory, and its last error. ' +
          'With an action, opens, closes or restarts one, or pins it to the launcher or the HUD, as the launcher and Mod Manager do. Window ids for window_text and window_image are listed too.',
        inputSchema: {
          action: z
            .enum(['list', 'open', 'close', 'restart', 'pin-launcher', 'unpin-launcher', 'pin-hud', 'unpin-hud'])
            .optional()
            .describe('Default list. pin-launcher lists a package in the launcher; pin-hud keeps its windows on screen during gameplay'),
          id: z.string().optional().describe('The app or mod id, for every action but list. With list: only that one, in full'),
          detail: z.boolean().optional().describe('With list and no id: every field of every package (long). Default: a short line of fields per package'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async ({ action = 'list', id, detail }) => {
        if (action !== 'list') {
          if (!id) return fail(`${action} needs an id`);
          try {
            if (action === 'restart') host.restart(id);
            else if (action.endsWith('-launcher') || action.endsWith('-hud')) {
              host.setPin(id, action.endsWith('-hud') ? 'hud' : 'launcher', action.startsWith('pin'));
            } else host.setOpen(id, action === 'open');
          } catch (err) {
            return fail(err.message);
          }
        }
        const all = host.apps();
        // An action, or one id: that package alone, in full (the whole list was about 215,000
        // characters, more than some assistants take in one answer; EDGEweb, 2026-12-18).
        if (id) {
          const one = all.find((a) => a.id === id);
          return one ? text(one) : fail(`No app or mod "${id}"`);
        }
        if (detail) return text(all);
        return text(
          all.map((a) => ({
            id: a.id,
            name: a.name,
            version: a.version,
            kind: a.kind ?? null,
            open: a.open,
            inLauncher: a.inLauncher,
            onHud: a.onHud,
            ...(a.mod ? { mod: { status: a.mod.status, memoryMB: a.mod.memoryMB, error: a.mod.error ?? null } } : {}),
            windows: a.windows,
          })),
        );
      },
    );

    mcp.registerTool(
      'overlay_mode',
      {
        title: 'Set the overlay mode',
        description:
          "Sets REDnode's overlay mode, as the player's F10 does: hidden (nothing of REDnode drawn), passive (HUD widgets and windows pinned to the HUD, " +
          'the game takes the mouse and keys) or interactive (the launcher and open windows, with the overlay cursor, taking the mouse and keys). ' +
          'game_state reads the mode now. For pictures with game_image (overlay: true); put the mode back afterwards. ' +
          "Keys played with game_input do not change the mode: F10 played into the game goes to the game. The player is asked before every call.",
        inputSchema: {
          mode: z.enum(['hidden', 'passive', 'interactive']).describe('The mode to set'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ mode }) => {
        try {
          return text(await host.setOverlayMode(who, mode));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_state',
      {
        title: 'Game state',
        description: 'Whether REDnode is linked to the game, what the game shows (a menu, photo mode, a scene, the main menu) and the overlay mode (passive, interactive, hidden). `gameWindow.windowed` is true when the game is in a window smaller than its screen, and `gameWindow.pointer` says whether the overlay cursor follows the Windows pointer ("follows") or raw mouse input ("raw"). `windowed` is about the overlay host (started with --window to show its pages as desktop windows), not the game.',
        annotations: READ,
      },
      async () => text(host.state()),
    );

    mcp.registerTool(
      'perf',
      {
        title: 'Performance',
        description: 'The game\'s frame rate and what the overlay costs per game frame, the host\'s memory and CPU, and each mod process\'s memory. Updated every second while the game runs.',
        annotations: READ,
      },
      async () => text(host.perf()),
    );

    if (host.soundTrace) {
      mcp.registerTool(
        'sound_trace',
        {
          title: 'Sound trace',
          description:
            "Reads the sound events the game posts to its audio engine (Wwise) for some seconds, with their names where REDbridge's list has them: " +
            'a voice line, a footstep, a weapon. Each one proves the game started that sound on a game object, not that it was heard (a lost audio device still posts), ' +
            'and a Wwise game object is not an entity id. Names and ids only: no sound is recorded. Start what should make the sound first (a scene, a play), or call this and then act within the window.',
          inputSchema: {
            seconds: z.number().min(1).max(45).optional().describe('How long to read, 1 to 45 seconds (10 by default; an MCP call that takes about a minute times out)'),
            match: z.string().max(80).optional().describe('Only events whose name (or #id) contains this, such as "judy" or "vo_"'),
          },
          annotations: READ,
        },
        async ({ seconds, match }) => {
          try {
            return text(await host.soundTrace(who, { seconds, match }));
          } catch (err) {
            return fail(err.message);
          }
        },
      );
    }

    mcp.registerTool(
      'gameapi_lookup',
      {
        title: 'Game API lookup',
        description:
          'Looks up Cyberpunk 2077 game types and functions, with the TypeScript signatures that `api` in the rednode package uses, and REDnode\'s notes. ' +
          'Give an exact type name (native, such as gameStatsSystem, or script, such as StatsSystem) for its full declaration, or part of a name to search.',
        inputSchema: {
          query: z.string().describe('A type or function name, or part of one'),
          member: z.string().optional().describe('With an exact type: only members whose name contains this'),
        },
        annotations: READ,
      },
      async ({ query, member }) => {
        try {
          return text(host.lookup(query, member));
        } catch (err) {
          return fail(`The game API types are not available: ${err.message}`);
        }
      },
    );

    mcp.registerTool(
      'window_text',
      {
        title: 'Window text',
        description: 'The text an overlay window shows, including inside UI kit components and the values of input fields. Use apps to find window ids.',
        inputSchema: { id: z.string().describe('The app id, or a mod window id such as "hello-mod~main"') },
        annotations: READ,
      },
      async ({ id }) => {
        const wc = host.webContentsOf(id);
        if (!wc) return fail(`No open window "${id}". Use apps to list them.`);
        try {
          return text(await wc.executeJavaScript(WINDOW_TEXT, true));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'window_places',
      {
        title: 'Window places',
        description:
          'Where each open overlay window is on the screen, front to back: its id (as window_text and window_image take), title, package, layer, whether it shows now and what hides it (space, solo mode, app key, game screen, passive mode, hidden mode), focus, and its box in reference pixels, in the game\'s pixels and as a share of the screen, to cut it out of game_image with overlay: true. ' +
          'Each page also lists what it draws inside its box: its rn-window panels (and the tab of the launcher) with their boxes, and drawn, the box round the shown ones. Crop by drawn: the own box of a page includes the margin round its window. Needs the game running.',
        inputSchema: {},
        annotations: READ,
      },
      async () => {
        try {
          return text(await host.windowPlaces());
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'window_controls',
      {
        title: 'Window controls',
        description:
          "The controls an overlay window shows now (buttons, switches, fields, tabs, list rows and anything clickable), through the UI kit's shadow roots: " +
          "each one's tag, text, box in the window's own pixels (as window_image's picture), and whether it is disabled, checked, or guarded (the test session box it needs: mods, code, saves, agent, or player for the player's alone). " +
          "REDnode's own windows answer only in a test session whose player ticked their box (look, or code for the Console). " +
          'Also the window size and the focused field. For window_input: click a control at its box centre, or by its text.',
        inputSchema: { id: z.string().describe('The app id, or a mod window id such as "hello-mod~main", as window_places gives it') },
        annotations: READ,
      },
      async ({ id }) => {
        try {
          return text(await host.windowControls(id, ctx));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    const target = z
      .object({
        x: z.number().optional().describe("A point in the window's own pixels (as window_image's picture), with y"),
        y: z.number().optional(),
        text: z.string().optional().describe("A shown control's visible text (exact first, then containing it, case ignored)"),
        exact: z.boolean().optional().describe('With text: only an exact match'),
        selector: z.string().optional().describe('A CSS selector, looked up inside open shadow roots too'),
        nth: z.number().int().min(0).optional().describe('Which match, from 0 (smallest control first for text)'),
        delta: z.number().optional().describe('With scroll only: the amount, as the step\'s own delta'),
        dy: z.number().optional().describe('With scroll only: the same as delta'),
      })
      .strict()
      .describe('A point { x, y }, a control by { text }, or { selector }');
    mcp.registerTool(
      'window_input',
      {
        title: 'Click and type in a window',
        description:
          'Sends input to an overlay window\'s page, in order, as the player\'s mouse and keyboard would: ' +
          '{ click: target, button?: "left"|"right"|"middle", double?: true }, { hover: target }, { scroll: target, delta?: -120 (negative scrolls down, positive up, 120 a wheel notch) }, ' +
          '{ drag: { from: target, to: target, steps?: 12 } }, { type: "text" } into the focused field, { key: "Enter"|"Tab"|"Esc"|"Backspace"|"Delete"|"Space"|"Up"|"Down"|"Left"|"Right"|"Home"|"End"|"PageUp"|"PageDown"|"F1".."F24"|one character }, ' +
          'each with ctrl, shift or alt (Ctrl+A: { key: "a", ctrl: true }), and { wait: ms }. A target is a point { x, y } in the window\'s own pixels (as window_image\'s picture and window_controls\' boxes), ' +
          'a control by its { text }, or a { selector }. It does not move the game\'s cursor or change the overlay\'s mode. ' +
          "Players' own packages take input at any time. REDnode's own windows and packages the player trusted take it only in a test session, by the boxes the player ticked in the Test session window: " +
          'look (the launcher, Mod Manager, Pins, Mod log, Task Manager, Tools Manager, and browsing in the Mod Editor, UI Workbench, API Docs and Save Manager), mods (switches, permissions, settings, spaces, ' +
          'pins, Get, Update and Remove), code (the Console, debuggers, Developer mode, End task, editing and running in the Mod Editor and UI Workbench, packages with admin), saves (load, save, delete in the Save Manager), ' +
          "agent (REDagent and other assistants, packages granted agent; the session may spend $2.00 of the player's key, counted by REDnode). Always refused in windows: REDnode's question windows " +
          '(Test session, Connect, Key request, Editor request), the MCP server and sign-ins, Keys, permissions for keys, mcp, agent and admin, which tools assistants have, debuggers on REDnode and on assistants, and clipboard keys ' +
          "(the Console, under code, runs as the player and can reach them: use it only for what the test needs). window_controls shows what each control needs. One window_input at a time per window. One action per step. " +
          'Answers what each step reached. Look with window_image afterwards. The player is asked before every call.',
        inputSchema: {
          id: z.string().describe('The app id, or a mod window id such as "hello-mod~main", as window_places gives it'),
          steps: z
            .array(
              z.object({
                click: target.optional(),
                hover: target.optional(),
                scroll: target.optional(),
                drag: z.object({ from: target, to: target, steps: z.number().int().min(2).max(60).optional() }).optional(),
                type: z.string().max(2000).optional(),
                key: z.string().optional(),
                wait: z.number().min(0).max(10000).optional(),
                button: z.enum(['left', 'right', 'middle']).optional(),
                double: z.boolean().optional(),
                delta: z.number().optional(),
                ctrl: z.boolean().optional(),
                shift: z.boolean().optional(),
                alt: z.boolean().optional(),
              }).strict(),
            )
            .min(1)
            .max(60)
            .describe('The input, in order'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ id, steps }) => {
        try {
          return text(await host.windowInput(who, id, steps, ctx));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'window_image',
      {
        title: 'Window image',
        description: 'A picture of an overlay window: its own pixels, as drawn before REDnode places it on the game. It does not show the game behind it, its place on screen, or the cursor.',
        inputSchema: { id: z.string().describe('The app id, or a mod window id such as "hello-mod~main"') },
        annotations: READ,
      },
      async ({ id }) => {
        const wc = host.webContentsOf(id);
        if (!wc) return fail(`No open window "${id}". Use apps to list them.`);
        try {
          const image = await wc.capturePage();
          if (image.isEmpty()) return fail('The window gave an empty picture.');
          return { content: [{ type: 'image', data: image.toPNG().toString('base64'), mimeType: 'image/png' }] };
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'window_console',
      {
        title: 'Window console',
        description:
          "What an overlay window's page logged with console.log, console.error and the like, and its uncaught errors: " +
          'the last 200 messages since the window opened, oldest first. (Node mods log to logs instead.)',
        inputSchema: {
          id: z.string().describe('The app id, or a mod window id such as "hello-mod~main"'),
          level: z.enum(['debug', 'info', 'warning', 'error']).optional().describe('Only this level and above'),
          limit: z.number().int().min(1).max(200).optional().describe('The newest this many. Default 50'),
        },
        annotations: READ,
      },
      async ({ id, level, limit }) => {
        const all = host.consoleOf(id);
        if (!all) return fail(`No open window "${id}". Use apps to list them.`);
        const order = ['debug', 'info', 'warning', 'error'];
        const min = level ? order.indexOf(level) : 0;
        const picked = all.filter((m) => order.indexOf(m.level) >= min).slice(-(limit ?? 50));
        if (!picked.length) return text(`No console messages from "${id}"${level ? ` at ${level} or above` : ''}.`);
        return text(
          picked
            .map((m) => {
              const where = m.source ? ` (${String(m.source).split('/').pop()}:${m.line})` : '';
              const d = new Date(m.time); // local time, as in the host log
              const time = `${d.toTimeString().slice(0, 8)}.${String(d.getMilliseconds()).padStart(3, '0')}`;
              return `${time} ${m.level}: ${m.message}${where}`;
            })
            .join('\n'),
        );
      },
    );

    mcp.registerTool(
      'game_image',
      {
        title: 'Game screen',
        description:
          "A picture of the game's screen now. By default the game alone, as it draws its frame; with overlay true, " +
          "REDnode's overlay windows and the cursor on top, as the player sees it. Scaled to at most maxWidth pixels wide. " +
          'HDR is converted to SDR, so its colors are approximate. Fails while the game is loading or minimized.',
        inputSchema: {
          overlay: z.boolean().optional().describe("Include REDnode's overlay windows and the cursor. Default false"),
          maxWidth: z.number().int().min(320).max(1920).optional().describe('Default 1280'),
        },
        annotations: READ,
      },
      async ({ overlay, maxWidth }) => {
        try {
          const c = await host.captureGame({ overlay, maxWidth: maxWidth ?? 1280 });
          return {
            content: [
              { type: 'image', data: c.image.toJPEG(85).toString('base64'), mimeType: 'image/jpeg' },
              {
                type: 'text',
                text: `${c.width} x ${c.height}, scaled from ${c.sourceWidth} x ${c.sourceHeight}; ${c.overlay ? 'with' : 'without'} the overlay${c.hdr ? '; HDR converted to SDR' : ''}.`,
              },
            ],
          };
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'api_read',
      {
        title: 'Read from the game',
        description:
          'Calls a game function that reads, as api_call does, without asking the player: one named like a read ' +
          '(starting with Get, Is, Has, Can or Find, but not one that also changes, such as GetOrCreate...), ' +
          'or any method of a TweakDB record (a gamedata..._Record from tweakdb or another call). Refuses the rest: use api_call for those. ' +
          'Game objects come back as {"$ref": n, "$type": "..."}. Functions with out parameters return {result, out}.',
        inputSchema: CALL_INPUT,
        annotations: READ,
      },
      async (input) => {
        const selfType = input.self !== undefined ? refTypes.get(input.self) : undefined;
        if (!isRead(input.fn, selfType)) {
          return fail(
            `${input.fn} does not look like a read: api_read runs functions starting with Get, Is, Has, Can or Find ` +
              '(but not one that also changes, such as GetOrCreate...) and the methods of TweakDB records. ' +
              'Use api_call, which asks the player first.',
          );
        }
        try {
          return text(await gameCall(input));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'api_call',
      {
        title: 'Call the game',
        description:
          'Calls a game function, as `api` in the rednode package does: a global function by name, a static function with class (script or native name), or a method with self. ' +
          'Arguments are checked against the game\'s types first. Game objects come back as {"$ref": n, "$type": "..."}. Functions with out parameters return {result, out}. ' +
          'This can change the player\'s game, so the player is asked before every call: use api_read for reads.',
        inputSchema: CALL_INPUT,
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async (input) => {
        try {
          return text(await gameCall(input));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'api_get',
      {
        title: 'Read a property',
        description: 'Reads a property of a game object by its reference number.',
        inputSchema: {
          self: z.number().int().describe('The object reference number ($ref)'),
          prop: z.string().describe('The property name'),
        },
        annotations: READ,
      },
      async ({ self, prop }) => {
        try {
          const r = await host.call('rtti.get', { self: { $ref: self }, prop });
          noteRefs(r);
          return text(r);
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'tweakdb',
      {
        title: 'TweakDB',
        description:
          "Reads TweakDB, the game's tuning database, from the running game. op 'get': a flat's type and value " +
          "(path such as 'Items.Preset_Lexington_Default.magazineCapacity'). op 'record': the record as a game " +
          "object reference, to read its methods with api_read (path such as 'Items.money'). op 'records': the ids " +
          "of every record of a type (type such as 'Vehicle' or 'gamedataVehicle_Record'). Ids are hashes shown as " +
          '"0x..."; the game keeps no names. Record types and their methods are in gameapi_lookup.',
        inputSchema: {
          op: z.enum(['get', 'record', 'records']),
          path: z.string().optional().describe("A record or flat path, or an id as '0x...' (get, record)"),
          type: z.string().optional().describe('A record type (records)'),
          limit: z.number().int().min(1).max(5000).optional().describe('records: the most ids to list. Default 500'),
        },
        annotations: READ,
      },
      async ({ op, path, type, limit }) => {
        try {
          if (op === 'records') {
            const r = await host.call('tweakdb.records', { type });
            const max = limit ?? 500;
            return text({ type: r.type, count: r.ids.length, ids: r.ids.slice(0, max), more: Math.max(0, r.ids.length - max) });
          }
          const r = await host.call(op === 'get' ? 'tweakdb.get' : 'tweakdb.record', { path });
          noteRefs(r);
          return text(r ?? `TweakDB has no ${op === 'get' ? 'flat' : 'record'} "${path}"`);
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'archives_reload',
      {
        title: 'Swap archives',
        description:
          'Swaps archives into the running game, so a changed mesh, material or texture is used without a restart. ' +
          'Each file is a full path to an .archive (or an ArchiveXL .xl or .yaml), which replaces the mounted archive ' +
          'of the same name or is added to archive/pc/mod, or the name of an archive already in archive/pc/mod, ' +
          'reloaded as it is. Needs a loaded save. Afterwards everything that uses a swapped file ' +
          'shows the new version: the clothing V wears and the inventory\'s preview of V apply their appearance again, REDnode\'s spawns are spawned again (new ids), ' +
          'and the game\'s entities within 30 m of V switch appearance and back (refresh: false skips all of it). Entities farther ' +
          'away load the new version when the game builds them again. An archive with the game\'s sound paks ' +
          '(.opuspak, .opusinfo) is swapped with the game paused and its sound index loaded again; a sound that just played ' +
          'may keep its old version until the game loads it again (for a weapon, equip it again). A broken archive can crash the game. ' +
          'The player is asked before every call.',
        inputSchema: {
          files: z.array(z.string()).min(1).describe('Full paths, or names of archives in archive/pc/mod'),
          refresh: z.boolean().optional().describe('Refresh what uses the swapped files (what V wears, spawns, entities near V). Default true'),
          preview: z.boolean().optional().describe("With the refresh, also refresh the inventory's preview of V. Default true"),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ files, refresh, preview }) => {
        try {
          return text(await host.reloadArchives(files, refresh, preview));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // ---------- the world near V, and spawning (H2c-b) ----------

    const POINT = z.object({ x: z.number(), y: z.number(), z: z.number() });

    mcp.registerTool(
      'world_near',
      {
        title: 'Entities near V',
        description:
          'Lists the entities near V, nearest first: their game class, id, distance in metres and appearance. With files, each one\'s files ' +
          '(template and component resources, as path hashes); with uses, only the entities that use one of those files (depot paths or hashes), ' +
          'such as the meshes of an archive about to be swapped. The game objects come back as references for api_read.',
        inputSchema: {
          radius: z.number().positive().max(200).optional().describe('Metres from V. Default 15'),
          files: z.boolean().optional(),
          uses: z.array(z.string()).optional().describe('Depot paths or path hashes'),
        },
        annotations: READ,
      },
      async ({ radius, files, uses }) => {
        try {
          return text(await host.call('world.near', { radius: radius ?? 15, files: !!files, ...(uses ? { hashes: uses } : {}) }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // ---------- N2c (#24): the world node registry's reads, and hiding and outlining, which ask first ----------

    // A node trimmed for an assistant: the fields that say what and where it is.
    const nodeBrief = (n) =>
      n && {
        id: n.id,
        kind: n.kind,
        sector: n.sector,
        nodeId: n.nodeId,
        resource: n.resource,
        appearance: n.appearance,
        position: n.position,
        bounds: n.bounds,
        boundsFrom: n.boundsFrom,
        streamed: n.streamed,
        visible: n.visible,
        hidden: n.hidden,
        ...(n.entity ? { entity: n.entity } : {}),
        ...(n.distance !== undefined ? { distance: n.distance } : {}),
        ...(n.holdsHit !== undefined ? { holdsHit: n.holdsHit } : {}),
        ...(n.fromHit ? { fromHit: true } : {}),
      };
    const nodesReady = async () => host.nodes('nodes.start', {});
    const NODE_NOTE = 'The world node registry starts at the first call and knows the sectors that load after it (a save load or a fast travel fills it).';

    mcp.registerTool(
      'world_pick',
      {
        title: 'Pick world nodes along the camera',
        description:
          'The world\'s nodes along the camera\'s view (or any ray), nearest first: buildings, props, decals, lights, each with its sector, node id ' +
          '("0x<sector>:<entry>"), class, resource and box, and physicsHit: where the collision line hit and what (an entity with its id, a node, ' +
          'or a sector\'s shared collision). ' + NODE_NOTE + ' Read only.',
        inputSchema: {
          from: z.array(z.number()).length(3).optional().describe('Where the ray starts [x,y,z]; default the camera'),
          dir: z.array(z.number()).length(3).optional().describe('Which way it goes; default where the camera looks'),
          max: z.number().positive().max(500).optional().describe('Metres; default 50'),
          limit: z.number().int().positive().max(100).optional().describe('How many nodes; default 10'),
          kinds: z.array(z.string()).optional().describe('Only these node classes'),
          exclude: z.array(z.string()).optional().describe('Leave these node classes out, such as ["worldStaticDecalNode"]'),
          groups: z.array(z.string()).optional().describe('Collision groups for the line; default Static, Dynamic, Vehicle, AI, Ragdoll'),
        },
        annotations: READ,
      },
      async ({ from, dir, max, limit, kinds, exclude, groups }) => {
        try {
          await nodesReady();
          const r = await host.nodes('nodes.pick', {
            ...(from ? { from } : {}),
            ...(dir ? { dir } : {}),
            max: max ?? 50,
            limit: limit ?? 10,
            ...(kinds ? { kinds } : {}),
            ...(exclude ? { exclude } : {}),
            ...(groups ? { groups } : {}),
          });
          return text({ hits: r.hits.map(nodeBrief), found: r.found, physicsHit: r.physicsHit, ms: r.ms, waitMs: r.waitMs });
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_nodes',
      {
        title: 'World nodes around a point',
        description:
          'The world\'s nodes whose box comes within a radius of a point (default the camera), nearest first, each with its node id, class, ' +
          'resource, box and distance. kinds_only true answers the node classes the registry has recorded, with counts, instead. ' + NODE_NOTE + ' Read only.',
        inputSchema: {
          at: z.array(z.number()).length(3).optional().describe('The point [x,y,z]; default the camera'),
          radius: z.number().positive().max(1000).optional().describe('Metres; default 30'),
          limit: z.number().int().positive().max(200).optional().describe('How many; default 30'),
          kinds: z.array(z.string()).optional().describe('Only these node classes'),
          exclude: z.array(z.string()).optional().describe('Leave these node classes out'),
          kinds_only: z.boolean().optional().describe('Answer the recorded node classes with counts instead'),
        },
        annotations: READ,
      },
      async ({ at, radius, limit, kinds, exclude, kinds_only }) => {
        try {
          await nodesReady();
          if (kinds_only) return text(await host.nodes('nodes.kinds', {}));
          const r = await host.nodes('nodes.near', {
            ...(at ? { at } : {}),
            radius: radius ?? 30,
            limit: limit ?? 30,
            ...(kinds ? { kinds } : {}),
            ...(exclude ? { exclude } : {}),
          });
          return text({ nodes: r.nodes.map(nodeBrief), found: r.found, at: r.at, ms: r.ms, waitMs: r.waitMs });
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_node',
      {
        title: 'A world node by id or reference',
        description:
          'One world node by its node id ("0x<sector>:<entry>", from world_pick or world_nodes), by a node reference as quest files and ' +
          'EDGEbuilder give it ("#q001_door_v_flat", "$/03_night_city/..."), or by its global id hash. Answers the matching nodes in full. ' + NODE_NOTE + ' Read only.',
        inputSchema: { text: z.string().describe('A node id, a node reference or a hash') },
        annotations: READ,
      },
      async ({ text: what }) => {
        try {
          await nodesReady();
          return text(await host.nodes('nodes.lookup', { text: what }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_set_visible',
      {
        title: 'Hide or show a world node',
        description:
          'Hides one of the game\'s own world objects for the session, or shows it again: a node id ("0x<sector>:<entry>") or an entity ' +
          '("entity:<id hash>"). A hidden node that streams out and back in is hidden again. What an assistant hides stays hidden until it is ' +
          'shown again or the game restarts. The player is asked before every call.',
        inputSchema: {
          id: z.string().describe('A node id or "entity:<id hash>"'),
          visible: z.boolean().describe('false hides it, true shows it again'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ id, visible }) => {
        try {
          await nodesReady();
          return text(await host.nodes('nodes.visible', { id, visible }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_highlight',
      {
        title: 'Outline a world node',
        description:
          'Outlines one of the game\'s own world objects with the game\'s highlight, or takes it off: a node id ("0x<sector>:<entry>") or an ' +
          'entity ("entity:<id hash>"). outline and fill are colour indexes (1 to 7). The player is asked before every call.',
        inputSchema: {
          id: z.string().describe('A node id or "entity:<id hash>"'),
          on: z.boolean().optional().describe('false takes the outline off; default true'),
          outline: z.number().int().min(0).max(7).optional().describe('Default 1'),
          fill: z.number().int().min(0).max(7).optional(),
          seeThrough: z.boolean().optional().describe('Seen through walls'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ id, on, outline, fill, seeThrough }) => {
        try {
          await nodesReady();
          return text(await host.nodes('nodes.highlight', { id, on: on !== false, outline: outline ?? 1, ...(fill !== undefined ? { fill } : {}), ...(seeThrough ? { seeThrough } : {}) }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // #62: a body's live pose.
    mcp.registerTool(
      'world_bones',
      {
        title: 'Bones of an entity',
        description:
          'Reads the live pose of an entity\'s skeleton: every bone of its animated object (a person\'s body, face and muscle and twist helpers; ' +
          'its root, face_rig and deformations components share the object, read once, the others answer sameAs), each with its name, parent, ' +
          'rig and transform as t [x,y,z], r [x,y,z,w], s [x,y,z]. space "model" is the live pose relative to the animated root, as the game holds ' +
          'it; "local" (the default) is relative to the parent; "both" gives both. bind adds each bone\'s rig bind pose. Also the level of detail. ' +
          'Read only. The id comes from world_spawned, world_spawn or world_near. It holds the game thread while it reads: about 0.2 s a call ' +
          'on 0.106 whatever bones are asked for (less from 0.107.0, which keeps the memory checks of the last second; the answer\'s checks say ' +
          'how many ran), so read once rather than polling it in a loop.',
        inputSchema: {
          id: z.string().describe('The entity id hash'),
          components: z.array(z.string()).optional().describe('Only these animated components, by name'),
          bones: z.array(z.string()).optional().describe('Only these bones, by name'),
          space: z.enum(['local', 'model', 'both']).optional(),
          bind: z.boolean().optional().describe('Also each bone\'s bind pose from its rig'),
        },
        annotations: READ,
      },
      async ({ id, components, bones, space, bind }) => {
        try {
          const r = await host.call('world.bones', { id, ...(components ? { components } : {}), ...(bones ? { bones } : {}), space: space ?? 'local', ...(bind ? { bind: true } : {}) });
          return text(JSON.stringify({ ...r, at: new Date().toISOString() }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // #46: the weather, as a quest's weather node sets it.
    mcp.registerTool(
      'world_weather',
      {
        title: 'The weather',
        description:
          'The weather now: its state (such as 24h_weather_rain), whether something holds it (the game\'s own weather cycle waits then), ' +
          'who set it (a quest, REDnode, or the cycle, RuntimeSystemWeather), and every state the world has. V must be in the world.',
        inputSchema: {},
        annotations: READ,
      },
      async () => {
        try {
          return text(await host.weather('weather.state', {}));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_weather_set',
      {
        title: 'Set the weather',
        description:
          'Sets the weather to a state world_weather lists (or a WeatherPresets record, such as WeatherPresets.Rain) and holds it, as a quest does, ' +
          'blending over blend seconds (default 5); reset: true gives it back instead: a blend back to the weather from before REDnode held it, then the game\'s own cycle.A save loaded later brings its own weather. ' +
          'The player is asked before every call.',
        inputSchema: {
          state: z.string().optional().describe('A weather state, such as 24h_weather_rain, or a WeatherPresets record'),
          blend: z.number().min(0).max(600).optional().describe('Seconds the change takes. Default 5'),
          reset: z.boolean().optional().describe('Give the weather back: a blend back to the weather from before, then the game\'s cycle'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ state, blend, reset }) => {
        try {
          if (reset) return text(await host.weather('weather.reset', {}));
          if (!state) return fail('world_weather_set needs a state, or reset: true');
          let name = state.trim();
          if (name.startsWith('WeatherPresets.')) {
            const flat = await host.call('tweakdb.get', { path: `${name}.name` }).catch(() => null);
            const value = flat && typeof flat === 'object' && 'value' in flat ? flat.value : flat;
            if (typeof value !== 'string' || !value || value === 'None') return fail(`No weather preset ${name}`);
            name = value;
          }
          return text(await host.weather('weather.set', { state: name, blend }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_spawned',
      {
        title: 'What REDnode spawned',
        description: 'Lists the entities REDnode packages and assistants spawned that are still listed: their package ("mcp" for assistants), id and, for assistants, the scene.',
        inputSchema: {},
        annotations: READ,
      },
      async () => text(host.worldSpawned()),
    );

    mcp.registerTool(
      'world_spawn',
      {
        title: 'Spawn in the world',
        description:
          'Spawns one entity: a mesh (a prop on its own), an entity template (.ent) or a TweakDB record (a Character.* record is a person, who stands ' +
          'where placed and stays friendly to V). Without a position it stands 3 m in front of V, facing V. It stays until world_remove, a save load, ' +
          'or the game closes; after an archive swap that changes a file it uses, it is spawned again (a new id). The player is asked before every call.',
        inputSchema: {
          mesh: z.string().optional().describe('A .mesh depot path'),
          meshAppearance: z.string().optional().describe('The mesh appearance, default "default"'),
          template: z.string().optional().describe('An .ent depot path. Not a vehicle\'s: a car\'s .ent alone crashed the game, so a vehicle is spawned by its Vehicle.* record'),
          record: z.string().optional().describe('A TweakDB record, such as Character.CitizenRichFemale'),
          appearance: z.string().optional().describe('The entity appearance'),
          position: POINT.optional(),
          alwaysSpawned: z.boolean().optional().describe('Ask the game to keep it spawned wherever V is, for objects far from V'),
          ground: z.boolean().optional().describe('Put it on the ground under the position (a line cast 0.6 m up to 3 m down); on by default for a person, who plays workspots from where they were spawned. false keeps the position exactly'),
          workspot: z.string().optional().describe('For a person: a .workspot depot path they carry, played with world_animate (no hold command then)'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async (input) => {
        try {
          return text(await host.worldSpawn(input));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_animate',
      {
        title: 'Play a workspot on a spawned person',
        description:
          'Plays, stops or reads a workspot (a pose or loop from the game\'s own .workspot files) on a person an assistant spawned with world_spawn. ' +
          'action "play" plays the workspot the person carries; with another workspot, the person is spawned again in the same place carrying it ' +
          '(a new id). "stop" ends it, "state" reads it. Gameplay workspots (base\\workspots\\common\\...) loop by themselves; a quest\'s plays ' +
          'once, briefly, after a T pose. The player is asked before every call.',
        inputSchema: {
          id: z.string().describe('The id world_spawn answered'),
          action: z.enum(['play', 'stop', 'state']).optional().describe('Default play'),
          workspot: z.string().optional().describe('A .workspot depot path, for play'),
          at: z.enum(['here', 'workspot']).optional().describe('Where to play: where the person stands (default) or at the workspot\'s own place'),
          entry: z.string().optional().describe('An animation in the workspot to jump to, by name'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async (input) => {
        try {
          return text(await host.worldAnimate(input));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_remove',
      {
        title: 'Remove a spawn',
        description: 'Removes an entity an assistant spawned with world_spawn or world_load, by the id it answered. The player is asked before every call.',
        inputSchema: { id: z.string() },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ id }) => {
        try {
          return text({ removed: await host.worldRemove(id) });
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_load',
      {
        title: 'Load a scene',
        description:
          'Loads an EDGEbuilder scene file (.scene.json, a full path) into the running game: its meshes, entities and npc objects (lights are not spawned yet). ' +
          'People stand where placed and stay friendly to V. Loading a scene of the same name again replaces it; unload removes it. ' +
          'kinds loads only objects of those kinds (a baked scene\'s people: ["npc"]); skip leaves out objects by their id in the scene. ' +
          'A format 3 scene\'s remove edits hide the game\'s own objects through the world node registry (removed: hidden now; pending: hidden when their area loads); unload shows them again. The player is asked before every call.',
        inputSchema: {
          file: z.string().optional().describe('The scene file, a full path. Not needed for unload'),
          name: z.string().optional().describe('The scene name; default the file\'s own'),
          kinds: z.array(z.enum(['mesh', 'entity', 'npc', 'light'])).optional().describe('Only objects of these kinds; default every kind'),
          skip: z.array(z.string()).optional().describe('Objects to leave out, by their id in the scene'),
          unload: z.boolean().optional().describe('Remove the scene of this name instead'),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ file, name, kinds, skip, unload }) => {
        try {
          if (unload) {
            if (!name) return fail('Give the name of the scene to unload');
            return text(await host.worldUnload(name));
          }
          if (!file) return fail('Give the scene file');
          return text(await host.worldLoad(file, name, { kinds, skip }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // ---------- world pins (#43): drawn by the overlay only, so they ask nothing ----------

    const PIN_STYLE = z
      .object({
        color: z.string().optional().describe('A colour such as "#ff4fd8"; default the HUD\'s cyan'),
        font: z.string().optional().describe('A font family name'),
        titleSize: z.number().optional().describe('Pixels, 10 to 48; default 18'),
        textSize: z.number().optional().describe('Pixels, 8 to 36; default 14'),
        pinHeight: z.number().optional().describe('The post\'s height in metres; default 3'),
        scale: z.enum(['fit', 'world', 'screen']).optional().describe('fit (default): shrinks with distance, then stays, dimmed behind walls; world: real size, hidden behind walls; screen: the same size anywhere, seen through walls'),
        minScreenSize: z.number().optional().describe('For fit: the smallest it gets, 0.1 to 1 of its full size; default 0.45'),
      })
      .optional();

    mcp.registerTool(
      'world_pin',
      {
        title: 'Drop a pin in the world',
        description:
          'Drops a pin: a glowing post with a label (a title, an optional line of text and the distance) drawn by REDnode\'s overlay, seen from any distance ' +
          'and, out of view, held at the screen\'s edge with an arrow. It changes nothing in the game. At a place, or following an entity by its id ' +
          '(such as one world_spawn or world_near answered). It stays until world_unpin or the game session ends. Answers the pin\'s id.',
        inputSchema: {
          at: POINT.optional().describe('Where the post stands, in world metres'),
          entity: z.string().optional().describe('An entity id hash to follow, instead of or as well as at'),
          title: z.string().max(80),
          text: z.string().max(160).optional(),
          style: PIN_STYLE,
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async ({ at, entity, title, text: line, style }) => {
        try {
          if (!at && !entity) return fail('Give at (a place) or entity (an id to follow)');
          const id = host.pins.add(null, { at: entity ? { hash: entity, ...(at ?? {}) } : at, title, text: line, style });
          return text({ id });
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_unpin',
      {
        title: 'Remove a pin',
        description: 'Removes a pin an assistant dropped with world_pin, by its id, or every such pin with all. Pins of mods are theirs to remove.',
        inputSchema: { id: z.number().int().optional(), all: z.boolean().optional() },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async ({ id, all }) => {
        try {
          const mine = host.pins.list(null).filter((p) => p.owner === null);
          if (all) {
            for (const p of mine) host.pins.remove(null, p.id);
            return text({ removed: mine.length });
          }
          if (id === undefined) return fail('Give the pin\'s id, or all');
          const pin = host.pins.list(null).find((p) => p.id === id);
          if (!pin) return text({ removed: false });
          if (pin.owner !== null) return fail(`Pin ${id} belongs to the mod ${pin.owner}`);
          return text({ removed: host.pins.remove(null, id) });
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_pins',
      {
        title: 'World pins',
        description: 'Lists every pin in the world: its id, the mod that dropped it (null for assistants), its place or the entity it follows, its label, style and distance from the camera in metres.',
        inputSchema: {},
        annotations: READ,
      },
      async () => text(host.pins.list(null)),
    );

    // ---------- quest facts, the journal and moving V (Q-A, asked for by EDGEquest) ----------

    // Runs game calls with the references they hand out let go after.
    async function withRefs(fn) {
      const refs = [];
      const call = async (params) => {
        const r = await host.call('rtti.call', { args: [], ...params });
        if (r && typeof r === 'object' && typeof r.$ref === 'number') refs.push(r.$ref);
        return r;
      };
      try {
        return await fn(call);
      } finally {
        if (refs.length) host.call('rtti.release', { refs }).catch(() => {});
      }
    }
    const system = (call, getter) => call({ class: 'GameInstance', fn: getter, args: [{}] });
    const JOURNAL_KINDS = {
      quest: 'gameJournalQuest',
      phase: 'gameJournalQuestPhase',
      objective: 'gameJournalQuestObjective',
      subobjective: 'gameJournalQuestSubObjective',
      mappin: 'gameJournalQuestMapPin',
    };
    const kindOf = (kind) => JOURNAL_KINDS[kind ?? 'objective'] ?? kind;
    const KIND_INPUT = z.string().optional().describe('quest, phase, objective (default), subobjective, mappin, or the game\'s class name');

    mcp.registerTool(
      'game_facts',
      {
        title: 'Read quest facts',
        description: 'Reads the game\'s quest facts by name (an unset fact reads 0). Needs a loaded save.',
        inputSchema: { names: z.array(z.string()).min(1).describe('Fact names') },
        annotations: READ,
      },
      async ({ names }) => {
        try {
          return text(
            await withRefs(async (call) => {
              const qs = await system(call, 'GetQuestsSystem');
              if (!qs) throw new Error('No quests system: load a save first');
              const values = await Promise.all(names.map((n) => call({ self: { $ref: qs.$ref }, fn: 'GetFact', args: [n] })));
              return Object.fromEntries(names.map((n, i) => [n, values[i]]));
            }),
          );
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_facts_set',
      {
        title: 'Set quest facts',
        description: 'Sets the game\'s quest facts. This changes the player\'s save, so the player is asked before every call.',
        inputSchema: { facts: z.record(z.string(), z.number().int()).describe('Fact names and their new values') },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ facts }) => {
        try {
          return text(
            await withRefs(async (call) => {
              const qs = await system(call, 'GetQuestsSystem');
              if (!qs) throw new Error('No quests system: load a save first');
              for (const [name, value] of Object.entries(facts)) await call({ self: { $ref: qs.$ref }, fn: 'SetFact', args: [name, value] });
              const now = await Promise.all(Object.keys(facts).map((n) => call({ self: { $ref: qs.$ref }, fn: 'GetFact', args: [n] })));
              return Object.fromEntries(Object.keys(facts).map((n, i) => [n, now[i]]));
            }),
          );
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_journal',
      {
        title: 'Read the journal',
        description:
          'Reads journal entries by path: each one\'s state (Inactive, Active, Succeeded, Failed) and whether it is tracked, or null when the path is not in the journal. ' +
          'With no paths, answers the tracked entry and its path (built from its parents\' ids; unverified for every kind). Needs a loaded save.',
        inputSchema: { paths: z.array(z.string()).optional().describe('Journal paths'), kind: KIND_INPUT },
        annotations: READ,
      },
      async ({ paths, kind }) => {
        try {
          return text(
            await withRefs(async (call) => {
              const j = await system(call, 'GetJournalManager');
              if (!j) throw new Error('No journal: load a save first');
              const on = (fn, args) => call({ self: { $ref: j.$ref }, fn, args });
              if (!paths?.length) {
                const tracked = await on('GetTrackedEntry', []);
                if (!tracked) return { tracked: null };
                const ids = [];
                for (let e = tracked; e && ids.length < 12; e = await on('GetParentEntry', [{ $ref: e.$ref }])) {
                  const id = await call({ self: { $ref: e.$ref }, fn: 'GetId' });
                  if (id) ids.unshift(id);
                }
                return { tracked: { path: ids.join('/'), state: await on('GetEntryState', [{ $ref: tracked.$ref }]) } };
              }
              const out = {};
              for (const path of paths) {
                const e = await on('GetEntryByString', [path, kindOf(kind)]);
                out[path] = e
                  ? { state: await on('GetEntryState', [{ $ref: e.$ref }]), tracked: await on('IsEntryTracked', [{ $ref: e.$ref }]) }
                  : null;
              }
              return out;
            }),
          );
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_journal_set',
      {
        title: 'Change a journal entry',
        description: 'Changes a journal entry\'s state (with the game\'s notification), or tracks it. This changes the player\'s save, so the player is asked before every call.',
        inputSchema: {
          path: z.string().describe('The journal path'),
          state: z.enum(['Inactive', 'Active', 'Succeeded', 'Failed']).optional().describe('The new state'),
          track: z.boolean().optional().describe('Track the entry'),
          kind: KIND_INPUT,
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ path, state, track, kind }) => {
        try {
          return text(
            await withRefs(async (call) => {
              const j = await system(call, 'GetJournalManager');
              if (!j) throw new Error('No journal: load a save first');
              const on = (fn, args) => call({ self: { $ref: j.$ref }, fn, args });
              const done = {};
              if (state) done.changed = await on('ChangeEntryState', [path, kindOf(kind), state, 'Notify']);
              if (track) {
                const e = await on('GetEntryByString', [path, kindOf(kind)]);
                if (e) await on('TrackEntry', [{ $ref: e.$ref }]);
                done.tracked = !!e;
              }
              return done;
            }),
          );
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'world_place',
      {
        title: 'Find a place by name',
        description:
          'Where a place is, by its world node reference ("#name" as quest files give it, "$/…", or its hash as a string) or by a journal ' +
          'entry\'s path (such as "points_of_interest/safehouses/judys_apartment"): position, yaw when the game knows it, and whether its node ' +
          'is streamed in (loaded) or the place came from the world\'s cooked map pins (from). Null when neither knows it. Map pins need REDbridge. Read only.',
        inputSchema: {
          nodeRef: z.string().optional().describe('A node reference'),
          journal: z.string().optional().describe("Or a journal entry's path"),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async ({ nodeRef, journal }) => {
        try {
          return text(await host.findPlace({ nodeRef, journal }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_teleport',
      {
        title: 'Move V',
        description:
          'Moves V to a position (yaw in degrees), to a world node by its reference ("#name" as quest files give it, "$/…", or its hash as a string), ' +
          'or to a journal entry\'s map pin by its path (such as "points_of_interest/safehouses/judys_apartment"), found even when far away ' +
          '(world_place finds the place without moving V). The player is asked before every call.',
        inputSchema: {
          x: z.number().optional(),
          y: z.number().optional(),
          z: z.number().optional(),
          yaw: z.number().optional(),
          nodeRef: z.string().optional().describe('A node reference instead of a position'),
          journal: z.string().optional().describe("A journal entry's path, to go to its map pin"),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ x, y, z: zz, yaw, nodeRef, journal }) => {
        try {
          if (journal) return text(await host.teleportToPlace({ journal }));
          if (!nodeRef && [x, y, zz].some((v) => typeof v !== 'number')) return fail('Give x, y and z, nodeRef or journal');
          return text(
            await withRefs(async (call) => {
              const facility = await system(call, 'GetTeleportationFacility');
              const player = await call({ fn: 'GetPlayer', args: [{}] });
              if (!facility || !player) throw new Error('No player: load a save first');
              if (nodeRef) await call({ self: { $ref: facility.$ref }, fn: 'TeleportToNode', args: [{ $ref: player.$ref }, nodeRef] });
              else
                await call({
                  self: { $ref: facility.$ref },
                  fn: 'Teleport',
                  args: [{ $ref: player.$ref }, { X: x, Y: y, Z: zz, W: 1 }, { Roll: 0, Pitch: 0, Yaw: yaw ?? 0 }],
                });
              return { moved: true };
            }),
          );
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_saves',
      {
        title: "The game's saves",
        description:
          "The player's saves in the game's own order, newest first: index (what game_load takes), name (such as ManualSave-3), type, " +
          'time, location and tracked quest in the game\'s language, level, play time in seconds, life path, body (wa or ma), difficulty, ' +
          'game version, modded, and V\'s position. Works at the main menu and in a game. Read only.',
        inputSchema: {
          limit: z.number().int().positive().optional().describe('How many, from the newest (20 when left out)'),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async ({ limit }) => {
        try {
          return text(await host.listSaves({ limit: limit ?? 20 }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    mcp.registerTool(
      'game_load',
      {
        title: 'Load a save',
        description:
          'Loads one of the player\'s saves, by its name (such as "ManualSave-3", from game_saves) or its index, or the last save with ' +
          'last: true (the game\'s Continue at the main menu, its quick load in a game). Works from the main menu and from a game; the game ' +
          'the player is in is left, and anything not saved is lost. Waits until V is in the world (up to timeout seconds, 120 by default) ' +
          'and answers how long it took, unless wait is false. The player is asked before every call.',
        inputSchema: {
          save: z.union([z.string(), z.number().int().nonnegative()]).optional().describe('A save\'s name, or its index from game_saves'),
          last: z.boolean().optional().describe('Load the last save instead'),
          wait: z.boolean().optional().describe('Wait until V is in the world (true by default)'),
          timeout: z.number().positive().optional().describe('Seconds to wait, 5 to 600 (120 by default)'),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ save, last, wait, timeout }) => {
        try {
          return text(await host.loadSave({ save, last, wait, timeout }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // ---------- packages' tools (SV3) ----------

    // Calls a package function for this assistant, logs it, and answers as a tool. An attached
    // server's tool (E1) answers as MCP already, and its answer is passed on as it is.
    const runModTool = async (pkg, fn, input) => {
      try {
        const r = await host.callModTool(who, pkg, fn, input ?? {});
        return r?.[MCP_RESULT] ?? text(r);
      } catch (err) {
        return fail(err.message);
      }
    };
    const from = (t) =>
      t.attached ? `From ${t.pkgName}, run by REDnode.` : `From the ${t.pkgName} mod, described by its author.`;

    if (host.modTools) {
      for (const t of host.modTools(who)) {
        registerTool(
          modToolName(t.pkg, t.fn.name),
          {
            title: `${t.pkgName}: ${t.fn.name}`,
            description: `${t.fn.description || `${t.fn.name}, from ${t.pkgName}.`} (${from(t)}${t.fn.readonly ? ' It only reads.' : ' The player is asked before every call.'})`,
            inputSchema: toolInput(t.fn),
            annotations: t.fn.readonly ? READ : { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
            ...(t.fn.readonly ? {} : { _meta: ASK_FIRST }),
          },
          async (input) => runModTool(t.pkg, t.fn.name, input),
        );
      }

      mcp.registerTool(
        'mod_services',
        {
          title: 'Mods\' tools',
          description:
            'Every running mod that offers tools to assistants: each tool\'s package, function, description, parameters (JSON Schema), and whether it only reads. ' +
            'Includes mods started after your tool list was read; call those with mod_read or mod_call.',
          annotations: READ,
        },
        async () =>
          text(
            host.modTools(who).map((t) => ({
              tool: modToolName(t.pkg, t.fn.name),
              package: t.pkg,
              function: t.fn.name,
              description: t.fn.description,
              readonly: t.fn.readonly,
              params: t.fn.params.map((p) => ({ name: p.name, type: p.type, optional: p.optional, description: p.description, schema: p.schema })),
              returns: t.fn.returns?.type ?? null,
            })),
          ),
      );

      const MOD_CALL_INPUT = {
        package: z.string().describe('The package id, as mod_services lists it'),
        function: z.string().describe('The function name'),
        args: z.record(z.string(), z.unknown()).optional().describe('The arguments by parameter name'),
      };
      const findTool = (pkg, fn) => host.modTools(who).find((t) => t.pkg === pkg && t.fn.name === fn);

      mcp.registerTool(
        'mod_read',
        {
          title: 'Call a mod\'s read tool',
          description: 'Calls a mod\'s tool that only reads (readonly in mod_services), by package and function, without asking the player. Refuses tools that change something: use mod_call for those.',
          inputSchema: MOD_CALL_INPUT,
          annotations: READ,
        },
        async ({ package: pkg, function: fn, args }) => {
          const t = findTool(pkg, fn);
          if (!t) return fail(`${pkg} offers no tool "${fn}" now: see mod_services`);
          if (!t.fn.readonly) return fail(`${fn} can change the game, so mod_read refuses it: use mod_call, which asks the player`);
          return runModTool(pkg, fn, args);
        },
      );

      mcp.registerTool(
        'mod_call',
        {
          title: 'Call a mod\'s tool',
          description: 'Calls any mod\'s tool by package and function, such as one started after your tool list was read. The player is asked before every call.',
          inputSchema: MOD_CALL_INPUT,
          annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          _meta: ASK_FIRST,
        },
        async ({ package: pkg, function: fn, args }) => {
          if (!findTool(pkg, fn)) return fail(`${pkg} offers no tool "${fn}" now: see mod_services`);
          return runModTool(pkg, fn, args);
        },
      );
    }

    // ---------- input to the game (#57 step 3, docs/game-tests.md) ----------

    mcp.registerTool(
      'game_input',
      {
        title: 'Press keys and move the mouse in the game',
        description:
          "Plays keys, mouse moves, clicks and the wheel into the game, as the player's own keyboard and mouse would, whether the game is in front or not. " +
          'Steps run one after another, at most 60 seconds in all: { key: "W", hold: 2000 } holds a key for 2 s; { key: "Space" } presses it; ' +
          '{ wait: 500 }; { mouse: { dx: 400, dy: 0, over: 300 } } turns the view by that much over 300 ms; { click: "left" }; { wheel: -1 }. ' +
          '{ point: { x: 960, y: 540 } } puts the game\'s menu cursor (maps, menus, the inventory) at that place, in the pixels of a full-size game_image, ' +
          'without moving the player\'s own pointer: then { click: "left" } clicks there. The point stays after the play, for a game_image of the hover, ' +
          'until { point: false }, the test session ends or the player moves the mouse at the game (REDnode 0.107.0). ' +
          'For two at once, put one down and later up: [{ key: "Shift", down: true }, { key: "W", hold: 2000 }, { key: "Shift", up: true }]. ' +
          "Keys left down are let up at the end. The keys do what the player's own bindings say: W, A, S, D walk, Space jumps, M opens the map and Esc the pause menu unless they changed them. " +
          'Answers when the play has ended: whether all of it was played, and why not. It says nothing about what happened in the game: look with game_image, game_state or api_read. ' +
          'The player stops a play by opening F10. The player is asked before every call.',
        inputSchema: {
          steps: z
            .array(
              z
                .object({
                  key: z.string().optional().describe('A key: a letter, a digit, F1 to F24, Space, Enter, Esc, Tab, Backspace, Shift, Ctrl, Alt, Up, Down, Left, Right, Insert, Delete, Home, End, PageUp, PageDown, CapsLock'),
                  click: z.enum(['left', 'right', 'middle']).optional().describe('A mouse button'),
                  hold: z.number().min(0).max(60000).optional().describe('With key or click: how long it stays down, in ms. Default 60'),
                  down: z.boolean().optional().describe('With key or click: press it and leave it down'),
                  up: z.boolean().optional().describe('With key or click: let it up'),
                  wait: z.number().min(0).max(60000).optional().describe('Nothing for this many ms'),
                  mouse: z
                    .object({
                      dx: z.number().min(-20000).max(20000).optional().describe('To the right, in mouse counts'),
                      dy: z.number().min(-20000).max(20000).optional().describe('Down'),
                      over: z.number().min(0).max(60000).optional().describe('Spread over this many ms'),
                    })
                    .strict()
                    .optional(),
                  wheel: z.number().int().min(-20).max(20).optional().describe('Notches; positive is away from the player'),
                  point: z
                    .union([
                      z.object({ x: z.number().min(0).max(16384), y: z.number().min(0).max(16384) }).strict(),
                      z.literal(false),
                    ])
                    .optional()
                    .describe("The game's menu cursor at { x, y } in a full-size game_image's pixels, held after the play; false lets it go"),
                })
                .strict(),
            )
            .min(1)
            .max(500)
            .describe('What to do, in order. Each step has one of key, click, wait, mouse, wheel and point'),
          closeOverlay: z.boolean().optional().describe("When F10's windows are open, close them for the play and open them again after it. Without it the call is refused then"),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        _meta: ASK_FIRST,
      },
      async ({ steps, closeOverlay }) => {
        const wrong = steps.findIndex((s) => ['key', 'click', 'wait', 'mouse', 'wheel', 'point'].filter((k) => s[k] !== undefined).length !== 1);
        if (wrong >= 0) return fail(`step ${wrong + 1}: give one of key, click, wait, mouse, wheel and point`);
        try {
          return text(await host.playInput(ctx, who, { steps, closeOverlay }));
        } catch (err) {
          return fail(err.message);
        }
      },
    );

    // ---------- test sessions (#57 step 2, docs/game-tests.md) ----------

    // The tools test_call runs: REDnode's own that ask the player first, but not mod_call (mods'
    // tools stay outside test sessions). Each still asks when called itself.
    const testable = () =>
      [...own].filter(([name, t]) => name !== 'mod_call' && t.config._meta?.['anthropic/requiresUserInteraction']).map(([name]) => name);

    if (host.testSession) {
      mcp.registerTool(
        'test_session_start',
        {
          title: 'Ask for a test session',
          description:
            'For a test you run in the game: asks the player, in the game, to allow a test session for you, for up to 60 minutes. ' +
            "While it runs, test_call runs REDnode's tools that change the game (api_call, game_load, game_teleport, the world_* changes, " +
            'archives_reload and the rest that ask first) without the player answering each call. Waits up to 2 minutes for the answer. ' +
            "The player may change the length before allowing it (up to 480 minutes): the answer then gives minutes and a note, and the session's ends. " +
            "The player ticks boxes in the same window, each off by default, and the answer lists them in boxes with a note: look, mods, code, saves and agent open REDnode's own windows to window_input " +
            "(see window_input), and tools lets tools on this PC (the editor channel, such as EDGEdirector in VS Code) call mods' services without asking (toolsMayCallMods: true). " +
            'Answers the session (its end, its calls) when one already runs. The player sees it in the REDnode launcher and can end it at any time.',
          inputSchema: {
            minutes: z.number().int().min(1).max(60).optional().describe('How long, 1 to 60 minutes (30 by default)'),
            why: z.string().max(300).describe('What the test is, in a short sentence the player reads in the game'),
          },
          annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        },
        async ({ minutes, why }) => {
          const r = await host.testSession.ask(ctx, who, minutes ?? 30, why);
          if (!r.allowed) return fail(r.reason);
          return text({ ...r, tools: testable() });
        },
      );

      mcp.registerTool(
        'test_session_end',
        {
          title: 'End the test session',
          description: 'Ends your test session, when your test is done. test_call is refused after it.',
          annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        },
        async () => text(host.testSession.end(ctx) ? 'Test session ended.' : 'No test session was running.'),
      );

      mcp.registerTool(
        'test_call',
        {
          title: 'Call a tool in a test session',
          description:
            "Runs one of REDnode's tools that change the game, by name, without asking the player, while the player allowed you a test session " +
            "(test_session_start). Refused without one, and from the next call after it ends. The tool's own arguments go in args, as the tool takes them. " +
            'Outside a test, call the tool itself, which asks the player.',
          inputSchema: {
            tool: z.string().describe('The tool\'s name, such as "game_load", "game_teleport" or "api_call"'),
            args: z.record(z.string(), z.unknown()).optional().describe("The tool's arguments"),
          },
          annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
        },
        async ({ tool, args }, extra) => {
          const t = own.get(tool);
          const names = testable();
          // A running mod's own tool (0.107.0, the owner's choice of 2026-12-30): run under the session's
          // "Tools and assistants call mods" box, as the editor channel's service calls are.
          const mt = !t && host.modTools ? host.modTools(who).find((m) => modToolName(m.pkg, m.fn.name) === tool) : null;
          if (mt) {
            if (mt.fn.readonly) return fail(`${tool} only reads, so call it directly`);
            if (!host.testSession.boxes?.(ctx)?.includes('tools')) {
              return fail(`${tool} is a mod's tool: in a test session it needs the box "Tools and assistants call mods", which the player did not tick (or no test session runs for you). Or call ${tool} itself, which asks the player.`);
            }
            let input = args ?? {};
            const shape = toolInput(mt.fn);
            if (shape) {
              const parsed = z.object(shape).safeParse(input);
              if (!parsed.success) return fail(`${tool}'s arguments: ${parsed.error.message}`);
              input = parsed.data;
            }
            if (!host.testSession.call(ctx, tool, { modTool: true })) return fail(`No test session for ${who.name}: call test_session_start, and the player allows it in the game.`);
            const started = Date.now();
            const out = await runModTool(mt.pkg, mt.fn.name, input);
            const said = (out?.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join(' ');
            host.testSession.note(who, tool, !out?.isError, Date.now() - started, `a mod's tool · ${said}`.slice(0, 160));
            return out;
          }
          if (!t) return fail(`No REDnode tool "${tool}" is offered now (no such tool, or the player switched it off). test_call runs: ${names.join(', ')}, and with the session's box "Tools and assistants call mods" any running mod's tool that asks first (mod_services lists them)`);
          if (tool === 'mod_call') return fail("Call a mod's tool by its own name in test_call (such as edgefx__play), with the session's box \"Tools and assistants call mods\"; or call mod_call itself, which asks the player");
          if (!names.includes(tool)) {
            return fail(`${tool} ${t.config.annotations?.readOnlyHint ? 'only reads' : 'does not ask the player'}, so call it directly. test_call runs: ${names.join(', ')}`);
          }
          let input = args ?? {};
          if (t.config.inputSchema) {
            const parsed = z.object(t.config.inputSchema).safeParse(input);
            if (!parsed.success) return fail(`${tool}'s arguments: ${parsed.error.message}`);
            input = parsed.data;
          }
          if (!host.testSession.call(ctx, tool)) {
            return fail(`No test session for ${who.name}: call test_session_start, and the player allows it in the game. Or call ${tool} itself, which asks the player.`);
          }
          const started = Date.now();
          let out;
          try {
            out = await (t.config.inputSchema ? t.cb(input, extra) : t.cb(extra));
          } catch (err) {
            out = fail(err.message);
          }
          const said = (out?.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join(' ');
          host.testSession.note(who, tool, !out?.isError, Date.now() - started, said.slice(0, 160));
          return out;
        },
      );
    }

    return mcp;
  }

  // REDnode's own tools as the Tools Manager lists them: name, title, description, input
  // (JSON Schema), whether it only reads, and whether it asks the player first.
  function ownTools() {
    const mcp = build(undefined, true);
    const tools = mcp._registeredTools ?? {};
    const out = [];
    for (const [name, t] of Object.entries(tools)) {
      if (name.includes('__')) continue; // packages' own tools are listed per package
      let input = null;
      try {
        input = t.inputSchema ? z.toJSONSchema(t.inputSchema) : null;
      } catch {
        input = null;
      }
      out.push({
        name,
        title: t.title ?? name,
        description: t.description ?? '',
        input,
        readonly: !!t.annotations?.readOnlyHint,
        asks: !!t._meta?.['anthropic/requiresUserInteraction'],
      });
    }
    mcp.close();
    return out;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    // Every request must name this server, and a browser's Origin too: a web page cannot
    // reach it, DNS rebinding included (#19).
    const here = [`127.0.0.1:${current.port}`, `localhost:${current.port}`];
    const origin = req.headers.origin;
    if (!here.includes(req.headers.host ?? '') || (origin && origin !== 'null' && !here.some((h) => origin === `http://${h}`))) {
      res.writeHead(403).end();
      return;
    }
    const base = `http://${req.headers.host}`;
    // OAuth (#19): an MCP client signs in and the player allows it in the game.
    if (current.external && host.oauth && (await host.oauth.route(req, res, url, base))) return;
    if (url.pathname !== '/mcp') {
      res.writeHead(404).end();
      return;
    }
    const auth = req.headers.authorization ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const signedIn = current.external && host.oauth ? host.oauth.check(token) : null;
    const ok = (current.external && token === current.token) || current.internal?.has(token) || !!signedIn;
    if (!token || !ok) {
      const headers = { 'content-type': 'application/json' };
      if (current.external && host.oauth) headers['www-authenticate'] = `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`;
      res.writeHead(401, headers).end(JSON.stringify({ error: 'A valid token is required' }));
      return;
    }
    // A signed-in client is named by its registration, such as "Claude Code (plugin:edge:rednode)".
    if (signedIn) {
      host.oauth.used(signedIn.client);
      host.seen?.(token, signedIn.name);
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end(); // stateless: no server-sent stream, no sessions
      return;
    }
    // The body, read here to learn the assistant's name from its initialize request.
    let body;
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
    } catch {
      res.writeHead(400).end();
      return;
    }
    for (const m of Array.isArray(body) ? body : [body]) {
      if (m?.method === 'initialize' && !signedIn) host.seen?.(token, m.params?.clientInfo?.name ?? null);
    }
    const who = host.seen?.(token) ?? { name: 'An assistant', kind: 'unknown' };
    await host.prepare?.(who);
    const mcp = build(who, false, { token, client: signedIn?.client ?? null });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: [`127.0.0.1:${current.port}`, `localhost:${current.port}`],
    });
    res.on('close', () => {
      transport.close();
      mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      host.log(`MCP request failed: ${err.message}`);
      if (!res.headersSent) res.writeHead(500).end();
    }
  }

  function stop() {
    clearTimeout(retry);
    retry = null;
    waiting = null;
    if (!server) return;
    server.close();
    server.closeAllConnections?.();
    server = null;
  }

  /**
   * Listens on current.port. When another program holds it, says so once (naming that program)
   * and tries again every 10 s while the server should run, instead of giving up for the session:
   * 41820 belongs to the game's REDnode, and on 2026-11-04 a test host left running since the
   * evening before held it when the game started.
   */
  function listen() {
    const port = current.port;
    const s = http.createServer((req, res) => {
      handle(req, res);
    });
    server = s;
    s.on('error', (err) => {
      if (server === s) server = null;
      if (err.code !== 'EADDRINUSE' || !current.enabled || current.port !== port) {
        host.log(`MCP server could not start on port ${port}: ${err.message}`);
        return;
      }
      if (!waiting) {
        waiting = { since: Date.now(), holder: null };
        host.log(`MCP server: port ${port} is in use by another program; trying again every ${RETRY_MS / 1000} s`);
        portHolder(port).then((holder) => {
          if (!waiting) return;
          waiting.holder = holder;
          host.log(`MCP server: port ${port} is held by ${holder}`);
          host.changed?.();
        });
        host.changed?.();
      }
      clearTimeout(retry);
      retry = setTimeout(() => {
        retry = null;
        if (current.enabled && current.port === port && !server) listen();
      }, RETRY_MS);
    });
    s.listen(port, '127.0.0.1', () => {
      const waited = waiting ? `, after waiting ${Math.round((Date.now() - waiting.since) / 1000)} s for the port` : '';
      waiting = null;
      host.log(`MCP server on http://127.0.0.1:${port}/mcp${waited}`);
      host.changed?.();
    });
  }

  return {
    /** Starts, stops or moves the server to match aConfig: { enabled, external, port, token, internal }. */
    configure(aConfig) {
      const same = server && current.port === aConfig.port;
      current = { ...aConfig };
      if (!current.enabled) {
        if (server) host.log('MCP server stopped');
        stop();
        return;
      }
      if (same) return;
      // still waiting for this port: the retry goes on
      if (!server && waiting && retry && current.port === aConfig.port) return;
      stop();
      listen();
    },
    stop,
    /** REDnode's own tools, for the Tools Manager. */
    ownTools,
    /** Whether the server runs, and on which port. */
    status: () => ({
      enabled: !!server && server.listening && current.enabled,
      port: current.port,
      external: !!current.external,
      // set while another program holds the port: { since, holder }
      waiting: waiting ? { since: waiting.since, holder: waiting.holder } : null,
    }),
  };
}

// Collects a page's visible text, including inside shadow roots and slots.
const WINDOW_TEXT = `(() => {
  const out = [];
  const visible = (el) => { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden'; };
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        const t = c.textContent.replace(/\\s+/g, ' ').trim();
        if (t) out.push(t);
      } else if (c.nodeType === 1) {
        if (!visible(c) || c.tagName === 'SCRIPT' || c.tagName === 'STYLE') continue;
        if ((c.tagName === 'INPUT' || c.tagName === 'TEXTAREA') && c.value) {
          // A password, or a field whose innermost data-rn-guard is the player's alone (a key being typed): never read back.
          let guarded = c.type === 'password';
          for (let e = c; e && !guarded; e = e.parentElement || (e.parentNode && e.parentNode.host)) {
            if (e.hasAttribute && e.hasAttribute('data-rn-guard')) {
              const need = e.getAttribute('data-rn-guard') || 'player';
              guarded = need === 'player';
              break;
            }
          }
          out.push(guarded ? '[hidden, ' + c.value.length + ' characters]' : '[' + c.value + ']');
        }
        if (c.tagName === 'SLOT') { for (const a of c.assignedNodes({ flatten: true })) walk({ childNodes: [a] }); continue; }
        if (c.shadowRoot) walk(c.shadowRoot); else walk(c);
      }
    }
  };
  walk(document.body);
  return out.join('\\n');
})()`;

module.exports = { createMcp, isRead, modToolName, portHolder };
