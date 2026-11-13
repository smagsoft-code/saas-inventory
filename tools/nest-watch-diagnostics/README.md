# nest-watch-diagnostics

Diagnostic instrumentation for `nest start --watch` (INC-B54-02: the API process is recreated although no watched file changed).
It **observes**; it never changes how Nest, TypeScript or the API behave. It is **not active** unless it is started explicitly as below.

## What it records

One JSON object per line (JSONL), UTC timestamps with milliseconds, in
`scratchpad/diagnostics/nest-watch/nest-watch-<runId>.jsonl` (git-ignored; outside `apps/api/src`, `apps/api/dist`, `packages`,
`database`, `tools/pg-verify` and `node_modules` — the preload refuses any directory inside them). When a file reaches 5 MiB the log
continues in `…<runId>.2.jsonl`, `.3.jsonl` … up to 20 files; **nothing is ever deleted**, and older runs are left alone.

Every record has: `ts`, `seq`, `event`, `runId`, `pid`, `ppid`, `after` (the `seq` of the previous record — the correlation chain), and,
where they apply, `buildId`, `result`, `durationMs`, `path`, `source`.

| Event                                          | Source (how it is known)                                                                                                                                                                  | Direct / inferred                                                                              |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `WATCHER_STARTED`                              | preload, at start (argv sanitised, no environment)                                                                                                                                        | direct                                                                                         |
| `FILE_CHANGE_DETAILS`                          | `sys.watchFile` / `sys.watchDirectory` callback of TypeScript, and the raw `fs.watch` listener                                                                                            | direct (an event _delivered to a watcher_; it does not say it caused a rebuild)                |
| `FILE_CHANGE_DETECTED`                         | TypeScript status 6032, with the REAL paths (post-initialization) seen since the previous compilation, the initialization and unknown-origin counts, `triggerPathKnown` and `triggerKind` | direct status; the _trigger_ is an association by time                                         |
| `COMPILATION_STARTED`                          | TypeScript status 6031 / 6032                                                                                                                                                             | direct                                                                                         |
| `COMPILATION_SUCCEEDED` / `COMPILATION_FAILED` | TypeScript status 6193 / 6194 and its error count                                                                                                                                         | direct                                                                                         |
| `ON_SUCCESS_CALLED`                            | Nest runs `onSuccess` when the status text contains `0 errors`                                                                                                                            | **inferred** (`inferred: true`; also marks `statusReportedFailure` for e.g. "Found 10 errors") |
| `CHILD_TERMINATION_REQUESTED`                  | a `taskkill /pid N …` passed to `child_process.exec*/spawn*` (target, requester, tree/force, whether it is the tracked child, call-site frames)                                           | direct                                                                                         |
| `CHILD_EXITED`                                 | `exit` of the shell that Nest spawned (exit code, signal, alive time)                                                                                                                     | direct                                                                                         |
| `CHILD_SPAWN_REQUESTED` / `CHILD_STARTED`      | Nest's `spawn(..., { shell: true })` of `--enable-source-maps dist/main`                                                                                                                  | direct                                                                                         |
| `WATCHER_ERROR`                                | an `error` event of the child, or a hook that could not be installed                                                                                                                      | direct                                                                                         |
| `WATCHER_STOPPED`                              | `process.on('exit')` of the watcher, with log statistics                                                                                                                                  | direct (absent after a hard kill)                                                              |

## What can and cannot be known

- **The file that triggered a recompilation is not given by TypeScript.** The log records every event delivered to its watchers.
  `triggerPathKnown: true` means "a CONCRETE path was delivered after initialization and before this compilation", not "this one caused
  it". It is `false` — with `triggerKind` saying why — when only events without a path (`unknown-origin-events-only`), only initialization
  events (`initialization-events-only`) or no event at all (`none-observed`) preceded it. That last case is the evidence that separates
  "a file changed" from "TypeScript rebuilt on its own".
- **Initialization (diagnostics version 2).** TypeScript has no "watchers established" callback, and in the real run of Block 5.8, 142
  records (71 without a file name) arrived 36–124 ms after the first `Found 0 errors`, none followed by a rebuild. Records are therefore
  classified by time: `phase: "initialization"` from the start until the first compilation result **plus 2000 ms** (`[result, result + 2000)`;
  the end instant itself is `running`), `phase: "running"` afterwards. The window is internal (`initializationGraceMs`, no environment
  variable). Initialization records are **never dropped**: they keep their own `FILE_CHANGE_DETAILS` line (`pendingForBuild: null`), and the
  next `FILE_CHANGE_DETECTED` lists them apart (`initializationEvents`, `initializationConcretePaths`) but they cannot make `triggerPathKnown`
  true. A real edit made inside the first two seconds is therefore visible in the log but reported as not-a-known-trigger (a false negative that
  is deliberate: the alternative attributes a rebuild to start-up noise).
- **Two layers, one event.** One operating-system event normally produces two records: the raw `fs.watch` listener (`layer: "raw"`) and the
  callback TypeScript hands to its own watcher (`layer: "typescript"`). `FILE_CHANGE_DETECTED.realByLayer` counts both; `paths` is de-duplicated.
  An event without a file name has `origin: "unknown"` and `path: null`; it is counted in `unknownOriginEvents` and never becomes a path.
  For a watcher placed on a file, Node reports only the base name, so the path is the watched file itself.
- **Events are not changes.** On Windows an event can be produced by something that only reads a file, and in the real run bursts of hundreds
  of events followed every compilation. `msSinceLastResult` on each record lets a burst right after a compilation be told apart offline; the
  classification does not treat those bursts specially (only the start-up one), so `triggerPathKnown` can still be `true` after a
  post-compilation burst.
- **Disk state (diagnostics version 3).** Every concrete path gets a read-only `stat` at the moment of the event (cached one second, at most 300
  per 10 s, never throws): `disk.mtime`, `disk.ctime`, `disk.ageMs` and `disk.modifiedRecently` (written within the last 60 s). `FILE_CHANGE_DETECTED`
  adds `diskVerdict` (`modified` / `unmodified` / `mixed` / `unverified` / `not-applicable`), the three counts, `pathClasses` and
  `configFileEvents`. `unmodified` means the watcher was told about files that had not been written, i.e. the rebuild followed an event that was
  not a change. `triggerPathKnown` keeps its meaning (a path was delivered); read it together with `diskVerdict`. Configuration files
  (`package.json`, `tsconfig*.json`) are classified apart (`config:*`): in the real run TypeScript rebuilt after an event about one of them in every
  case, while hundreds of `.d.ts` events did not rebuild anything, and an isolated experiment showed that rewriting a `package.json` with the same
  content rebuilds whereas rewriting a `.ts` with the same content does not (TypeScript compares content for sources, not for these files).
- Events about the log directory (or an ancestor of it) are counted (`selfEventsSuppressed…`), never logged, so the log cannot feed itself.
- The `node` process of the API is the child of the shell that Nest spawns; only the shell's pid (`CHILD_STARTED.childPid`) is visible. Take
  a read-only process snapshot (CIM) before and after to resolve the node pid.
- `process.kill` / POSIX `tree-kill` paths are not observed (Windows `taskkill` only), and a hard kill of the watcher leaves no `WATCHER_STOPPED`.
- Who _else_ runs `taskkill` on the machine (INC-B54-01, accepted risk) is outside this tool: it sees only commands issued **by the watcher process**.

## Activation (needs its own authorization — not part of this block)

Replace the current watcher's start-up; do not start a second API. From `apps/api` (PowerShell), the same command `pnpm dev` runs, with the preload:

```powershell
node --require ..\..\tools\nest-watch-diagnostics\preload.cjs node_modules\@nestjs\cli\bin\nest.js start --watch
```

The preload activates only in the process running `nest.js start --watch` (anywhere else it returns at once). Options (all optional):
`NEST_WATCH_DIAG_DIR` (another log directory, still validated), `NEST_WATCH_DIAG_RAW_FS=0` (no raw `fs.watch` events),
`NEST_WATCH_DIAG_MAX_BYTES`. No environment variable is ever logged.

To stop observing, start the watcher again without `--require`. Nothing else was changed.

## Reading a run

```powershell
node tools\nest-watch-diagnostics\summarize.cjs scratchpad\diagnostics\nest-watch            # every run; add --run <runId> to select one
```

Correlate with the verifier by timestamp: `COMPILATION_STARTED` / `FILE_CHANGE_DETECTED` → `ON_SUCCESS_CALLED` (inferred) →
`CHILD_TERMINATION_REQUESTED` → `CHILD_EXITED` → `CHILD_SPAWN_REQUESTED` → `CHILD_STARTED` follows one chain through `after`.

## Tests

```powershell
node --test "tools/nest-watch-diagnostics/test/*.test.cjs"
```

Isolated: they never start Nest, the API or PostgreSQL, and never run `taskkill`. One test drives the real TypeScript watch program on a
throw-away project in the operating-system temp directory (it needs the copy of `typescript` installed for `apps/api`).
