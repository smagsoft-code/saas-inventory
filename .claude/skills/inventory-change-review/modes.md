# Modes — detailed procedures

Companion of [SKILL.md](SKILL.md). Restrictions in [safety.md](safety.md) always win over anything here.

## REVIEW (default; read-only)

1. Record initial state: `git status`, `git log -n 10 --oneline`, current `HEAD` hash, branch.
2. Parse what the user provided (report, diff, result): extract each claim ("implemented", "verified",
   "closed", counts of tests).
3. Load context (SKILL.md §3). Verify each claim against the files/diff; unverifiable → `NO VERIFICADO`.
4. Look for: contradictions between documents, regressions, tenant-isolation / RLS / auth gaps, claims
   stronger than evidence, stale docs, scope creep in the change, mixed concerns that hinder commits.
5. Evaluate alternatives; state one recommendation per finding. Where an ADR already settles the question,
   say so and conclude — do not ask.
6. Produce a change plan (ordered, with the authorization each step needs) and a proposed commit sequence.
7. Final report. No file edits, no checks, no commits.

## APPLY (explicit authorization required)

1. Restate the authorized scope as a checklist (finding ids / files). Anything not on it is out.
2. For every file to edit: `git diff -- <file>` first to see foreign uncommitted changes. Edit surgically
   (Edit tool, not whole-file rewrites) so foreign hunks survive.
3. Make the change; for code, add or update tests in scope (CLAUDE.md §7.9). Docs: update every related
   document the change makes stale, but only those within the authorized scope — list the rest as follow-ups.
4. Run only the authorized checks (SKILL.md §2.2). Report real results; a failure is reported, not hidden.
5. Review own diff (`git diff`, `git diff --check`): nothing outside scope, no secrets.
6. If scope must grow: stop, present as a new decision (what, why, alternatives, recommendation).
7. Do not stage or commit (that is COMMIT).

## COMMIT (explicit authorization required)

1. `git status`; identify changes that existed before this task (foreign) vs. authorized ones.
2. Review the full diff; group by purpose (one logical unit each; never mix docs/code/tests of different
   tasks or phases).
3. `git diff --check` (no whitespace errors; `database/migrations/**` is LF-pinned).
4. Stage selectively by explicit path (`git add <path>`; for partial files use patch staging only when it can
   be done non-interactively and verified — otherwise stop). Never `git add -A` / `git add .`.
5. Inspect `git diff --staged` completely; confirm no foreign files or hunks and no secrets.
6. Commit with a Conventional Commit message (`type(scope): imperative summary`, body explaining *why* when
   non-trivial) plus the attribution line from the session's system reminder. No empty commits. Never
   `--no-verify`; if a hook fails, fix the cause and create a new commit.
7. Repeat per unit. Report hash, message, files of each commit; what remains uncommitted; state expressly
   that **no push was made**.
8. If foreign and authorized changes cannot be separated safely: stop, no commit, explain.

## CONTINUE (read-only)

1. Real Git state: branch, `HEAD`, last commits, working-tree changes.
2. Pending register + roadmap "Verified status": what is closed with evidence, what is open, what is
   `NO VERIFICADO`.
3. Contrast with evidence in code/tests/commits (a docs commit ≠ completed work; "implemented" ≠ "verified").
4. Recommend **one** next step with justification, plus what authorization it needs.
