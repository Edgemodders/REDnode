/**
 * Managing REDnode itself, for admin packages such as the Admin Tools pack's Task
 * Manager and Tools Manager: what every running package costs, ending or restarting
 * one, and the switches that decide which tools AI assistants see.
 *
 * The package must ask for the `admin` permission in its rednode-app.json, and the
 * player must allow it in the Mod Manager, which warns them first; until then every
 * call rejects and says so. Overlay pages only: a Node mod gets an error.
 *
 * @module
 */

import { cleanError } from "./transport.js";

/** A running package's costs, one row of {@link admin.tasks}. */
export interface TaskRow {
  /** The package's id. */
  readonly id: string;
  /** Its name, from its rednode-app.json. */
  readonly name: string;
  readonly version: string;
  /** Part of REDnode (the Mod Manager, the Mod log): it cannot be ended. */
  readonly builtin: boolean;
  /**
   * Its Node mod, or `null` for a page app: `status` (`running`, `crashed`,
   * `not-responding`...), `ended`, its process (`process`: `own`, `shared` or `debug`;
   * `pid`, `cpuPercent`, `memoryMB`, `processMods`), its own thread (`load`, 0 to 1 of
   * one core; `heapMB`, `heapLimitMB`, `cpuMs`) and `uptimeMs`.
   */
  readonly mod: Record<string, any> | null;
  /** Its overlay windows, each with its renderer process's `cpuPercent` and `memoryMB`. */
  readonly windows: readonly { key: string; title: string; cpuPercent: number | null; memoryMB: number | null }[];
  /** Its service, if it has one: the functions it offers now, or `null` while it starts. */
  readonly service: { functions: readonly unknown[] | null } | null;
  /** Game calls a second over the last 5 seconds, and their average round trip. */
  readonly gameCallsPerSec: number;
  readonly gameCallMs: number | null;
  /** Service calls a second, to it and from it, over the last 5 seconds. */
  readonly serviceInPerSec: number;
  readonly serviceOutPerSec: number;
  readonly serviceErrors: number;
  readonly serviceMs: number | null;
}

/** What {@link admin.tasks} answers. */
export interface TaskList {
  /** When it was read, in ms since 1970. */
  readonly at: number;
  readonly rows: readonly TaskRow[];
  /** The host and every process it started: CPU, memory, process count, the host's own memory. */
  readonly total: { cpuPercent: number; memoryMB: number; processes: number; hostMB: number };
}

/** One tool in {@link ToolGroup.tools}. */
export interface ToolInfo {
  /** The switch's key: `rednode:<tool>` for REDnode's own, `<package>:<function>` for a mod's. */
  readonly key: string;
  /** The tool's name as an assistant sees it, such as `api_read` or `counter_service__add`. */
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  /** Runs without asking the player. */
  readonly readonly: boolean;
  /** Asks the player before every call. */
  readonly asks: boolean;
  /** Switched off: assistants do not see it. */
  readonly off: boolean;
  /** A mod's tool: its parameters. */
  readonly params?: readonly { name: string; type: string; optional: boolean; description?: string }[];
  /**
   * A mod's tool: who among other packages may call it (#22). `null` for REDnode's own tools and
   * for the servers REDnode runs, which only assistants reach.
   */
  readonly mods?: ModMode | null;
  /** The mode it has with no switch set: `"on"` for a read-only tool, `"allowed"` for the rest. */
  readonly modsDefault?: ModMode | null;
  /** The player set this tool's own mods switch (else it follows its package's, or the default). */
  readonly modsSet?: boolean;
  /** The packages whose manifest lists it in `"calls"`, and whether the player allowed each. */
  readonly callers?: readonly { id: string; name: string; as: string; granted: boolean }[];
}

/**
 * Who among other packages may call a package's `@tool` function (#22): `"on"` any package,
 * `"allowed"` only packages that list it in their manifest's `"calls"` and that the player
 * allowed in the Mod Manager, `"off"` none.
 */
export type ModMode = "on" | "allowed" | "off";

/** Tools by where they come from: REDnode's own (`id` `rednode`), then each package's. */
export interface ToolGroup {
  readonly id: string;
  readonly name: string;
  readonly builtin: boolean;
  /** The whole package switched off. */
  readonly off: boolean;
  /** The package's own mods switch, for every tool of it, or `null` (each tool's own or default). */
  readonly mods?: ModMode | null;
  readonly tools: readonly ToolInfo[];
}

/** What {@link admin.tools} answers. */
export interface ToolList {
  /** The MCP server's state: `enabled`, its `port`, and `external` (the desktop switch: outside access, such as Claude Code). */
  readonly mcp: Record<string, unknown>;
  /** A newly installed package's tools start switched off. */
  readonly newOff: boolean;
  /** A newly installed package's tools start switched off for other mods (#22). */
  readonly modsNewOff?: boolean;
  readonly groups: readonly ToolGroup[];
  /** Assistants that have connected, the most recent first. */
  readonly assistants: readonly { name: string; kind: "desktop" | "package"; lastSeenMs: number }[];
  /**
   * The newest 50 calls of mods' tools, the newest first: by assistants, and (#22, `kind` `"mod"`)
   * by other packages, refusals included. `assistant` names the assistant or the calling package.
   */
  readonly recent: readonly { at: number; assistant: string; kind?: "assistant" | "mod"; tool: string; pkg: string; fn: string; ok: boolean; ms: number; detail: string }[];
}

/** One installed package, as {@link admin.packages} lists it. */
export interface InstalledPackage {
  readonly id: string;
  readonly name: string;
  readonly version: string | null;
  readonly author: string | null;
  /** Its manifest's `kind` (`window`, `hud`...), or `null`. */
  readonly kind: string | null;
  /** Part of REDnode: its folder is not given and it cannot be edited. */
  readonly builtin: boolean;
  /** A development copy, from one of the player's development folders. */
  readonly dev: boolean;
  /** Its folder, or `null` for REDnode's own. */
  readonly dir: string | null;
  /** Its page (`entry`), Node mod (`main`) and service file, as its manifest names them. */
  readonly entry: string | null;
  readonly main: string | null;
  readonly service: string | null;
  /** Switched on: its window open or its mod running. */
  readonly enabled: boolean;
  /** Its mod runs with Node's inspector on (its Debug switch). */
  readonly debug: boolean;
}

/** One line of the mod log. */
export interface ModLogLine {
  /** Its number: later lines have higher numbers. */
  readonly seq: number;
  /** The local time, `hh:mm:ss`. */
  readonly time: string;
  /** The package that wrote it. */
  readonly id: string;
  readonly level: "info" | "warn" | "error" | string;
  readonly text: string;
}

interface AdminBridge {
  tasks: {
    list(): Promise<TaskList>;
    end(id: string): Promise<unknown>;
    restart(id: string): Promise<unknown>;
    setOpen(id: string, open: boolean): Promise<{ id: string; open: boolean; running: boolean }>;
    projectsFolder(name: string): Promise<string>;
    packages(): Promise<InstalledPackage[]>;
    debug(id: string, on: boolean): Promise<{ id: string; debug: boolean }>;
    inspect(id: string, what: "mod" | "page", where: "overlay" | "desktop"): Promise<boolean>;
    log(id: string | null, watch?: boolean): Promise<ModLogLine[]>;
  };
  on?(fn: (message: { event?: string; entries?: ModLogLine[] }) => void): () => void;
  tools: { list(): Promise<ToolList>; set(what: string, id: string | null, on: boolean | ModMode | null): Promise<ToolList> };
}

function bridge(): AdminBridge {
  const page = (globalThis as { rednode?: Partial<AdminBridge> }).rednode;
  if (!page?.tasks || !page?.tools) {
    throw new Error("rednode: admin works in overlay pages only, with the REDnode host");
  }
  return page as AdminBridge;
}

async function run<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (err) {
    throw cleanError(err);
  }
}

/**
 * REDnode's admin calls. Needs the `admin` permission, allowed by the player.
 *
 * @example
 * ```ts
 * // rednode-app.json: "permissions": ["admin"]
 * import { admin } from "rednode";
 *
 * const { rows } = await admin.tasks();
 * const stuck = rows.find((r) => r.mod?.status === "not-responding");
 * if (stuck) await admin.endTask(stuck.id);
 * ```
 */
export const admin = {
  /** Every running package with what it costs now. Rates are over the last 5 seconds. */
  tasks(): Promise<TaskList> {
    return run(() => bridge().tasks.list());
  },

  /**
   * Stops a package now, even one stuck in an endless loop: its mod stops (its process
   * ends if it does not stop within 2 s) and its windows close. It stays switched on,
   * so the next start of the game brings it back; {@link admin.restartTask} brings it
   * back now. REDnode's own apps are refused.
   */
  endTask(id: string): Promise<void> {
    return run(async () => {
      await bridge().tasks.end(id);
    });
  },

  /**
   * Starts a package's mod again, reloads its page if its window is open, and opens its window
   * if the player had it open.
   */
  restartTask(id: string): Promise<void> {
    return run(async () => {
      await bridge().tasks.restart(id);
    });
  },

  /**
   * Switches a package on or off, as the launcher's switch does: its mod starts or stops and
   * its window opens or closes, kept across starts. REDnode's own apps are refused. A package
   * in a folder made a moment ago is found within a second or so: ask again on "No package".
   *
   * @example
   * ```ts
   * await admin.setOpen("my-panel", true); // Run
   * await admin.setOpen("my-panel", false); // Stop
   * ```
   */
  setOpen(id: string, open: boolean): Promise<{ id: string; open: boolean; running: boolean }> {
    return run(() => bridge().tasks.setOpen(id, open));
  },

  /**
   * A folder of the player's own, `Documents\REDnode\<name>`, made if needed and watched as a
   * development folder: the packages put in it are found, started when switched on and hot
   * reloaded, as in the apps folder. Answers its full path.
   *
   * @example
   * ```ts
   * const dir = await admin.projectsFolder("UI projects");
   * ```
   */
  projectsFolder(name: string): Promise<string> {
    return run(() => bridge().tasks.projectsFolder(name));
  },

  /**
   * Every installed package with its folder, REDnode's own included (without a folder).
   *
   * @example
   * ```ts
   * const mine = (await admin.packages()).filter((p) => p.dev);
   * ```
   */
  packages(): Promise<InstalledPackage[]> {
    return run(() => bridge().tasks.packages());
  },

  /**
   * A package's Debug switch, as the Mod Manager's: on, its mod restarts alone with Node's
   * inspector; off, it restarts as before. REDnode's own apps are refused.
   */
  setDebug(id: string, on: boolean): Promise<{ id: string; debug: boolean }> {
    return run(() => bridge().tasks.debug(id, on));
  },

  /**
   * Opens a package's debugger: `"mod"` the Node debugger of a mod with its Debug switch on,
   * `"page"` Chromium's DevTools for its window. In the game (`"overlay"`, default) or on the
   * desktop.
   *
   * @example
   * ```ts
   * await admin.setDebug("my-mod", true);
   * await admin.inspect("my-mod", "mod");
   * ```
   */
  inspect(id: string, what: "mod" | "page", where: "overlay" | "desktop" = "overlay"): Promise<boolean> {
    return run(() => bridge().tasks.inspect(id, what, where));
  },

  /** The newest mod log lines (about 500 kept), of one package or, with `null`, of all. */
  log(id: string | null = null): Promise<ModLogLine[]> {
    return run(() => bridge().tasks.log(id));
  },

  /**
   * Calls `fn` with each new mod log line, of every package, until the returned function is
   * called. Pages only.
   *
   * @example
   * ```ts
   * const stop = await admin.onLog((line) => {
   *   if (line.id === "my-mod" && line.level === "error") console.warn(line.text);
   * });
   * ```
   */
  async onLog(fn: (line: ModLogLine) => void): Promise<() => void> {
    const b = bridge();
    await run(() => b.tasks.log(null, true));
    const off = b.on?.((m) => {
      if (m?.event === "mod-log") for (const line of m.entries ?? []) fn(line);
    });
    return () => {
      off?.();
      b.tasks.log(null, false).catch(() => {});
    };
  },

  /** Every tool an assistant can see through REDnode's MCP server, with the player's switches. */
  tools(): Promise<ToolList> {
    return run(() => bridge().tools.list());
  },

  /**
   * Switches a tool on or off for every assistant, kept across starts. Answers the new list.
   *
   * @param what - `"tool"` (id is a {@link ToolInfo.key}), `"group"` (a package id, or
   *   `"rednode"` for REDnode's own tools), or `"new-off"` (id `null`: new packages'
   *   tools start off).
   *
   * @example
   * ```ts
   * await admin.setTool("tool", "counter-service:reset", false);
   * ```
   */
  setTool(what: "tool" | "group" | "new-off", id: string | null, on: boolean): Promise<ToolList> {
    return run(() => bridge().tools.set(what, id, on));
  },

  /**
   * Sets who among other packages may call a tool (#22), kept across starts. Answers the new list.
   *
   * @param what - `"tool"` (id is a {@link ToolInfo.key}), `"group"` (a package id: every tool of
   *   it), or `"new-off"` (id `null`; `mode` `"off"` makes new packages' tools start off for
   *   mods, `null` lets them start with their defaults).
   * @param mode - A {@link ModMode}, or `null` for the default (a tool follows its package, a
   *   package each tool's default).
   *
   * @example
   * ```ts
   * // Only packages the player allowed may call the file system tool's write.
   * await admin.setModTool("tool", "filesystem:write", "allowed");
   * ```
   */
  setModTool(what: "tool" | "group" | "new-off", id: string | null, mode: ModMode | null): Promise<ToolList> {
    const op = what === "new-off" ? "mods-new-off" : what === "group" ? "mods-group" : "mods-tool";
    return run(() => bridge().tools.set(op, id, what === "new-off" ? mode === "off" : mode));
  },
};
