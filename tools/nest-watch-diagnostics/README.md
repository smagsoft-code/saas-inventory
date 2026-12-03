# nest-watch-diagnostics

Diagnostic instrumentation for `nest start --watch` (INC-B54-02: the API process is recreated although no watched file changed).
It **observes**: it is not meant to change how Nest, TypeScript or the API behave, but it patches `Module._load`, `child_process` and `fs.watch` and does synchronous file-system work
inside the watcher's own callbacks (see "Cost" below), so it cannot be claimed to leave timing untouched. It is **not active** unless it is started explicitly as below. It is an
instrumentation aid for INC-B54-02, which **remains open**: nothing here identifies or proves a cause.

## What it records

One JSON object per line (JSONL), UTC timestamps with milliseconds, in
`scratchpad/diagnostics/nest-watch/nest-watch-<runId>.jsonl` (git-ignored). **Allowlist:** the preload writes only inside the canonical destination of `<repo>/scratchpad`. The destination is resolved to its canonical
form first (the deepest existing ancestor through `realpath`, so symlinks, junctions and Windows 8.3 aliases are followed, then the missing segments are re-appended) and must be
inside the canonical `<repo>/scratchpad`; anything else — a link that leads out, a path that cannot be verified, `.dev-pgdata`, `.verify-pgdata`, `.git`, `apps/api`, `packages`, `database`,
`tools/pg-verify` and `node_modules` — is refused at start-up and the preload **does not activate** (fail closed at that moment). A directory that does not exist yet is accepted **if it
would lie inside `<repo>/scratchpad`**, and is then created one segment at a time (see below). If `scratchpad` is itself a link, it is followed, but never into the repository or one of its
ancestors; a link to a directory on another disk is followed, so writing outside the repository (including trees other tools watch) is then up to whoever created that link. A
`NEST_WATCH_DIAG_DIR` outside `scratchpad` used to be accepted and is now refused.

**Destination guard (`createDestinationGuard` in `preload.cjs`).** `preload.cjs` hands the logger a guarded file-system object and a `validateDir`, and the logger works on the **canonical**
destination that was validated before the first write, never on the textual path that was asked for (`WATCHER_STARTED.logDirCanonical`; the canonical form is resolved a second time after the allowlist check, and the full check runs again before the first directory is created). The destination is verified: at start-up; before the first directory is created
and around every created segment (the directory is created **one missing segment per call, never with `recursive: true`**, each segment re-validated first and checked afterwards to be a plain
directory at the expected place, and the walk stops at the first failure); **before every append** (the canonical form of the destination must be unchanged since activation, and the log file is
opened by descriptor and checked again before anything is written); and **before every rotation** (a fresh full validation before each new file). Each check has three outcomes:

- **valid** — the operation goes ahead.
- **invalid** — a discrepancy treated as verified (the canonical path changed, a link or a non-directory where a plain directory was expected, a file name outside the destination, or an `ELOOP` / `ENOTDIR` / `EMLINK` error code). The three error codes are **inferred from the code of the error, not observed as real operating-system errors** in this work.
  The guard becomes invalid **for good**: nothing more is created or written, one warning is printed, and `stats().disabled` is `dir-invalid` with `destinationInvalidated` giving the reason.
- **unverifiable** — the check itself could not be completed (`EBUSY` because of an antivirus or a held handle, `EPERM`, `EACCES`, any unknown error). **That operation is refused** (the guard's own checks never
  let a write through on an unverifiable destination; see the residual risks below), but nothing is switched off: the record is dropped, the next record verifies again and continues if the destination is
  verifiable again. It is reported apart (`stats().transientRefusals`, `stats().destinationUnverifiable`) and never as `dir-invalid`. The logger prints **one such warning per run** (its set of already-warned
  messages is never cleared). There is **no limit** on consecutive unverifiable refusals (an earlier limit of 50 was removed by owner decision and was not replaced by another): while the destination
  cannot be verified every record is refused and each one repeats the verification, with synchronous system calls, until it succeeds or a verified discrepancy invalidates the guard (the extra cost of that
  repetition is not measured). `stats().destinationUnverifiable.streak` only counts the refusals since the last success.
  Real write failures that occur while appending (for example `ENOSPC`, `EIO`, `EMFILE`) are classified the same way (unverifiable), so they do not count towards the logger's
  5-consecutive-write-errors limit; a partial write followed by an error can leave a line without its newline, and the next record is then appended to it.

`diagnosticsVersion` is **4**; `WATCHER_STARTED` also carries `logDirCanonical` and a `destinationGuard` description. When the guard has become invalid, `WATCHER_STOPPED` is not written either (its final
counters are lost; only the stderr warning remains). **Start-up is not recoverable:** if the destination cannot be verified when the preload starts, it does not activate at all (`disabled: … unverifiable`).
Only the first `mkdir`, the rotations and the appends retry. If the very first record (`WATCHER_STARTED`) is refused for a transient reason, `seq` starts above 1 and the record is **re-emitted at most once**,
right after the first record that is successfully written (`createStartedGate` in `preload.cjs`). The re-emitted record keeps the original fields and adds `reemitted: true` and `originalTs`, the instant of the
first (refused) attempt; its own `ts` stays the instant it was actually written, so `ts − originalTs` is how long the start was missing. It is never re-emitted after that and the session is not restarted; if the
re-emission itself is refused nothing is written for it and it is attempted again after the next successful record ("at most once" counts records that are WRITTEN: the attempts can be several, one after each successful record until one is written, plus the single attempt of the exit path). If the guard is invalidated before any write, if no record is ever written, or after a hard kill, nothing is re-emitted.
**Order and exit.** At exit the preload makes **one** attempt to write a pending `WATCHER_STARTED` and **one** attempt to write `WATCHER_STOPPED`, each protected on its own: an exception in the first never prevents
the second, and neither reaches the process. The `WATCHER_STOPPED` fields (including `logStats`) are built **after** the first attempt, so the statistics describe what really happened. A re-emitted start therefore never
follows a stop. If the start attempt is refused, `WATCHER_STOPPED` is written with **no** `WATCHER_STARTED` in the log at all and nothing is re-emitted afterwards; a refused `WATCHER_STOPPED` is not retried.
If anything throws, the exit code of the process is not touched, **one** stderr line names the failing attempt and the error class (`started: …`, `stopped: …`, `handler: …`; for an `Error` instance its string `code` or its
`name`, for any other thrown value only the word `error`; the message is never printed, and for a value that is not an `Error` no property is read for the label: the `instanceof` test itself can run the trap of a hostile `Proxy`, and that is caught), and nothing is written to the log from a catch. The label comes from a function that cannot throw (`errorLabel`: each property is read at most once, cut to 200
characters before it is filtered, only `[A-Za-z0-9_]` is kept and at most 40 characters; a getter that throws, a hostile or revoked `Proxy`, an enormous name or one full of escape sequences give `error` or a
harmless word, never a second exception).
**A missing `WATCHER_STOPPED` can therefore mean:** a hard kill; a destination that could not be written; the logger switching itself off (at its file limit or after repeated write errors, which stops every later record, `WATCHER_STOPPED` included); `WATCHER_STOPPED` itself refused; an exit handler that failed (only stderr says so); or a log that was cut.
A re-emitted start can land in a later rotated file than records written before it. The markers `reemitted` and `originalTs` are placed first among the fields because the logger keeps at most 100 keys per object and
drops the rest. **Limit:** a re-emission whose record exceeds the logger's line limit is written truncated (`truncated: true`, fields dropped), so it loses `reemitted` and `originalTs` and looks like an ordinary start;
`summarize.cjs` labels such a start `start (uncertain)`. The real `WATCHER_STARTED` (about 14 fields) is far below that limit; the case is covered by a test, not observed.
`after` is the `seq` of the last record actually written, so a dropped record leaves a gap in `seq` but not a broken chain; a refused record also burns its own `seq`, so `seq` has gaps between written records too (not only
before the first one). A partial write followed by an error leaves a fragment without its newline (covered by a test), and the next record appended is concatenated to it, so that one line is not valid JSON: that next record can
be the re-emitted `WATCHER_STARTED`. A reader must not assume `WATCHER_STARTED` is the first line of the first file, nor that `WATCHER_STARTED.ts` is when the watcher started.
**Reading the start of a run:** use `originalTs` when `reemitted` is true, never `ts`. `WATCHER_STOPPED.uptimeMs` is `process.uptime()`: it is measured since the **process** started (a little before the preload was activated)
and from a monotonic clock, whereas every `ts` is wall-clock, so the two agree only approximately. When `WATCHER_STARTED` is absent the start is unknown (`WATCHER_STOPPED.ts` minus `uptimeMs` gives an estimate of the
process start, and only if the stop was written). Events that occurred while the destination could not be verified are **not in the log**; the counters in `WATCHER_STOPPED.logStats` (`dropped`, `transientRefusals`) say how many
records were lost, not which, and gaps in `seq` are the only other trace. If `ts` of a re-emitted start is earlier than its `originalTs` (clock skew or a damaged record) there is no meaningful delay.
`stats().destinationInvalidated` is present only when the guard became invalid through a discrepancy treated as verified.

**Residual risks, not eliminated — this is an additional safeguard, not a security boundary, and it assumes a non-hostile same-user environment:**

- **TOCTOU.** A check is a point-in-time answer. A path component replaced by a link between a check and the next system call is not prevented. Intermediate components can never be pinned from Node:
  an intermediate directory swapped for a junction right before a `mkdir` can leave one empty, predictably named directory at the wrong place (it is detected afterwards and nothing is ever deleted),
  and a swap of an ancestor between the check and the open can divert a line.
- **Empty file before detection.** A file created through a swapped ancestor exists (empty) before anything can notice. The descriptor checks (`fstat`, link count) cannot see a changed path; the detector is the
  `quickProblem()` run **after** the open, and only if the swap is still in place at that moment (a swap made and undone between the open and that check can still divert a line). Creating an empty directory
  or file inside a path that Nest/TypeScript watch could itself trigger the recompilation under investigation (INC-B54-02), which is why the destination is confined to `<repo>/scratchpad`. New files are created with `O_CREAT|O_EXCL` and existing ones are opened without
  `O_CREAT`, which narrows but does not remove this. That `O_EXCL` does not follow a link at the final name is POSIX behaviour; **on Windows it is not verified** here. No test proves that `O_EXCL` or `O_NOFOLLOW` refuse a link at the final name, nor the race in which the name appears
  between the `lstat` and the open (`EEXIST`); tests that create new files through the real guard do open with the real `O_CREAT|O_EXCL` of the platform they run on, and the flag construction is otherwise only checked with a fake `fs`.
- **Windows.** `O_NOFOLLOW` is not available there (it is absent from `fs.constants` or is `0`; not checked on this machine, and the code works with either): the final component is covered by the `lstat` before and after the open and by the descriptor checks only, and the dev/ino comparison of the
  opened file with its name is skipped (it runs only outside win32), so a window remains. On POSIX the guarantee depends on the platform and on the flags Node exposes. Paths are compared
  case-insensitively on win32 with a lower-casing, not NTFS's exact folding, so an exotic spelling (`\\?\`, case-sensitive directories) can be refused (fail closed) or, rarely, accepted for a different directory.
- **Known limits of "verified discrepancy is permanent".** `ELOOP`, `ENOTDIR`, `EMLINK` (according to POSIX/BSD documentation, what `O_NOFOLLOW` reports on some systems for a link at the final name; not observed here) and an ancestor that is a link or not a directory
  are invalid at once. Test coverage of those codes is narrow: only `ELOOP` is injected (P21, P27, through a faked `realpath`); no guard test injects `ENOTDIR` or `EMLINK`, and no test ever produces a real
  operating-system code (a junction loop on Windows may report a different code, which would then be only unverifiable). An `ENOTDIR` that appears because a directory was replaced by a file while the guard was running
  would be treated as permanent (an inference from the error code, not observed); a plain concurrent deletion normally gives `ENOENT`, which is only unverifiable (what Windows returns in that case was not observed, and if it mapped a deletion to `ENOTDIR` that would
  also end up permanent). A permanent state fails closed and is recovered only by restarting the watcher. P26 exercises only the `lstat` made before the open (a final component that
  is a junction, skipped where one cannot be created); no test exercises a real `O_NOFOLLOW` on POSIX. A dangling link met while resolving the destination
  (`ENOENT` after the name was found) cannot be told apart from a concurrent deletion and is only _unverifiable_: with a link that stays dangling, every record is refused for the rest of the run (nothing is written, the verification is repeated each time, and nothing ever marks it invalid). These are **pending limitations**, not corrected.
- **Cost.** Every record now does several synchronous system calls (`lstat`, `realpath`, `open`, `fstat`, `lstat`, the checks twice) inside the watcher's own callbacks. That cost is **not measured**; do not assume it
  is negligible when reading timing out of a run.

When a file reaches 5 MiB the log continues in `…<runId>.2.jsonl`, `.3.jsonl` … up to 20 files; **nothing is ever deleted by this tool**, and older runs are left alone.

Every record has: `ts`, `seq`, `event`, `runId`, `pid`, `ppid`, `after` (the `seq` of the previous record actually written — the correlation chain; a record dropped by the destination guard leaves a gap in `seq`), and,
where they apply, `buildId`, `result`, `durationMs`, `path`, `source`.

| Event                                          | Source (how it is known)                                                                                                                                                                  | Direct / inferred                                                                              |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `WATCHER_STARTED`                              | preload, at start; if the start was refused it may be re-emitted at most once (single attempt at the latest before `WATCHER_STOPPED`) with `reemitted` and `originalTs`, and it can be absent (argv sanitised, no environment) | direct                                                                                         |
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

- **No guarantee of completeness or of cause.** This tool is instrumentation: it does not guarantee that every event is recorded (records can be refused, dropped or lost to a hard kill, and the preload can fail to
  activate) nor that the cause of a process re-creation can be reconstructed from what it records. Every limit listed in this document is a known limitation, not a security guarantee; INC-B54-02 stays open until
  evidence is obtained in a real, authorized run of Nest.
- **The file that triggered a recompilation is not given by TypeScript.** The log records every event delivered to its watchers.
  `triggerPathKnown: true` means "a CONCRETE path was delivered after initialization and before this compilation", not "this one caused
  it". It is `false` — with `triggerKind` saying why — when only events without a path (`unknown-origin-events-only`), only initialization
  events (`initialization-events-only`) or no event of any class (`none-observed`) preceded it. `self-events-only` is returned when the only events were
  about the log directory or an ancestor of it (suppressed from the queue; the ancestor case may be a real change and is **unattributed**, not shown to be caused by the log), and
  `none-observed` only when **no event of any class** reached the hooks — never when self events were suppressed. `triggerKinds` lists every class present (`path`, `unknown-origin`,
  `initialization`, `self-inside`, `self-ancestor`), so a mixed case keeps all of them, and the self counts and a sample of the ancestor paths are reported next to it. All of this
  describes what the hooked channels delivered; it is not a statement about channels that are not hooked and **not** a proof of cause.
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
- Events about the log directory (or an ancestor of it) are counted (`selfEventsSuppressed…`, split into `selfInside…` and `selfAncestor…`), never logged one by one, so the log cannot feed itself; they are reported in the classification above (per rebuild, from the first file-change rebuild on; the lifetime total is in `WATCHER_STOPPED`). Counts are records, so one operating-system event can count twice (one per layer).
- The `node` process of the API is the child of the shell that Nest spawns; only the shell's pid (`CHILD_STARTED.childPid`) is visible. Take
  a read-only process snapshot (CIM) before and after to resolve the node pid.
- `process.kill` / POSIX `tree-kill` paths are not observed (Windows `taskkill` only), and a hard kill of the watcher leaves no `WATCHER_STOPPED`.
- Who _else_ runs `taskkill` on the machine (INC-B54-01, accepted risk) is outside this tool: it sees only commands issued **by the watcher process**.

## Activation (needs its own authorization — not part of this block)

Activating the preload means **stopping the `nest start --watch` watcher and the development API that are already running and starting that same command again with the preload**
(the existing watcher is restarted; it is not replaced by another tool). **Never run a second API in parallel.** The real activation needs the operator's explicit authorization, and this
document only describes it: it does not start, stop or restart anything. From `apps/api` (PowerShell), the same command `pnpm dev` runs, with the preload:

```powershell
node --require ..\..\tools\nest-watch-diagnostics\preload.cjs node_modules\@nestjs\cli\bin\nest.js start --watch
```

**Normal activation:** the preload activates only in the process whose `argv[1]` ends with `@nestjs/cli/bin/nest.js` and whose arguments include `start` and `--watch` (or `-w`);
anywhere else it returns at once.

**Forced activation — `NEST_WATCH_DIAG_FORCE=1`:** the preload also activates when this variable is set to exactly `1`, **in any Node process that loads it**, whatever its arguments. It
exists for the tests, which run a throw-away process; it is not part of the normal flow. Precautions: never export it in your shell profile or in `NODE_OPTIONS`-based setups (every Node
process that loads the preload — `pnpm`, `tsc`, the API child — would patch `Module._load`, `fs.watch` and `child_process` and write its own log); set it only for a single command; the
allowlist and the other safeguards still apply. Other options (all optional):
`NEST_WATCH_DIAG_DIR` (another log directory, which must still pass the allowlist: inside `<repo>/scratchpad`), `NEST_WATCH_DIAG_RAW_FS=0` (no raw `fs.watch` events),
`NEST_WATCH_DIAG_MAX_BYTES`. The environment is never dumped and no variable is read in order to be logged, **but values that come from it can appear in the log**: `logDir` is the **requested** directory: the
textual path of `NEST_WATCH_DIAG_DIR` when it is set, or of the default directory otherwise, made absolute but with its links **not** resolved, and it is the one that appears in the messages; `logDirCanonical` is the
**canonical destination that was validated** and the only one the logger writes to, so the two can differ (a link, a junction, an 8.3 name, a different case) and only `logDirCanonical` says where the records went, `rawFsEvents` reflects `NEST_WATCH_DIAG_RAW_FS`, and `WATCHER_STARTED` records `cwd`, `argv` and `execArgv`, which can contain user names
and paths. Command lines are recorded after a heuristic sanitiser (`lib/sanitize.cjs`: names that look like secrets, JWT-like and long tokens, credentials inside URLs and `NAME=value` assignments are redacted). It is a
denylist, not a guarantee: a short positional secret, a secret under an ordinary name, or a sensitive key whose value is not a string is **not** redacted. Do not run the watcher with a secret on its command line
and expect this log to be safe to share.

**A failed activation.** If something fails after the hooks were installed (for example `process.cwd()` throws because the directory was deleted, or `Module._load` cannot be assigned), the activation takes back what **it**
installed, **one step at a time**: the `exit` listener, `Module._load`, `fs.watch` and each `child_process` function. A step that fails never stops the next ones, and each hook is touched only while it is still the one this
activation put there (identity). The single stderr line says exactly what happened to each hook: `hooks removed: …` (restored, and checked after the assignment); `left alone because they are no longer the ones this
activation installed (something else replaced them): …`; `left alone because an installer failed half way and who owns the change cannot be established: …`; and `restoration FAILED: … (error class)`, which is never
reported as a restoration. Only when everything was restored does it say so, and it then lists what was removed (`(removed: …)`). A hook that was never installed is not mentioned (a failed assignment to `Module._load`
is not an installation: the flag is set only after it succeeds). **The exit listener** is judged by the real list of listeners (`process.listeners('exit')`), never by the order of the code: registration is verified right after
`process.on`, and a registration that returns normally but leaves our handler out of the list is a failure of the activation (without that listener there would be no `WATCHER_STOPPED`). In the rollback, finding our handler
in the list (a function created inside `activate`, which no module holds unless it intercepts `newListener`, which receives it) identifies it as ours: it is removed and the list is read again to check it is gone (`restored`), and if it is still there that is `restoration FAILED`; not finding it means it never
got installed or someone else already took it away, and it is **not** claimed as restored; a list that cannot be read is `unknown` (left alone). Listeners of other modules are never touched. **Order of the activation:** hooks (`child_process`, `fs.watch`, `Module._load`), then the exit listener (registered and verified), and only then `WATCHER_STARTED`. If the listener cannot be registered or
verified, the activation fails **before** any `WATCHER_STARTED` is written: the hooks are taken back and, when every one of them was restored, neither a record nor the log directory is created (a hook reported as left alone or `unknown`, see below, stays installed and can still log, with no `WATCHER_STARTED` and no exit listener; that case is not prevented), so `summarize.cjs` never sees a start that nothing could close
(the earlier order wrote `WATCHER_STARTED` first and could leave exactly that). A failure after the listener (for example while the fields of `WATCHER_STARTED` are built) also writes nothing and removes the listener again.
This is an ordering, not a delivery guarantee: records can still be refused or dropped, and a hard kill still leaves no `WATCHER_STOPPED`. The `replaced` state cannot arise for the exit listener because its rollback step has no such branch: it only checks whether our own handler is in the list (code of this activation does still run after the verification, namely
building and writing `WATCHER_STARTED`, and a failure there is rolled back).
**`Module._load`** is classified from what it is at rollback time: our wrapper still there → removed and checked (`restored`); already equal to the original (someone else put it back) → nothing to do, **not**
`replaced` and not listed; a different function → a foreign wrapper, **left alone** (`replaced`); its value cannot be read → `unknown`, left alone; our wrapper there but the assignment throws or has no effect →
`restoration FAILED`. `fs.watch` and each `child_process` function follow the same rule. This is not a redesign of the wrappers: a wrapper chained on top of ours is still reported as left alone. The restore functions of `lib/hooks.cjs` and the `restore()` of the object that `activate()` returns are **not** used: both restore unconditionally and could remove a hook that someone else installed
afterwards. Nothing global is cleaned, and hooks installed by other code **before** the activation are never touched. The report lines of the rollback, of the exit handler and of the module-level start-up are written through one function (`writeStderr`) that cannot throw and returns `false` if `write()` threw. `true` means only
that `write()` did not throw, **not** that the text was delivered: an asynchronous error (a closed pipe, for example) arrives later as an event and is not observed. Two other writes call `process.stderr.write` directly,
each inside its own `try/catch`: the default `stderr` of the destination guard and the reporter of the logger. A **synchronously** throwing `write()` never prevents the rollback, never changes the exit code and is never retried (an asynchronous stream error, such as EPIPE on a closed stderr, is not handled by this
function, and what Node does with it was not tested, so "the exit code is not affected" is not claimed for that case); the failure
of the exit handler is recorded as reported only when `write()` did not throw. Covered by tests: a failure after the install, a failing step among independent ones (`fs.watch`, then `Module._load`), a replaced
`child_process.spawn`, a replaced `Module._load` and `fs.watch`, a failing assignment to `Module._load`, a throwing `stderr.write` at its call sites, and, for the exit listener (P61–P68, each showing the intermediate
state): registration that took effect and then threw, registration that threw before doing anything, a silent no-op registration, foreign listeners before and during the activation left alone, an unreadable list
(`unknown`), a removal that fails (does nothing, or throws) and a listener taken away by someone else. P69–P73 cover the order against `WATCHER_STARTED` (observed from inside the process at the moment of the registration, and from the parent on the log afterwards), the absence of a `WATCHER_STARTED` and of the log directory after each kind of registration failure, the normal `WATCHER_STARTED` / `WATCHER_STOPPED` pair on success, and the five `Module._load` cases above. P54–P58 fail after the listener exists (P58 before it, and says so), so P54–P57 do exercise its removal; each one states the intermediate state it observes. **Not** covered: an installer failing half way (`installChildProcess` / `installFsWatch` themselves throwing), `NEST_WATCH_DIAG_RAW_FS=0`, a wrapped TypeScript module (the preload does
not load TypeScript during its own activation), and a hook chained on top of ours, which stays alive without an exit handler (it is reported as left alone). The list of `child_process` functions that the rollback
compares is checked against the one in `lib/hooks.cjs` by a test: a consistency safeguard, not a guarantee that every way of invoking or aliasing those functions is covered.

To stop observing, start the watcher again without `--require`. Nothing else was changed.

## Reading a run

```powershell
node tools\nest-watch-diagnostics\summarize.cjs scratchpad\diagnostics\nest-watch            # every run; add --run <runId> to select one
```

**Usage syntax** (abstract notation, not a command to paste: `<...>` marks what you supply, `|` means "or", `...` means "more than one"): `summarize.cjs <log dir | .jsonl file>... [--run <runId>]`. This is the line the command line
prints itself when it is called with no input.

**Inputs.** Every argument is a directory or a `.jsonl` file, and several can be given. In a **directory** only the entries whose name ends in `.jsonl` (lower case, not recursive) are read; the other entries (a text file, a
sub-directory) are ignored without error. A file given **directly** is read only if its name ends in `.jsonl`; any other direct file is not read and is reported. A path that does not exist, an entry that cannot be read
and a damaged line never stop the other inputs: what could be read is summarised and what could not is listed under **Input problems**. Each file is read whole into memory, and the same file given twice (or directly and
through its directory) is read twice, so its records appear twice. `--run <runId>` keeps only the records whose `runId` is that string (a numeric `runId` cannot be selected); it does not filter the problems, which are
about the inputs, not about a run. `--run` with no value (as the last argument) or with an empty value applies **no filter** and prints **no warning**.

**Input problems.** A section printed after the builds, only when something went wrong: `Input problems (the summary above uses only the records that could be read):` followed by one line per kind and file, `kind (CODE): file`, where the `(CODE)` segment appears **only** for the kinds that carry an error code
(`input-missing`, `input-error`, `directory-error`, `file-error`); the others (`not-a-log-file`, `not-a-file-or-directory`, `invalid-json`, `not-a-record`) print `kind: file` with no parentheses; and, for the line-level kinds, `: N lines, line a, b, …` (the first five line numbers and `, …` when there are more). At most 50 lines are printed, then `…[+N more]`. The kinds:

| Kind | Meaning |
| --- | --- |
| `input-missing` | the path does not exist (`ENOENT` / `ENOTDIR`) |
| `input-error` | the path could not be examined (another error code, for example `EPERM`) |
| `directory-error` | the directory could not be listed |
| `file-error` | a `.jsonl` file could not be opened or read (permission, I/O, or it is a directory named `x.jsonl`) |
| `not-a-log-file` | a file given directly whose name does not end in `.jsonl`: it is not read |
| `not-a-file-or-directory` | the path is neither |
| `invalid-json` | lines of a file that are not JSON: the other lines of the file are still read (partial recovery) |
| `not-a-record` | lines that are valid JSON but not an object (`5`, `null`, an array, a string, `true`): they are never counted as records |

Errors about the **input** (`input-*`, `directory-error`, `not-a-log-file`, `not-a-file-or-directory`), errors of **reading** a file (`file-error`) and lines that are **not events** (`invalid-json`, `not-a-record`) are
told apart, and a read error is never presented as a damaged line. The damaged lines of one file are reported in one entry per kind, with the exact count.

**Exit code.** `0`: nothing went wrong. `1`: there was at least one input problem (the summary of the records that could be read is still printed) or an unexpected failure (stdout stays empty and stderr gets the single line
`summarize: unexpected error (CODE)`). `2`: usage error, that is, no input argument (the usage goes to stderr). The path in a problem line is printed as it was given (or joined with the name of the entry), escaped like any other value and **limited to 200 characters**: a longer path is cut and marked `…[+N]`, where N is the number of UTF-16 units left out.

**What an error shows.** Never the text of a damaged line and never the message of an error (it can carry paths or fragments of the file). Only the kind, the file, the error **code** (kept only if it matches `[A-Z][A-Z0-9_]`
with 2 to 31 characters, otherwise shown as `ERROR`) and the first line numbers. This is a property of what the command line prints; it does not make a log that someone crafted trustworthy.

**What changed in the contract** (fix of F-5 and F-13, commit `a943598`; before, see "Known defects" below): a `.jsonl` file given directly is now read; a directory with entries that are not `.jsonl` no longer fails with `EISDIR`;
a damaged line, a record that is not an object, an unreadable file or a missing path no longer abort the summary with an exception (exit code 1 with a partial summary instead); the usage text changed;
the sort no longer throws on records without a usable `ts` or `seq` (the order of well-formed records is the same as before); `summarize(events, problems)` takes an optional second argument; `run(argv)` is exported (the
command line without the process); and `load()` still returns an array of the valid records, now with a non-enumerable `problems` property: for a well-formed log it is the same array as before, but a line whose content is valid JSON that is not an object (`5`, `null`, an array,
a string, `true`) is now **excluded** from it and reported as `not-a-record`, where before it was returned as if it were a record. The format of the event lines and the summary of a clean log are unchanged.

The summary has a "Runs" section:
- **start** is `WATCHER_STARTED.ts` only when that record can be trusted: it is the first record of the run (`seq` 1), not truncated, its `ts` is a valid time and not later than the earliest record of the run (one second of
  tolerance), `reemitted` and `truncated` are the booleans `true` / `false` or absent, and it is the only one. If the start was re-emitted (`reemitted: true`, **the boolean only**: `"false"`, `1`, `null` and the like are
  reported and never read as true) it is `originalTs`, but only if that is a valid time consistent with the run: not later than the record's own `ts`, nor than the earliest record of the run, nor than `WATCHER_STOPPED.ts` (one second of tolerance), and,
  only when the stop time and `uptimeMs` are both valid, not earlier than the moment the process started (`WATCHER_STOPPED.ts − uptimeMs`, one second of tolerance). Without a valid stop there is **no lower bound** and none is
  invented; no corrected date is ever computed, and an inconsistent one is shown as claimed, with the reason and **without a delay**: an absent or malformed one
  gives `UNKNOWN` (the write instant is never presented as the start, and absent and invalid are worded differently) and an inconsistent one is `start (uncertain)`. A record that exists but cannot be trusted is
  `start (uncertain)` with the reasons. **A valid time** is a real ISO 8601 instant with a zone (`2026-01-01T00:00:00.000Z`, or with an offset) whose UTC instant lies between 2000-01-01 and 2100-01-01 (so `2000-01-01T00:00:00+02:00`, which is before that instant in UTC, is refused); impossible dates (30 February, hour 24,
  second 60, an offset of +24:00), a date with no zone and every non-string are refused, although `Date.parse` may accept some of them. If there is no `WATCHER_STARTED` the start is `UNKNOWN`, with an estimate from
  `WATCHER_STOPPED.ts − uptimeMs` labelled as the process start and as an estimate, given **only** when the stop time is valid, `uptimeMs` is a primitive finite number from 0 to ten years (a string, an object, an array, a
  boolean, `NaN`, an infinity or a negative number is refused and never converted) and the estimate is consistent with the run (not before the year 2000, not more than one second after its first record); otherwise a
  warning says so and no estimate is shown.
- **warnings** are printed from what the log itself shows: a first `seq` above 1; sequence-number gaps (the first five positions); more than one `WATCHER_STARTED` or `WATCHER_STOPPED` in a run, which is a **sequence
  anomaly** (none is dropped, the data do not say which one is real, the first start and the last stop are the ones used, and every one is named by `seq`); a `WATCHER_STOPPED` whose `ts` is absent or invalid; and entries of
  the input that are not log records, which **`summarize()`** counts and ignores when it is called directly with such entries (through the command line, `load()` already leaves them out and lists them as `not-a-record` under "Input problems").
- **stop** shows `uptimeMs` only if it is valid (measured since the process started, not since the preload was activated) and, only if `WATCHER_STOPPED.logStats` carries them as valid values, `dropped`, `transientRefusals`,
  `disabled` and `destinationInvalidated`: the two counters must be primitive finite numbers (an object, an array such as `[5]`, a string, a boolean or `null` is listed as present but invalid and is not used; nothing is
  ever coerced) and the other two must be strings. An absent field, an invalid one and a valid one are told apart, any loss is summarised as "the timeline is INCOMPLETE" (how many, not which), and no statistic is
  estimated. Without `WATCHER_STOPPED` the counters are declared unknown and the possible causes are listed (a hard kill, an unwritable destination, the logger switching itself off, a refused `WATCHER_STOPPED`, a failed exit
  handler, a cut log). The `disabled` branch is defensive: a logger that switched itself off writes nothing more, so a real `WATCHER_STOPPED` practically never carries it.
- **Identity of a run, and its title.** The identity is the **type and the whole value**: the number `5`, the string `"5"`, an absent `runId`, a `null` one and each kind of invalid one (object, array, boolean) are
  different runs, and two strings are the same run only if they are equal. The title is a separate thing: a string is shown through `safe`; an **empty** string is titled `⟦empty runId⟧`; a string longer than 80 UTF-16 units is
  shown cut (`…[+N]`) **followed by `⟦sha256:<12 hex digits>⟧` of the whole value**, so two long strings that share their first 80 characters have different titles (the digest is a 48-bit prefix of the UTF-8 encoding: a title collision is
  improbable, not impossible, and two runIds that differ only in lone surrogates beyond the cut encode alike and can share a title; the identity never depends on the title). The other titles use the escape brackets that `safe` never lets a string produce, so a string cannot imitate them: `⟦no runId⟧` (absent),
  `⟦null runId⟧`, `⟦number 5⟧`, `⟦invalid runId: object⟧` / `array` / `boolean`. A string `"unknown-run"` is just that string. The CLI option `--run` compares with a string, so it cannot select a numeric run.
  (The one-second tolerance applies to the comparisons against other records of the run, not to "`originalTs` not later than the record's own `ts`".)
- **Builds are identified by their run and their `buildId`.** `buildId` is a counter that only means something inside one process and may repeat between runs (whether it restarts per process was not verified), so grouping
  by it alone let a later run replace an earlier run's build in the section "Compilations started by a file-change status" (found by the B6 review, fixed in B7). The identity of a build is the identity of its run (the
  type-and-whole-value rule above, one shared implementation) together with its `buildId` (typed too: `1` and `"1"` differ). Two records of the same build of the same run are one build and the later replaces the earlier,
  as before. Every build line carries `; run <title>`, the title the "Runs" section uses (on an unattributable record it is followed by a fixed note saying so). **Attribution limit:** a record whose `runId` is absent, `null` or not a string or a number, or whose `buildId` is not a
  string or a number, cannot be tied to a run and a build, so it is **never merged with anything** (not even with another such record): each is listed on its own and says so. No relation is invented, and the string
  `"unknown-run"` is only a string here. A log with many unattributable records therefore lists each of them.
- **Flags are never read by truthiness.** `reemitted`, `truncated`, `targetIsTrackedChild` and `triggerPathKnown` mean *yes* only for the boolean `true`. `false` and an absent field mean *no*; anything else
  (`"true"`, `"false"`, `1`, `0`, `null`, an object, an array) is **invalid**, is reported with its value and is never read as true. For `triggerPathKnown` an invalid value gives "the trigger cannot be determined"
  (neither a known path nor "none was delivered"), and for `targetIsTrackedChild` the target is not marked as a tracked child. `path` is shown when it is present and not an empty string (`0` and `false` are shown
  as what they are; an object as a type word), with no truthiness test. Other display fields (`source`, `triggerKind`, `phase` …) are only text passed through `safe` and are not interpreted.
- **`logStats`.** Absent (`not present`), `null` (`present but null`, no statistics) and present are three different messages; a present one that is not an object is reported as such.
- **A run with no warning is not proven complete**: only losses that left a trace can be reported.
- **Size and limits.** No array is spread into function arguments, and a test summarises 300 000 records without error; **no timing is measured or promised**. (The previous code used `Math.min(...times)`, which throws
  `RangeError` from about 125 000 elements in Node 24.) What is limited in the output: lists of `seq` in an anomaly warning show 5 entries, gaps show the first 5 positions, `safeList` shows 50 entries, and every value is
  cut (200 characters by default; 80 for a run id, 60 for a time, 40 for a short value, 120 for `disabled` / `destinationInvalidated`).
- **Safe output.** Every value that comes from a log goes through one function (`safe` in `summarize.cjs`): it never calls a method of the value (an object or an array is shown as the word in brackets), cuts it to 200
  characters (80 for a run id, 60 for a time; the cut is marked `…[+N]` with the number of UTF-16 units left out), and shows every character of a defined set as a visible escape between the brackets U+27E6 / U+27E7:
  `⟦x0a⟧`, `⟦u202e⟧`, `⟦u{e0041}⟧`. **The set:** every code point of the Unicode categories C (control, format, surrogate, private use, unassigned) and Z (separators: every space except the plain ASCII one), every
  `Default_Ignorable_Code_Point` and `Variation_Selector` (soft hyphen, combining grapheme joiner, Hangul fillers, zero-width and bidirectional marks, variation selectors, the tag characters), U+FFFC, the range
  U+E0000–E007F, and the two brackets themselves. **The escape is unambiguous:** because the brackets are escaped too, an escape in the output was always made by `safe`; a backslash sequence that was already in the log
  (`\x0a`) is shown as the text it is, and backslashes (Windows paths) are never touched. The price: a zero-width joiner inside an emoji sequence and the variation selector after a check mark are escaped too. A file name,
  a run id or any other field with a line break or an ANSI sequence therefore cannot start a new line, forge a `stop:` or a warning, or move the cursor. **What it is not:** a bounded defence of the display of values
  taken from a log, built from those categories; not a claim that every character that can look odd or be invisible in every terminal and font is covered; not protection for anything that `summarize()` does not print itself
  (since the fix of F-13 the command line prints no raw error message either: see "Input problems"); and it does not make a log that someone crafted trustworthy. The tests check it against a hand-written list of code points (the part that is independent of the implementation), against a sweep of **every** code point whose
  expectation uses nearly the same Unicode property expression and therefore the same Unicode tables as the implementation (it detects a regression, not a mistake in that rule), and by decoding the output back to the input.
**Known defects of `summarize.cjs` and their state** (F-5 was found by the review of 2026-11-13 and F-13 by a later review of this tool; both fixed in commit `a943598`, `35cf237` since the [history rewrite of 2026-12-03](../../docs/security/history-rewrite-map-2026-12-03.md), locally verified by `test/summarize-load.test.cjs`, 24 unit tests that call `load()` and `run()` directly; not verified against a real run):
- **Builds with no attributable run** (a limit, not a defect to fix): see "Builds are identified by their run and their `buildId`" under "Reading a run". Records that cannot be tied to a run and a build are listed one by one, never merged.
- **F-5 — fixed in `a943598`.** *Before:* the `else` in `load()` bound to the inner `if`, so individual `.jsonl` files given as arguments were ignored (the summary came out empty with exit code 0, indistinguishable from "no events")
  and a directory with any entry that was not `.jsonl` made `readFileSync` throw `EISDIR`. *Now:* see "Inputs" under "Reading a run".
- **F-13 — fixed in `a943598`.** *Before:* a damaged JSONL line (for example the fragment left by a partial write, see "Order and exit") made `JSON.parse` throw inside `load()` and aborted the whole summary without output;
  the messages of the exceptions (and of `readFileSync` / `readdirSync` errors, which carry a path) were printed raw by Node; and a line that was valid JSON but not an object, or a record without a usable `ts`, could make
  the sort throw depending on the other records (observed with Node 24 on throw-away files: a lone `5` or `null` did not fail; `null` failed as soon as it was compared with another record; `5` failed or not depending on the
  order of the comparison). *Now:* a damaged line costs only that line, a non-object line is reported as `not-a-record`, the sort does not throw, and no raw message is printed (see "Input problems" and "What an error shows").
- **What the fix does not cover:** `load()` called programmatically with something that is not a path string (a `Buffer`, a URL object) can still throw, as can `summarize()` called directly with a `problems` array that contains `null` or `undefined` entries (the only invalid entries identified as throwing by reading
  the code; entries of other types were not found to throw, and none of this was tested); the command line only passes strings and catches the rest. Duplicate inputs are not detected (see "Inputs"). Test-coverage observations are tracked in `docs/roadmap/pending-register.md` (F-5 / F-13 notes).
Correlate with the verifier by timestamp: `COMPILATION_STARTED` / `FILE_CHANGE_DETECTED` → `ON_SUCCESS_CALLED` (inferred) →
`CHILD_TERMINATION_REQUESTED` → `CHILD_EXITED` → `CHILD_SPAWN_REQUESTED` → `CHILD_STARTED` follows one chain through `after`.

## Tests

```powershell
node --test "tools/nest-watch-diagnostics/test/*.test.cjs"
```

Every test that launches a throw-away Node child (`preload-guard`, `preload-static`, `log-path`) builds the child's environment with `childEnv` (`test/helpers.cjs`): the operator's variables **without `NODE_OPTIONS`** (a
`--require` of the real preload kept there could be loaded, forced, inside a child that runs in a fake repository), **without `NODE_V8_COVERAGE`** and **without any `NEST_WATCH_DIAG_*`**; what a test passes explicitly is kept.
The environment of the test process itself is not changed. **`childEnv` is a denylist:** it removes `NODE_OPTIONS`, `NODE_V8_COVERAGE` and every `NEST_WATCH_DIAG_*`; every other variable is inherited by the children,
including `NODE_PATH`, `NODE_COMPILE_CACHE`, `NODE_REDIRECT_WARNINGS` (it makes a child append warnings to a file chosen by the operator), `NODE_EXTRA_CA_CERTS` and `NODE_TEST_CONTEXT` (set by the Node test runner; it is not
filtered, and the children inherit it as it is). An allowlist was considered and **not adopted** in this
block. `test/child-env-static.test.cjs` reads the test sources and fails if any launch of a real child does not pass `env: childEnv(...)` **in its own arguments**. It masks comments, strings, templates and regular
expressions first (so a launch API named in a comment, a string or a regex is not a call), finds which names really come from `require('node:child_process')` (destructured, the whole module, or an inline call), covers
`spawnSync`, `spawn`, `exec`, `execFile`, `fork`, `execSync` and `execFileSync`, and checks each call between its own parentheses, so a neighbouring call can never lend its `env`. The hand-made fake `child_process`
objects of `hooks.test.cjs` and `initialization.test.cjs` are not launches. The analyzer has its own tests. **It is a safeguard against oversights, not a guarantee.** It does not detect: a function obtained and aliased later
(`const f = cp.spawnSync; f(...)`), computed access (`cp['spawnSync'](...)`), variants of `require` it does not recognise (`module.require`, `createRequire`, `import()`, a parenthesised `(require(...))`, `require` of a variable or a
template), a launch inside the `${...}` of a template or inside a string given to `-e`, `worker_threads`, `cluster`, `process.binding`, `eval` and `new Function` or their equivalents. Its lexer is a heuristic (a `/` after
`x++`, `)` or `}` can be read wrongly, and an unmatched backtick would hide the rest of the file); `env: childEnv(` anywhere in the arguments of a call is accepted, even nested; it reads `.cjs` files of this
directory only; and a call whose options are a variable instead of an object literal is reported as a violation (it fails closed).
**Working directory:** no child is given one, on purpose. The only step that depends on it is the resolution of a *relative* `NEST_WATCH_DIAG_DIR` (`preload.cjs`), and every test passes an absolute path inside its fake repository;
`process.cwd()` is otherwise only recorded in `WATCHER_STARTED`. The exception is F-10.11, which sets a `cwd` because it tests exactly that. The static test fails if another test sets one. This process' own
`NODE_OPTIONS` is still inherited by the test runner itself (only its children are cleaned), so do not keep the real preload there (see the activation section).

Isolated: they never start Nest, the API or PostgreSQL, and never run `taskkill`. One test drives the real TypeScript watch program on a
throw-away project in the operating-system temp directory (it needs the copy of `typescript` installed for `apps/api`).
