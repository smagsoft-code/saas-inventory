'use strict';
// Observation hooks for `nest start --watch` (@nestjs/cli 10.4.9). They only OBSERVE: every wrapped function calls the original with the
// caller's own arguments and returns its result unchanged; nothing is killed, spawned, written to the repository or delayed.
//
// What each source really tells us (see README.md, "What can and cannot be known"):
//   - typescript reportWatchStatus  : DIRECT  — start / end / error count of every compilation, with TypeScript's own status code.
//   - typescript sys.watchFile / sys.watchDirectory callbacks : DIRECT — the path (and kind) delivered to TypeScript's watchers.
//   - fs.watch listeners            : DIRECT — the raw operating-system event (event type, watched path, file name), before TypeScript filters it.
//   - child_process.exec/spawn...   : DIRECT — the taskkill request (target pid, requester, call site) and the spawn/exit of the API shell.
//   - "onSuccess was called"        : INFERRED — Nest calls onSuccess when the status text contains "0 errors"; the call itself is not visible.
//   - the file that TRIGGERED a compilation: only as the set of events seen since the previous compilation; TypeScript does not say which
//     event caused the rebuild, and when no event was seen the log says so (triggerPathKnown: false).

const nodePath = require('node:path');
const nodeFs = require('node:fs');
const { sanitizeCommandLine, sanitizeText, splitCommandLine } = require('./sanitize.cjs');
const { isInside, canonicalPath } = require('./log.cjs');

const FILE_EVENT_KIND = { 0: 'created', 1: 'changed', 2: 'deleted' };
const STATUS_STARTING = 6031; // "Starting compilation in watch mode..."
const STATUS_FILE_CHANGE = 6032; // "File change detected. Starting incremental compilation..."
const STATUS_FOUND_ERRORS = new Set([6193, 6194]); // "Found 1 error." / "Found N errors."
const MAX_PENDING = 200;
const MAX_PATHS_IN_SUMMARY = 20;
const TAIL_FRAMES = 5;

function flattenMessage(messageText) {
  if (typeof messageText === 'string') return messageText;
  if (messageText && typeof messageText === 'object' && typeof messageText.messageText === 'string') return messageText.messageText;
  return '';
}

function classifyPath(p, repoRoot) {
  if (typeof p !== 'string' || p === '') return 'unknown';
  const rel = nodePath.relative(repoRoot, p);
  if (rel === '' || rel.startsWith('..') || nodePath.isAbsolute(rel)) return 'outside-repo';
  const parts = rel.split(/[\\/]/);
  if (parts.includes('node_modules')) return 'node_modules';
  const posix = parts.join('/');
  if (posix.startsWith('apps/api/src')) return 'apps/api/src';
  if (posix.startsWith('apps/api/dist')) return 'apps/api/dist';
  if (posix.startsWith('apps/api')) return 'apps/api (other)';
  if (posix.startsWith('packages')) return 'packages';
  if (posix.startsWith('scratchpad')) return 'scratchpad';
  return 'repo (other)';
}

function callerFrames() {
  const stack = new Error().stack || '';
  return stack
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('at ') && !l.includes('nest-watch-diagnostics'))
    .slice(0, TAIL_FRAMES)
    .map((l) => sanitizeText(l));
}

/**
 * Events that reach the watchers while TypeScript is still creating them are not file changes: in the real run of Block 5.8, 142 events arrived 36–124 ms after the first
 * "Found 0 errors", none of them was followed by a rebuild. TypeScript exposes no "watchers established" callback, so initialization is defined by time after the FIRST compilation
 * result. 2000 ms is ~16 times the observed 124 ms burst, and short enough that a person's edit seconds after start-up is still a real event. An event at exactly the end of the window is
 * REAL (the window is [first result, first result + grace)). Events inside the window are not dropped: they are logged with phase "initialization" and listed in FILE_CHANGE_DETECTED,
 * but they never make triggerPathKnown true.
 */
const DEFAULT_INITIALIZATION_GRACE_MS = 2000;

/**
 * An event is not a change. For every concrete path the diagnostics read the file's metadata (stat: read-only, it does not touch the last-access time) and log when it was last
 * written (mtime) and last changed (ctime). A path whose mtime AND ctime are older than MODIFIED_RECENTLY_MS at the moment of the event is reported as "unmodified": the watcher was
 * told about a file that, on disk, had not been written. The raw ages are always logged, so another threshold can be applied offline.
 */
const MODIFIED_RECENTLY_MS = 60_000;
const STAT_WINDOW_MS = 10_000;
const STAT_MAX_PER_WINDOW = 300;
const STAT_CACHE_MS = 1000;
const STAT_CACHE_MAX = 2000;

/** What kind of file a path is. Configuration files matter: TypeScript rebuilds on an event about them (real run: 5 of 5 rebuilds) without comparing content. */
function pathClass(p) {
  if (typeof p !== 'string' || p === '') return 'unknown';
  const base = nodePath.win32.basename(p).toLowerCase();
  if (base === 'package.json') return 'config:package.json';
  if (base.startsWith('tsconfig') && base.endsWith('.json')) return 'config:tsconfig';
  if (base === 'jsconfig.json') return 'config:tsconfig';
  if (base.endsWith('.d.ts')) return 'd.ts';
  if (base.endsWith('.ts') || base.endsWith('.tsx')) return 'ts';
  if (base.endsWith('.json')) return 'json';
  if (base.endsWith('.js') || base.endsWith('.cjs') || base.endsWith('.mjs')) return 'js';
  return 'other';
}

const MAX_DISTINCT_PATHS = 500;
const MAX_CONFIG_PATHS = 50;

/** Counters for the events between two compilations. Counts are EXACT however large the burst (the first 3 286 events of a real burst once hid the one that mattered); only the list of distinct paths is bounded, and it keeps the LATEST ones. */
function newStats() {
  return { total: 0, raw: 0, typescript: 0, unknown: 0, byClass: {}, tsByClass: {}, configPaths: new Set(), lastTs: null, paths: new Map() };
}

/** @param {{ log: (event: string, fields?: object) => number|null, repoRoot: string, logDir: string, now?: () => number, pid?: number, ppid?: number, initializationGraceMs?: number, statFn?: (p: string) => { mtimeMs: number, ctimeMs: number, isDirectory?: () => boolean } }} ctx */
function createDiagnostics(ctx) {
  const { log, repoRoot, logDir } = ctx;
  const now = ctx.now || (() => Date.now());
  const pid = ctx.pid ?? process.pid;
  const ppid = ctx.ppid ?? process.ppid;
  const statFn = typeof ctx.statFn === 'function' ? ctx.statFn : nodeFs.statSync;
  const graceMs = typeof ctx.initializationGraceMs === 'number' && ctx.initializationGraceMs >= 0 ? ctx.initializationGraceMs : DEFAULT_INITIALIZATION_GRACE_MS;

  const state = {
    buildCounter: 0,
    build: null, // { id, startedAt, active }
    lastSucceededAt: null,
    firstResultAt: null, // the end of the first compilation: initialization lasts graceMs from here
    lastResultAt: null,
    stats: newStats(), // REAL (post-initialization) events seen since the last compilation started: exact counters + the latest distinct paths (see newStats)
    initPending: { count: 0, paths: new Set() }, // initialization events since the last compilation started (traceable, never a cause)
    selfEventsSuppressed: 0,
    selfEventsSinceLastBuild: 0, // inside + ancestor (the total)
    selfInsideSinceLastBuild: 0, // about the log directory itself or a file in it
    selfAncestorSinceLastBuild: 0, // about a strict ANCESTOR of the log directory: may be a real change and cannot be told apart
    selfAncestorPaths: new Set(), // bounded sample of the distinct ancestor paths, so they are not silently dropped
    child: null, // { pid, startedAt, spawnedAt }
    startedAt: now(),
  };
  const instrumentedSystems = new WeakSet();
  const wrappedTypescript = new WeakMap();
  let insideExec = 0;

  /** Events about the log's own directory (or an ancestor of it, which may or may not be related to the log: an ancestor event can be a real change) are counted, never logged: logging them would feed itself. */
  // the log directory as given AND as the file system names it (a junction, a symlink or a short 8.3 alias may make the watcher report the other spelling); computed once, never throws
  const selfDirs = [logDir];
  try {
    const canonical = canonicalPath(logDir);
    if (canonical !== logDir) selfDirs.push(canonical);
  } catch {
    // unverifiable: only the given spelling is compared
  }
  /** null (not a self event), 'inside' (the log directory or a file in it) or 'ancestor' (a strict ancestor of the log directory). */
  function selfEventKind(p) {
    if (typeof p !== 'string') return null;
    if (selfDirs.some((d) => isInside(p, d))) return 'inside';
    if (selfDirs.some((d) => isInside(d, p))) return 'ancestor';
    return null;
  }

  const diskCache = new Map(); // path -> { at, value }
  const statBudget = { start: 0, count: 0 };

  /** Read-only metadata of a path at the moment of an event. Never throws; rate-limited; cached for one second so one burst does not stat a path twice. */
  function readDisk(p, t) {
    const cached = diskCache.get(p);
    if (cached && t - cached.at < STAT_CACHE_MS) return cached.value;
    if (t - statBudget.start > STAT_WINDOW_MS || t < statBudget.start) {
      statBudget.start = t;
      statBudget.count = 0;
    }
    statBudget.count += 1;
    if (statBudget.count > STAT_MAX_PER_WINDOW) return { skipped: 'rate-limit' };
    let value;
    try {
      const st = statFn(p);
      const lastWrite = Math.max(st.mtimeMs, st.ctimeMs);
      value = {
        exists: true,
        isDirectory: typeof st.isDirectory === 'function' ? st.isDirectory() : null,
        mtime: new Date(st.mtimeMs).toISOString(),
        ctime: new Date(st.ctimeMs).toISOString(),
        ageMs: Math.round(t - lastWrite),
        modifiedRecently: t - lastWrite <= MODIFIED_RECENTLY_MS,
      };
    } catch (error) {
      value = { exists: false, error: error && error.code ? String(error.code) : 'error' };
    }
    if (diskCache.size >= STAT_CACHE_MAX) diskCache.clear();
    diskCache.set(p, { at: t, value });
    return value;
  }

  /** modified / unmodified / mixed / unverified over the disk states of the concrete paths of one rebuild. */
  function diskVerdictOf(states) {
    if (states.length === 0) return 'not-applicable';
    const modified = states.filter((d) => d && d.modifiedRecently === true).length;
    const unmodified = states.filter((d) => d && d.exists === true && d.modifiedRecently === false).length;
    if (modified === states.length) return 'modified';
    if (unmodified === states.length) return 'unmodified';
    if (modified === 0 && unmodified === 0) return 'unverified';
    return 'mixed';
  }

  /** 'initialization' until the first compilation has a result AND the grace window after it has elapsed; 'running' from then on (the boundary instant is running). */
  function phaseAt(t) {
    if (state.firstResultAt === null) return 'initialization';
    return t < state.firstResultAt + graceMs ? 'initialization' : 'running';
  }

  /** @param {{ source: string, kind?: string, filePath?: string|null, watchedPath?: string, rawEventType?: string, recursive?: boolean }} event */
  function recordFileChange({ source, kind, filePath: rawFilePath, watchedPath: rawWatched, rawEventType, recursive }) {
    try {
      // TypeScript reports forward-slash paths, the operating system backslash ones: one spelling in the log
      const filePath = typeof rawFilePath === 'string' && rawFilePath !== '' ? nodePath.normalize(rawFilePath) : null;
      const watchedPath = typeof rawWatched === 'string' ? nodePath.normalize(rawWatched) : rawWatched;
      const selfKind = filePath ? selfEventKind(filePath) : null;
      if (selfKind) {
        state.selfEventsSuppressed += 1;
        state.selfEventsSinceLastBuild += 1;
        if (selfKind === 'inside') state.selfInsideSinceLastBuild += 1;
        else {
          state.selfAncestorSinceLastBuild += 1;
          if (state.selfAncestorPaths.size < MAX_PENDING) state.selfAncestorPaths.add(filePath);
        }
        return;
      }
      const t = now();
      const phase = phaseAt(t);
      // 'raw' = the fs.watch listener; 'typescript' = the callback TypeScript hands to its own watcher. ONE operating-system event normally produces one record per layer.
      const layer = source === 'fs.watch' ? 'raw' : 'typescript';
      // A missing path is "unknown origin" and stays that way: it is never turned into a known path
      const origin = filePath ? 'path' : 'unknown';
      const disk = filePath ? readDisk(filePath, t) : null;
      if (phase === 'running') {
        const st = state.stats;
        st.total += 1;
        st[layer] += 1;
        if (!filePath) st.unknown += 1;
        else {
          const cls = pathClass(filePath);
          st.byClass[cls] = (st.byClass[cls] || 0) + 1;
          if (layer === 'typescript') st.tsByClass[cls] = (st.tsByClass[cls] || 0) + 1;
          if (cls.startsWith('config:') && st.configPaths.size < MAX_CONFIG_PATHS) st.configPaths.add(filePath);
          st.paths.delete(filePath); // re-insert: the map keeps the most recent paths last
          st.paths.set(filePath, disk);
          if (st.paths.size > MAX_DISTINCT_PATHS) st.paths.delete(st.paths.keys().next().value);
          if (layer === 'typescript') st.lastTs = { at: t, ts: new Date(t).toISOString(), source, path: filePath, pathClass: cls };
        }
      } else {
        state.initPending.count += 1;
        if (filePath && state.initPending.paths.size < MAX_PENDING) state.initPending.paths.add(filePath);
      }
      log('FILE_CHANGE_DETAILS', {
        source,
        layer,
        phase,
        origin,
        changeKind: kind,
        rawEventType,
        path: filePath,
        watchedPath: watchedPath || null,
        recursive,
        area: classifyPath(filePath, repoRoot),
        pathClass: pathClass(filePath),
        disk,
        // only a real event is a candidate trigger; an event received while a compilation runs is kept for the NEXT one and says which one it arrived in
        pendingForBuild: phase === 'running' ? state.buildCounter + 1 : null,
        duringBuildId: state.build && state.build.active ? state.build.id : null,
        buildInProgress: Boolean(state.build && state.build.active),
        msSinceLastResult: state.lastResultAt === null ? null : t - state.lastResultAt,
      });
    } catch {
      // diagnostics must never disturb the watcher
    }
  }

  /**
   * One label per rebuild, by precedence: a concrete path, then events without a path, then initialization events, then SELF events (events about the log directory or
   * one of its ancestors, which are counted and never logged individually, see selfEventKind). `none-observed` means that NO event of ANY class reached the hooks: it is
   * never returned when self events were suppressed, because a rebuild caused by the diagnostics' own log would otherwise look like "TypeScript rebuilt on its own".
   * `self-events-only` says nothing about channels that are not hooked, and an event about an ANCESTOR of the log directory may be a real change (the two cannot be told apart).
   * This is a classification of what was observed, not an attribution of cause.
   */
  function describeTrigger({ realPaths, unknownOrigin, initEvents, selfEvents }) {
    if (realPaths.length > 0) return 'path-observed';
    if (unknownOrigin > 0) return 'unknown-origin-events-only';
    if (initEvents > 0) return 'initialization-events-only';
    if (selfEvents > 0) return 'self-events-only';
    return 'none-observed';
  }

  /** EVERY class of event seen since the previous compilation (the label above keeps only the highest-precedence one, so a mixed case would hide the others). */
  function triggerClasses({ realPaths, unknownOrigin, initEvents, selfInside, selfAncestor }) {
    const classes = [];
    if (realPaths.length > 0) classes.push('path');
    if (unknownOrigin > 0) classes.push('unknown-origin');
    if (initEvents > 0) classes.push('initialization');
    if (selfInside > 0) classes.push('self-inside');
    if (selfAncestor > 0) classes.push('self-ancestor');
    return classes;
  }

  function onWatchStatus(diagnostic, errorCountArg) {
    const code = diagnostic && diagnostic.code;
    const text = sanitizeText(flattenMessage(diagnostic && diagnostic.messageText));
    if (code === STATUS_STARTING || code === STATUS_FILE_CHANGE) {
      state.buildCounter += 1;
      state.build = { id: state.buildCounter, startedAt: now(), active: true };
      const stats = state.stats;
      state.stats = newStats();
      const selfEvents = state.selfEventsSinceLastBuild;
      const selfInside = state.selfInsideSinceLastBuild;
      const selfAncestor = state.selfAncestorSinceLastBuild;
      const selfAncestorPaths = [...state.selfAncestorPaths].slice(0, MAX_PATHS_IN_SUMMARY);
      state.selfEventsSinceLastBuild = 0;
      state.selfInsideSinceLastBuild = 0;
      state.selfAncestorSinceLastBuild = 0;
      state.selfAncestorPaths = new Set();
      const initEvents = state.initPending.count;
      const initPaths = [...state.initPending.paths];
      state.initPending = { count: 0, paths: new Set() };
      const realPaths = [...stats.paths.keys()];
      const unknownOrigin = stats.unknown;
      const diskStates = [...stats.paths.values()];
      const configPaths = [...stats.configPaths];
      if (code === STATUS_FILE_CHANGE) {
        log('FILE_CHANGE_DETECTED', {
          buildId: state.build.id,
          tsStatusCode: code,
          message: text,
          // REAL events only (records, so up to two per operating-system event: one per layer). Initialization noise is reported apart and is never a candidate trigger.
          eventsSinceLastBuild: stats.total,
          realEvents: stats.total,
          realByLayer: { raw: stats.raw, typescript: stats.typescript },
          unknownOriginEvents: unknownOrigin,
          distinctPaths: realPaths.length,
          distinctPathsCapped: realPaths.length >= MAX_DISTINCT_PATHS,
          // the LATEST distinct paths: the ones closest to the rebuild
          paths: realPaths.slice(-MAX_PATHS_IN_SUMMARY),
          areas: [...new Set(realPaths.map((p) => classifyPath(p, repoRoot)))],
          initializationEvents: initEvents,
          initializationConcretePaths: initPaths.slice(0, MAX_PATHS_IN_SUMMARY),
          // TypeScript does not say which event caused the rebuild. true only when a CONCRETE path was delivered after initialization; null-path and initialization events never make it true
          triggerPathKnown: realPaths.length > 0,
          triggerKind: describeTrigger({ realPaths, unknownOrigin, initEvents, selfEvents }),
          // every class present (path / unknown-origin / initialization / self), so a mixed case keeps all of them; [] together with none-observed means no event of any class
          triggerKinds: triggerClasses({ realPaths, unknownOrigin, initEvents, selfInside, selfAncestor }),
          // was any of those paths actually written on disk? "unmodified" = the watcher was told about a file that had not been written (event is not change)
          diskVerdict: diskVerdictOf(diskStates),
          pathsModifiedOnDisk: diskStates.filter((d) => d && d.modifiedRecently === true).length,
          pathsUnmodifiedOnDisk: diskStates.filter((d) => d && d.exists === true && d.modifiedRecently === false).length,
          pathsUnverified: diskStates.filter((d) => !d || d.exists !== true).length,
          pathClasses: stats.byClass,
          typescriptLevelByClass: stats.tsByClass,
          // the last event TypeScript's own watcher received before this rebuild started, and how long before (null: it received none)
          lastTypescriptEvent: stats.lastTs ? { ...stats.lastTs, msBeforeRebuildStart: now() - stats.lastTs.at, at: undefined } : null,
          // configuration files (package.json, tsconfig): TypeScript rebuilds on an event about them without comparing content
          configFileEvents: configPaths.slice(0, MAX_PATHS_IN_SUMMARY),
          configFileEventCount: (stats.byClass['config:package.json'] || 0) + (stats.byClass['config:tsconfig'] || 0),
          // events about the log directory (inside) and about its ancestors: counted, never logged one by one. An ancestor event is NOT shown to be caused by the log: it is unattributed.
          selfEventsSuppressedSinceLastBuild: selfEvents,
          selfInsideEventsSinceLastBuild: selfInside,
          selfAncestorEventsSinceLastBuild: selfAncestor,
          selfAncestorPaths,
          source: 'typescript reportWatchStatus + watcher callbacks',
        });
      }
      log('COMPILATION_STARTED', {
        buildId: state.build.id,
        kind: code === STATUS_STARTING ? 'initial' : 'incremental',
        tsStatusCode: code,
        source: 'typescript reportWatchStatus',
      });
      return;
    }
    if (STATUS_FOUND_ERRORS.has(code)) {
      const parsed = /Found (\d+) error/.exec(text);
      const errorCount = typeof errorCountArg === 'number' ? errorCountArg : parsed ? Number(parsed[1]) : null;
      const build = state.build;
      const t = now();
      const durationMs = build ? t - build.startedAt : null;
      if (build) build.active = false;
      const succeeded = errorCount === 0;
      if (succeeded) state.lastSucceededAt = t;
      const first = state.firstResultAt === null;
      if (first) state.firstResultAt = t;
      state.lastResultAt = t;
      log(succeeded ? 'COMPILATION_SUCCEEDED' : 'COMPILATION_FAILED', {
        buildId: build ? build.id : null,
        result: succeeded ? 'success' : 'failure',
        errorCount,
        durationMs,
        tsStatusCode: code,
        message: text,
        ...(first ? { initializationGraceMs: graceMs, initializationEndsAt: new Date(t + graceMs).toISOString() } : {}),
        source: 'typescript reportWatchStatus',
      });
      // Nest's rule (WatchCompiler.createWatchStatusChanged): onSuccess() runs when the status text includes "0 errors" — which "Found 10 errors" also does
      if (text.includes('0 errors')) {
        log('ON_SUCCESS_CALLED', {
          buildId: build ? build.id : null,
          inferred: true,
          basis: "Nest calls onSuccess when the watch status text contains '0 errors'; the call itself is not observable",
          statusReportedFailure: !succeeded,
        });
      }
    }
  }

  function wrapReportWatchStatus(original) {
    if (typeof original !== 'function') return original;
    return function reportWatchStatusObserved(diagnostic, ...rest) {
      try {
        onWatchStatus(diagnostic, rest[1]);
      } catch {
        // observation only
      }
      return original.apply(this, [diagnostic, ...rest]);
    };
  }

  function instrumentSystem(system) {
    if (!system || instrumentedSystems.has(system)) return;
    instrumentedSystems.add(system);
    const failed = [];
    if (typeof system.watchFile === 'function') {
      const originalWatchFile = system.watchFile;
      try {
        system.watchFile = function watchFileObserved(filePath, callback, ...rest) {
          const observed = function (fileName, eventKind, ...more) {
            recordFileChange({ source: 'typescript.sys.watchFile', kind: FILE_EVENT_KIND[eventKind] || String(eventKind), filePath: fileName, watchedPath: filePath });
            return callback.call(this, fileName, eventKind, ...more);
          };
          return originalWatchFile.call(this, filePath, observed, ...rest);
        };
      } catch {
        failed.push('watchFile');
      }
    }
    if (typeof system.watchDirectory === 'function') {
      const originalWatchDirectory = system.watchDirectory;
      try {
        system.watchDirectory = function watchDirectoryObserved(directory, callback, recursive, ...rest) {
          const observed = function (fileName, ...more) {
            recordFileChange({ source: 'typescript.sys.watchDirectory', kind: 'directory-event', filePath: fileName, watchedPath: directory, recursive: Boolean(recursive) });
            return callback.call(this, fileName, ...more);
          };
          return originalWatchDirectory.call(this, directory, observed, recursive, ...rest);
        };
      } catch {
        failed.push('watchDirectory');
      }
    }
    if (failed.length > 0) log('WATCHER_ERROR', { scope: 'instrumentation', message: `could not wrap sys.${failed.join(', sys.')}`, source: 'diagnostics' });
  }

  /** Returns an object that behaves as `ts` but whose createWatchCompilerHost observes the system and the status reporter. */
  function wrapTypescript(ts) {
    if (!ts || typeof ts.createWatchCompilerHost !== 'function') return ts;
    const cached = wrappedTypescript.get(ts);
    if (cached) return cached;
    const original = ts.createWatchCompilerHost;
    // Object.create(ts): every other member is read through the prototype (TypeScript's exports are non-configurable getters, so they cannot be reassigned)
    const wrapped = Object.create(ts, {
      createWatchCompilerHost: {
        enumerable: true,
        value: function createWatchCompilerHostObserved(...args) {
          try {
            instrumentSystem(args[2]);
            if (typeof args[5] === 'function') args[5] = wrapReportWatchStatus(args[5]);
          } catch {
            // observation only
          }
          return original.apply(ts, args);
        },
      },
    });
    wrappedTypescript.set(ts, wrapped);
    return wrapped;
  }

  function installFsWatch(fsModule) {
    const original = fsModule.watch;
    if (typeof original !== 'function') return () => {};
    fsModule.watch = function watchObserved(...args) {
      try {
        const listenerIndex = typeof args[1] === 'function' ? 1 : typeof args[2] === 'function' ? 2 : -1;
        if (listenerIndex !== -1) {
          const watched = String(args[0]);
          const listener = args[listenerIndex];
          args[listenerIndex] = function (eventType, fileName, ...more) {
            // a watcher placed on a file reports that file's base name: the path is the watched path itself, not watched/basename
            const full = fileName ? (String(fileName) === nodePath.basename(watched) ? watched : nodePath.join(watched, String(fileName))) : null;
            recordFileChange({ source: 'fs.watch', kind: 'raw-os-event', rawEventType: eventType, filePath: full, watchedPath: watched });
            return listener.call(this, eventType, fileName, ...more);
          };
        }
      } catch {
        // observation only
      }
      return original.apply(this, args);
    };
    return () => {
      fsModule.watch = original;
    };
  }

  function describeCall(name, args) {
    const isShellString = name === 'exec' || name === 'execSync';
    const file = typeof args[0] === 'string' ? args[0] : '';
    const argv = !isShellString && Array.isArray(args[1]) ? args[1].filter((a) => typeof a === 'string') : [];
    const options = [...args].reverse().find((a) => a && typeof a === 'object' && !Array.isArray(a)) || {};
    return { line: [file, ...argv].join(' '), options };
  }

  function taskkillTarget(line) {
    if (!/(^|[\\/\s"'])taskkill(\.exe)?(["'\s]|$)/i.test(line)) return null;
    const pidMatch = /\/pid\s+(\d+)/i.exec(line);
    return { targetPid: pidMatch ? Number(pidMatch[1]) : null, tree: /\s\/t(\s|$)/i.test(line), force: /\s\/f(\s|$)/i.test(line) };
  }

  function isNestChildSpawn(name, line, options) {
    // @nestjs/cli StartAction.spawnChildProcess: spawn(binary, ['--enable-source-maps', 'dist/.../main'], { stdio: 'inherit', shell: true })
    return name === 'spawn' && options.shell === true && /--enable-source-maps/.test(line);
  }

  function observeChild(child, line) {
    const spawnedAt = now();
    const previous = state.child;
    const record = { pid: child.pid, spawnedAt };
    state.child = record;
    const originalEmit = child.emit;
    // emit is replaced instead of adding listeners: Nest calls removeAllListeners('exit') on the previous child, which would also remove ours
    child.emit = function emitObserved(eventName, ...rest) {
      try {
        if (eventName === 'spawn') {
          log('CHILD_STARTED', {
            childPid: child.pid,
            childPpid: pid,
            startupMs: now() - spawnedAt,
            role: 'shell wrapper of the API (cmd.exe / sh); the node process of the API is its child and is not visible to these hooks',
            command: sanitizeCommandLine(line),
            previousChildPid: previous ? previous.pid : null,
            source: 'child_process.spawn event',
          });
        } else if (eventName === 'exit') {
          const [code, signal] = rest;
          log('CHILD_EXITED', {
            childPid: child.pid,
            exitCode: code ?? null,
            signal: signal ?? null,
            aliveMs: now() - spawnedAt,
            wasTrackedChild: state.child ? state.child.pid === child.pid : false,
            replacedByPid: state.child && state.child.pid !== child.pid ? state.child.pid : null,
            result: code === 0 ? 'clean-exit' : 'non-zero-or-signal',
            source: 'child_process exit event',
          });
          if (state.child && state.child.pid === child.pid) state.child = null;
        } else if (eventName === 'error') {
          log('WATCHER_ERROR', { scope: 'child-process', childPid: child.pid, message: sanitizeText(String(rest[0] && rest[0].message)), source: 'child_process error event' });
        }
      } catch {
        // observation only
      }
      return originalEmit.call(this, eventName, ...rest);
    };
  }

  function wrapChildProcessFunction(cp, name) {
    const original = cp[name];
    if (typeof original !== 'function') return;
    cp[name] = function childProcessObserved(...args) {
      const nested = insideExec > 0;
      // Phase 1 (observation, best-effort): only logs and decides whether the returned child must be observed. It never calls `original`.
      let childLineToObserve = null;
      try {
        if (!nested) {
          const { line, options } = describeCall(name, args);
          const kill = taskkillTarget(line);
          if (kill) {
            const tracked = state.child;
            log('CHILD_TERMINATION_REQUESTED', {
              via: name,
              requesterPid: pid,
              requesterPpid: ppid,
              targetPid: kill.targetPid,
              tree: kill.tree,
              force: kill.force,
              targetIsTrackedChild: Boolean(tracked && kill.targetPid === tracked.pid),
              trackedChildPid: tracked ? tracked.pid : null,
              sinceLastSucceededBuildMs: state.lastSucceededAt === null ? null : now() - state.lastSucceededAt,
              command: sanitizeCommandLine(line),
              callerFrames: callerFrames(),
              source: `child_process.${name}`,
            });
          } else if (isNestChildSpawn(name, line, options)) {
            log('CHILD_SPAWN_REQUESTED', {
              via: name,
              requesterPid: pid,
              previousChildPid: state.child ? state.child.pid : null,
              command: sanitizeCommandLine(line),
              callerFrames: callerFrames(),
              source: `child_process.${name}`,
            });
            childLineToObserve = line;
          }
        }
      } catch {
        // observation only
        childLineToObserve = null;
      }
      // Phase 2: the original is invoked exactly once. Its exception (if any) propagates untouched and is never retried.
      let result;
      insideExec += 1;
      try {
        result = original.apply(this, args);
      } finally {
        insideExec -= 1;
      }
      // Phase 3 (observation, best-effort): a failure here cannot alter or repeat the original call; the original result is returned as is.
      if (childLineToObserve !== null) {
        try {
          if (result && typeof result.pid === 'number') observeChild(result, childLineToObserve);
        } catch {
          // observation only
        }
      }
      return result;
    };
  }

  function installChildProcess(cp) {
    const names = ['spawn', 'exec', 'execFile', 'execSync', 'execFileSync', 'spawnSync', 'fork'];
    const originals = new Map(names.map((n) => [n, cp[n]]));
    for (const name of names) wrapChildProcessFunction(cp, name);
    return () => {
      for (const [name, fn] of originals) if (fn) cp[name] = fn;
    };
  }

  return {
    state,
    classifyPath: (p) => classifyPath(p, repoRoot),
    onWatchStatus,
    wrapReportWatchStatus,
    instrumentSystem,
    wrapTypescript,
    installFsWatch,
    installChildProcess,
    splitCommandLine,
  };
}

module.exports = { createDiagnostics, classifyPath, pathClass, DEFAULT_INITIALIZATION_GRACE_MS, MODIFIED_RECENTLY_MS };
