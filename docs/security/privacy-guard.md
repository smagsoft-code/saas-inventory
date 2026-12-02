# Privacy guard — a local `pre-push` check (REV-05 / U1)

## What it is

A Git `pre-push` hook that refuses to publish **protected strings** and refuses a **non-fast-forward update of `refs/heads/develop`**. It exists because a name that identifies a person
was committed into the history of this repository and must not be published by accident. The guard does not remove anything from the history: it prevents a push. Cleaning the history is
a separate, later decision and is **not** part of this control.

The protected strings are deliberately **not written in this repository** (not here, not in the tool, not in the tests). They are held outside the versioned tree, in the Git common directory.
Reference for the tool itself: [tools/privacy-guard/README.md](../../tools/privacy-guard/README.md).

## History cleanup — scope decided by the owner (D6, 2026-12-01)

The owner decided the **scope** of a future cleanup of the local history. This is a scope decision: it is **not** an authorization to rewrite anything, and no rewrite has been authorized or done.

1. A future rewrite may affect **only the local commits that are not yet published** on the remote. Everything already published is kept intact: no rewriting of published commits.
2. No `git push --force`, no `--force-with-lease` and no equivalent operation. Publishing must never need to overwrite the remote.
3. `origin/develop` (the local tracking ref) is **not** assumed to be the current state of the remote. Before U3 (the rewrite) the real state of the remote must be verified by a separately authorized procedure; until then which commits are published is not established.
4. The commits that are local and the commits that are published must be identified exactly (from that verified state) before anything is rewritten.
5. For every local commit that is eventually rewritten, evidence of the old-hash to new-hash mapping must be kept.
6. The documents that cite a hash that changes (this repository's `CLAUDE.md`, the register and the roadmap cite several) must be updated.
7. The backups created in U2 (outside the repository) stay untouched.

Relation to earlier decisions: the owner's decision to keep the already published Git history (no `git filter-repo`/BFG), recorded for the QA credentials in [qa-credential-rotation.md](qa-credential-rotation.md), is neither revoked nor extended by D6; D6 also keeps published history intact. D6 does **not** decide what to do if a protected string were found in already published history: that would need a new owner decision. Status of the control and open items: [pending-register.md](../roadmap/pending-register.md), `PRIVACY-GUARD`.

## Status — what is and is not demonstrated

- Implemented in `4874f43`: unit tests and integration tests with synthetic tokens (a real `git push` against local bare remotes, a linked worktree, a bare repository, damaged patterns files, tool failures, limits, interruptions and the read-only audit mode). The CI job `privacy-guard` is **defined** to run the same tests (it is the only place the symbolic-link case would run, because the Windows development account cannot create links); **it has not been shown to run** (the commit message says "has not run yet").
- **Test evidence is historical and communicated `[C]`:** the message of `4874f43` reports 145 tests, 144 passed and 1 skipped. No output of that run is preserved, and it has not been reproduced since. Figures and provenance: [pending-register.md](../roadmap/pending-register.md), `PRIVACY-GUARD` (they are not repeated here).
- Reported as checked on the real repository with the real patterns, **without publishing** (the audit mode and the real shim fed with the description of a push), when 59 local commits existed: those commits were **rejected** (23 distinct file versions match), and the clean prefix up to `03087f2` and the published base were **accepted** `[C]`, with no preserved output. The local history has grown since.
- **Configuration:** `core.hooksPath` is `.githooks` in the main clone (read on 2026-12-01). That shows the hook is configured there, **not** that it works.
- **Not verified:** the effective behaviour of the hook on a real push; the CI job; reproducible execution of the tests.
- **Not demonstrated:** a real push to the real remote (none was made), other clients (GUI tools, IDE sync buttons that do not run hooks), other machines, any clone that has not installed the hook, and the linked worktrees described below.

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
