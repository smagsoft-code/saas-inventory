# privacy-guard

A local Git `pre-push` guard (REV-05 / U1). It refuses a push that would publish protected strings, and a non-fast-forward update of `refs/heads/develop`.
It is a **safety net, not a guarantee**: see "Limits and bypass". Operations and policy: [docs/security/privacy-guard.md](../../docs/security/privacy-guard.md).

## Files

| File                                                  | Role                                                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `../../.githooks/pre-push`                            | POSIX shim: checks that Node and the guard exist (otherwise **rejects**) and `exec`s the CLI. It reads nothing else |
| `cli.mjs`                                             | Commands: `pre-push` (the hook), `audit`, `check-patterns`, `init-patterns`                                         |
| `guard.mjs`                                           | The engine: patterns, ranges, object inspection, limits, reports                                                    |
| `guard.test.mjs`, `push.test.mjs`, `test-helpers.mjs` | Tests. **Synthetic tokens only** — no real string appears in any fixture                                            |

The protected strings are **not in the repository**. They live in `<git-common-dir>/privacy-guard/` (`forbidden.txt` and `forbidden.sha256`).

## Install (once per clone)

```sh
pnpm hooks:install                      # git config core.hooksPath .githooks (the same step as the secret-scan pre-commit hook)
printf '<string one>\n<string two>\n' | node tools/privacy-guard/cli.mjs init-patterns   # UTF-8, one per line; nothing is echoed
node tools/privacy-guard/cli.mjs check-patterns                                          # validates the file and its digest
```

- The file is read as **bytes**; never pass a pattern as a command-line argument (Windows can re-interpret the characters). In PowerShell 5.1 `|` re-encodes text: use Git Bash, or pipe from a file saved as UTF-8 without BOM.
- `init-patterns` refuses to overwrite without `--replace`, validates the format with the same code the hook uses, and writes the digest.
- A new hook file must be committed **with the executable bit** (`git update-index --chmod=+x .githooks/pre-push`; `core.fileMode` is `false` on Windows). Without it Linux and macOS clones ignore the hook, which is a silent failure.

### Patterns file format (strict)

UTF-8, no BOM, LF only, no NUL, no empty line, one pattern per line, first line `# privacy-guard patterns v1`, 4 to 64 patterns of at least 4 bytes, no duplicates, no other comments. Anything else
makes the guard reject, because an editor that re-saves the file with a BOM or CRLF would otherwise stop a pattern from matching **without any error**.
`forbidden.sha256` is `<sha256>  forbidden.txt` (the `sha256sum` format). It is an **integrity** check against accidental change, **not** authentication: whoever can edit both files can change them.

Each pattern is searched in its UTF-8 bytes and, when every character is in Latin-1, in its Latin-1 bytes too; every object is also searched with its NUL bytes removed, which finds UTF-16 and UTF-32 text.
These are encodings of the same string, not extra patterns. Matching is exact (case-sensitive): a different case or an ASCII-folded form is **not** a match.

## What is inspected

For every ref update on stdin (`<local ref> <local sha> <remote ref> <remote sha>`): the objects reachable from the pushed tip and **not** reachable from the remote tip Git reports
(`git rev-list --objects <tip> [<annotated-tag targets>] --not <remote sha>`, with replacement objects disabled).

| Case                                                                             | Frontier                                               | Result                                 |
| -------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------- |
| Normal update                                                                    | the remote tip, if it exists locally                   | only new objects                       |
| New branch or tag (null remote sha), or a remote tip that does not exist locally | none                                                   | everything reachable (a safe superset) |
| Deletion (`(delete)`, null local sha)                                            | —                                                      | accepted: it sends no object           |
| Several refs                                                                     | one frontier per ref; inspected objects are remembered | one bad ref rejects the whole push     |
| `refs/heads/develop`, not a fast-forward (or not verifiable, or not a commit)    | —                                                      | **rejected**, no switch                |
| Anything that cannot be computed or read                                         | —                                                      | **rejected**                           |

It does **not** use `origin/develop`, tracking refs, `merge-base`, `--first-parent`, `--no-merges`, a symmetric difference or a patch: all of those can omit a side branch, a binary, a rename or a merge.

Covered: commits (author, committer, message, signature and extra headers), trees (file names), blobs (text and binary, streamed in chunks with an overlap so a string split between chunks is found), annotated tags
(the chain is walked to its target; each link must resolve; maximum depth 16) and the ref names. A **gitlink** (submodule pointer) cannot be inspected, so it is rejected.
Not covered: content inside compressed or encoded containers (zip, docx, base64), and content that the remote already has (it is the frontier by definition).

## Limits

500 MB of object data, 200 000 objects and 10 minutes **per push**. Exceeding any of them rejects; nothing is truncated. No environment variable changes them (a test checks that no code reads one).

## Audit (read-only, same engine)

```sh
node tools/privacy-guard/cli.mjs audit --tip HEAD --against origin/develop --remote-ref refs/heads/develop   # what pushing develop would send
node tools/privacy-guard/cli.mjs audit --tip origin/develop                                                  # a whole history, no frontier
pnpm privacy-guard:audit -- --tip <rev> [--tip <rev>…] [--against <rev>] [--remote-ref <ref>]
```

Exit 0: clean. Exit 1: findings, or the check could not be completed. Exit 2: usage. The report lists an **object id, its type and the pattern's index** — never a pattern, a path or git's own output.
Find the object locally with `git log --all --find-object=<id>`.

## Errors and recovery

| Message code                                  | Meaning                                          | What to do                                                 |
| --------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| `patterns`                                    | file missing, damaged, BOM/CRLF, digest mismatch | `check-patterns`; re-create with `init-patterns --replace` |
| `git-unavailable`, `git-failed`, `bad-object` | git missing or an object unreadable              | fix the repository or PATH; `git fsck`                     |
| `bad-input`                                   | Git described the push unexpectedly              | do not bypass; report it                                   |
| `limit`                                       | a limit was exceeded                             | push fewer commits                                         |

Every one of them **rejects** the push (`exit 1`). An interrupt or a crash also exits non-zero: the exit code starts at 1 and becomes 0 in one place, after a completed check.

## Tests

```sh
pnpm test:privacy-guard          # unit tests plus real `git push` runs against local bare remotes, linked worktrees, a bare repository, the audit mode and the failure modes
```

No network, no PostgreSQL, no secret. One test is skipped when the platform cannot create a symbolic link; CI (Linux) runs it.

## Limits and bypass

`git push --no-verify`, `git -c core.hooksPath=… push`, a clone or worktree **without** `.githooks/pre-push` in its checkout, another Git client that does not run hooks, and the absence of any server-side check
all defeat it. See the worktree warning in [docs/security/privacy-guard.md](../../docs/security/privacy-guard.md).
