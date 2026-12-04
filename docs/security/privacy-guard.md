# Privacy guard — a local `pre-push` check (REV-05 / U1)

## What it is

A Git `pre-push` hook that refuses to publish **protected strings** and refuses a **non-fast-forward update of `refs/heads/develop`**. It exists because a name that identifies a person
was committed into the history of this repository and must not be published by accident. The guard does not remove anything from the history: it prevents a push. Cleaning the history is
a separate, later decision and is **not** part of this control.

The protected strings are deliberately **not written in this repository** (not here, not in the tool, not in the tests). They are held outside the versioned tree, in the Git common directory.
Reference for the tool itself: [tools/privacy-guard/README.md](../../tools/privacy-guard/README.md).

## History cleanup — scope decided by the owner (D6, 2026-12-01)

The owner decided the **scope** of a future cleanup of the local history. This is a scope decision: it is **not** an authorization to rewrite anything, and no rewrite has been authorized or done. *[Update 2026-12-03: the last clause of the previous sentence describes 2026-12-01. On 2026-12-03 the unpublished local commits of `develop` were rewritten, **locally**, under the owner's later and separate authorization; published history was kept and **nothing was pushed**. D6 by itself still authorizes nothing. `develop-pre-rewrite` and the other old refs keep the old history and must not be published. Later that day the owner published the rewritten `develop`, without force. Old-to-new map: [history-rewrite-map-2026-12-03.md](history-rewrite-map-2026-12-03.md); checks, evidence, limits and open items: [pending-register.md](../roadmap/pending-register.md), `PRIVACY-GUARD`. The list below is the D6 text, unchanged.]*

1. A future rewrite may affect **only the local commits that are not yet published** on the remote. Everything already published is kept intact: no rewriting of published commits.
2. No `git push --force`, no `--force-with-lease` and no equivalent operation. Publishing must never need to overwrite the remote.
3. `origin/develop` (the local tracking ref) is **not** assumed to be the current state of the remote. Before U3 (the rewrite) the real state of the remote must be verified by a separately authorized procedure; until then which commits are published is not established.
4. The commits that are local and the commits that are published must be identified exactly (from that verified state) before anything is rewritten.
5. For every local commit that is eventually rewritten, evidence of the old-hash to new-hash mapping must be kept.
6. The documents that cite a hash that changes (this repository's `CLAUDE.md`, the register and the roadmap cite several) must be updated.
7. The backups created in U2 (outside the repository) stay untouched.

Relation to earlier decisions: the owner's decision to keep the already published Git history (no `git filter-repo`/BFG), recorded for the QA credentials in [qa-credential-rotation.md](qa-credential-rotation.md), is neither revoked nor extended by D6; D6 also keeps published history intact. D6 does **not** decide what to do if a protected string were found in already published history: that would need a new owner decision. Status of the control and open items: [pending-register.md](../roadmap/pending-register.md), `PRIVACY-GUARD`.

## Status — what is and is not demonstrated

- Implemented in `4874f43` (`eaf7984` since the [history rewrite of 2026-12-03](history-rewrite-map-2026-12-03.md)): unit tests and integration tests with synthetic tokens (a real `git push` against local bare remotes, a linked worktree, a bare repository, damaged patterns files, tool failures, limits, interruptions and the read-only audit mode). The CI job `privacy-guard` is **defined** to run the same tests (it is the only place the symbolic-link case would run, because the Windows development account cannot create links); **it has not been shown to run** (the commit message says "has not run yet"). *[Update 2026-12-03: the job has run since; see "CI job and real remote" below.]*
- **Test evidence — historical `[C]` (communicated by the owner, no primary evidence preserved; legend in [pending-register.md](../roadmap/pending-register.md)), 2026-12-01:** the message of `4874f43` reports 145 tests, 144 passed and 1 skipped; no output of that run was preserved. *[Update 2026-12-02: the suite was run again with preserved output and gave the same totals (145 tests, 144 passed, 0 failed, 1 skipped, exit code 0). The skipped test is the symbolic-link case, which the Windows development account cannot create; it is the one that would run in CI on Linux.]*
- Reported as checked on the real repository with the real patterns, **without publishing**, when 59 local commits existed `[C]`, with no preserved output. *[Update 2026-12-02: repeated with preserved output. The audit mode and the real shim fed with the description of a push on stdin (no `git push`, no connection) **rejected** the current local history of `develop` (27 findings: 20 listed, all of type blob, and 7 more whose type the output does not show; this count is not comparable with the 23 file versions `[C]` of the first check, which is a different unit of count) and **accepted** the clean prefix up to `03087f2` (119 objects). The local history has grown since the first check.]*
- **A real `git push` invokes the hook (2026-12-02):** in a disposable repository on Windows, with a **relative** `core.hooksPath = .githooks`, the real hook and tool, **synthetic patterns only** and a bare local repository as the only remote, a push with a synthetic protected string was refused by the hook (exit code 1, the remote received no reference and no object) and a clean push went through (exit code 0, the reference arrived).
- **Configuration:** `core.hooksPath` is `.githooks` in the main clone (read on 2026-12-01 and again on 2026-12-02, in the preflight of U-C). That shows the hook is configured there, **not** that it works there on a real push from that clone, and it says nothing about other worktrees or clones (see "Worktrees" below).
- **CI job and real remote (2026-12-03):** the job `privacy-guard` ran, with `success`, in the four CI runs of the publications of that day; in the one whose log was read (Linux, Node 20) all 145 tests passed with none skipped, the symbolic-link case included. The owner pasted the output of two pushes from the main clone to the real remote that show the hook's message `[C]`. The job uses synthetic patterns only. Record: [pending-register.md](../roadmap/pending-register.md), `PUBLICATIONS-CI-20261203` and `PRIVACY-GUARD`.
- **Not verified:** a rejection by the hook in a push to the real remote; a CI run in which the job itself fails.
- **Not demonstrated:** other operating systems (the checks above were made on Windows, one run per case), other clients (GUI tools, IDE sync buttons that do not run hooks), other machines, any clone that has not installed the hook, and the linked worktrees described below.
- Dates, commands, results, evidence locations and hashes of these runs, and the state of each acceptance criterion: [pending-register.md](../roadmap/pending-register.md), `PRIVACY-GUARD` (they are not repeated here). The runs were executed in the Claude Code session under the owner's separate authorization; the evidence is kept outside the repository and is not an independent third-party verification. **Closed on 2026-12-03 by owner decision, with accepted limits** (it had been classified as blocking for closing FASE 19): the owner declared criteria 3, 4, 6 and 8 met with limits, which is an acceptance of risk and not new evidence. The "Not verified" and "Not demonstrated" items above, and the limits below, remain true. The closure does not authorize publishing the old refs, worktrees, stash or backups that keep protected strings. Record: the register entry, "Closure".

## Layers — the local hook and CI are complementary, not equivalent

| | Local `pre-push` hook (`.githooks/pre-push`) | CI job `privacy-guard` (`.github/workflows/ci.yml`) |
|---|---|---|
| What it does | Inspects the objects Git proposes to send, **before** they are transmitted, and refuses protected content and some unsafe updates (a non-fast-forward of `refs/heads/develop`, an object it cannot read, a gitlink, a limit exceeded) | Runs the tool's automated tests (`guard.test.mjs`, `push.test.mjs`) with **synthetic** fixtures on the Linux runner |
| Which strings it applies | The **real** protected strings, held outside the repository | None: the real strings are not in the repository, so CI never sees them |
| What it can show | That *this* push does or does not carry protected content | That the **engine** behaves as designed, with its positive and negative cases, including the symbolic-link case the Windows development account cannot run |
| What it cannot show | Anything about a push made without it | That the **real history** of any branch is clean; it does not replace the local inspection with the real patterns |
| When it runs | At each `git push` of a clone that has the hook configured | On each `pull_request` and on each push to `main` or `develop` (no path filter, no condition), that is, **after** a publication; first run on 2026-12-03 |
| It depends on | The client invoking the hook, and a correctly set `core.hooksPath` in that checkout | The workflow being triggered by a publication |
| It can be skipped by | `git push --no-verify`, `git -c core.hooksPath=… push`, a clone or worktree without the hook, a client that does not run hooks | Not by the developer's machine; it is not a gate on the push, it reports afterwards |
| Guarantee | A local safety net, **not** a server-side guarantee | An independent, visible validation of the code, **not** a validation of any history |

They are two different layers. A green CI result would say the tool works; it would **not** say that a branch is free of protected content, and it would not replace the local hook. A passing local hook says nothing about the tool's behaviour on other platforms. Neither one, nor both together, close the control: see the acceptance criteria in the register.

## Install and maintain

1. Once per clone: `pnpm hooks:install` (`git config core.hooksPath .githooks`). The same setting activates the secret-scan `pre-commit` hook.
2. Create the patterns outside the repository: `printf '<strings>' | node tools/privacy-guard/cli.mjs init-patterns` (UTF-8, one per line, never echoed). `check-patterns` validates the result.
3. The files live in `<git-common-dir>/privacy-guard/` — the common directory of the repository, found with `git rev-parse --path-format=absolute --git-common-dir`, so a linked worktree and a bare clone find the same files.
4. To change the patterns, re-run `init-patterns --replace`. **Do not edit the file by hand:** an editor can add a BOM or CRLF, the strict format check rejects it, and the push is refused until the file is regenerated.
5. The new hook file must be committed with the executable bit (`git update-index --chmod=+x .githooks/pre-push`); otherwise Linux and macOS clones ignore it.

`forbidden.sha256` is an **integrity** control against accidental change. It is **not authentication**: anyone who can write both files can change them, and nothing here defends against that.

## How a push is checked

For each ref in the push the guard inspects every object the push would send (commits, trees, blobs, annotated tags and their targets), using the remote tip that Git itself reports as the frontier. It does not depend on
`origin/develop`, on tracking refs, or on a diff. A new branch or tag is inspected over its whole reachable history. A gitlink (submodule pointer) is refused because it cannot be inspected.
It rejects when it cannot complete the check: missing patterns, a damaged file, an unreadable object, an unexpected description of the push, a missing `git` or Node, a crash, an interrupt, or any of the limits
(500 MB, 200 000 objects, 10 minutes). The report names an object id, its type and the pattern's index; it never prints a pattern, a path or git's own output.

### The protected branch

A non-fast-forward update of `refs/heads/develop` is **refused**, as is an update that cannot be verified as a fast-forward and any update whose tip is not a commit. This follows
[CONTRIBUTING.md](../../CONTRIBUTING.md) ("never force-push shared branches"). **There is no environment variable or flag that lifts it**; a deliberate exception would be a documented, reviewed change of this tool.
Other branches may be force-pushed; their content is still inspected. The guard does not stop the **deletion** of a branch (a deletion sends no object); that would be a separate policy.

## Worktrees — read this before publishing from one

`core.hooksPath = .githooks` is **relative**, so a worktree runs the hooks of **its own checkout**. A worktree whose checkout does not contain `.githooks/pre-push` has **no push protection at all**.

At the time of writing the three linked worktrees (`wt-a1`, `wt-a2`, `wt-ua10`, scratch directories of an earlier session at old commits) contain only `pre-commit`. **They must not be used to publish** until they have been
updated to a commit that contains the guard and the protection has been verified there (the patterns are shared, so they are found; the hook file is what is missing). The protection of the main worktree is not a protection of every worktree.

## Bypass and limits (a local hook is not a guarantee)

- `git push --no-verify`, or `git -c core.hooksPath=<elsewhere> push`.
- A clone or worktree without the hook, a client that does not run hooks, or another machine.
- No server-side check exists: GitHub cannot apply these patterns, and the repository's CI runs after publication.
- Content inside compressed or encoded containers (zip, docx, base64) is not decoded; matching is exact and case-sensitive.
- Content that the remote already has is the frontier and is not inspected again.
- An independent check before publishing is recommended: run the audit mode on the exact refs to be pushed (`pnpm privacy-guard:audit -- --tip <ref> --against <remote tip> --remote-ref <remote ref>`) and compare
  with the remote tip obtained with `git ls-remote`, then push. The audit uses the same engine; it is a second moment of checking, not a second implementation.

## When a push is rejected

Read the message: it states the cause. For `patterns` errors run `node tools/privacy-guard/cli.mjs check-patterns` and regenerate the file. For a finding, locate the object with `git log --all --find-object=<id>`;
removing content that is already committed needs a history change, which is a separate, explicitly authorized operation. Never "fix" a rejection with `--no-verify`.
