# Privacy guard — a local `pre-push` check (REV-05 / U1)

## What it is

A Git `pre-push` hook that refuses to publish **protected strings** and refuses a **non-fast-forward update of `refs/heads/develop`**. It exists because a name that identifies a person
was committed into the history of this repository and must not be published by accident. The guard does not remove anything from the history: it prevents a push. Cleaning the history is
a separate, later decision and is **not** part of this control.

The protected strings are deliberately **not written in this repository** (not here, not in the tool, not in the tests). They are held outside the versioned tree, in the Git common directory.
Reference for the tool itself: [tools/privacy-guard/README.md](../../tools/privacy-guard/README.md).

## Status — what is and is not demonstrated

- Implemented and tested locally: unit tests and integration tests with synthetic tokens (a real `git push` against local bare remotes, a linked worktree, a bare repository, damaged patterns files, tool failures,
  limits, interruptions and the read-only audit mode). The same tests run in CI (job `privacy-guard`; it is the only place the symbolic-link case runs, because the Windows development account cannot create links).
- Checked on the real repository with the real patterns, **without publishing** (the audit mode and the real shim fed with the description of a push): the 59 local commits are **rejected**
  (23 distinct file versions match), the clean prefix up to `03087f2` and the published base are **accepted**.
- **Not demonstrated:** a real push to the real remote (none was made), other clients (GUI tools, IDE sync buttons that do not run hooks), other machines, and any clone that has not installed the hook.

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
