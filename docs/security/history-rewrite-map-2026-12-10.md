# History rewrite of 2026-12-10 — map of old to new commit hashes

> **PRELIMINARY.** The definitive rebuilt commits do not exist yet. Every `PENDIENTE` is filled in after they are created. **A full update of this map is deferred until that rebuild** (owner decision `[C]`, 2026-12-11; no independent primary evidence is preserved).

## What this is

The local commits of `develop` after `e059f7d` that had not been published are to be rebuilt locally. Code changes will be reapplied one by one; documentation will be regrouped into fewer commits written from its final state. **The definitive rebuild has not been executed:** the notes in the table describe its plan, not an existing result, and those commits still carry their original hashes.

**Sequence already done** (read from the local Git log `[V]`; local only, nothing published; no `fetch` was made):

1. On 2026-12-09 the local `develop` branch was renamed to a local ref that is not published and is not part of this map.
2. A new local `develop` was created at `b6d63c5` (U-R2 technical closure).
3. One commit was cherry-picked onto it; the result on the new `develop` is `6b82ba2` (`security(core): make self-modification guards independent of UUID letter case`).
4. Later commits were added on 2026-12-10: `b34bec3` and `b0f7a3e`. `b0f7a3e` is after the range of this map and is **not** mapped here.

This sequence is not a rebuild of the range and does not fill the `New` column: no new-to-old correspondence is asserted for it.

**This file does not authorize publication.** The restriction recorded in [ADR-0036](../decisions/0036-tenant-onboarding-and-support.md) stays in force, also for the rebuilt history.

**Scope:** the 24 rows of the table cover the commits after `e059f7d` and up to `b34bec3`. Of them, 22 are rows whose hash is to be matched with a new one after the rebuild (`PENDIENTE`, including `b34bec3`), and 2 are marked `n/a`: `b6d63c5` (base on which the new `develop` was created) and `6b82ba2` (result of the cherry-pick). The two `n/a` rows are not old hashes awaiting a correspondence, and this map does not decide what the definitive rebuild does with them. The count of 22 does not claim that those commits are absent from the current local `develop`. No other hash is covered (for the earlier rewrite see [the 2026-12-03 map](history-rewrite-map-2026-12-03.md)).

## How to read it

- A hash of this range, wherever it appears (a document or a commit message), is a pre-rebuild hash awaiting a correspondence, **except** `b6d63c5` and `6b82ba2` (rows `n/a`, as explained above). `b34bec3` was created on 2026-12-10 on the new local `develop` and exists there now; it is still in the range to be rebuilt (row `PENDIENTE`), so its current hash is not final. Find a hash by prefix in the first column.
- Dated statements are not substituted. **A test or audit run on an old commit was not run on its new image.**
- Old hashes resolve only in a clone that still holds the original objects; those refs must not be published.

## Planned documentation commits

| Id | Content | Hash |
|---|---|---|
| D-A | ADR-0044, ADR-0036 and the decision index | `PENDIENTE` |
| D-B | Pending register, roadmap and architecture documents | `PENDIENTE` |

A third documentation commit (D-C) will add this file and the pointer note of the register. Its hash is not written here: a file cannot contain the hash of its own commit.

## Map

| Old | Date | Original subject | New |
|---|---|---|---|
| `5f107cbf6e360e489941aeb90f6f70374f4edd7a` | 2026-12-08 | docs(adr): add ADR-0044 location-scoped stock reads | `PENDIENTE` (folded into D-A) |
| `2c61c3db36a1a1ca8929cbf45a0d01c204c232da` | 2026-12-08 | docs(register): record the WSR-H6 policy and delivery split | `PENDIENTE` (folded into D-B) |
| `ba68972bc492717778a1cd97a5967d5fda23d7bf` | 2026-12-08 | docs(register): record the owner resolution of D6 point 6 | `PENDIENTE` (folded into D-B) |
| `6f144bf422338f9bbec98569b7095217a52c5c6b` | 2026-12-08 | docs(adr): record the U3b owner decisions on reporting scope | `PENDIENTE` (folded into D-A) |
| `7faf9bcd54cc53e589b550c3e3dfc8bee086af2f` | 2026-12-08 | docs(register): point to the U3b decisions of ADR-0044 | `PENDIENTE` (folded into D-B) |
| `2f0415a0a1386527787b8f66b3fa391116fe39ca` | 2026-12-08 | feat(inventory): add explicit stock scope helper and resolver | `PENDIENTE` (C1: same change, reapplied) |
| `845da6f139b8f011d3019df6a928e4033985752c` | 2026-12-08 | feat(reports): scope movements-summary to the reader's locations | `PENDIENTE` (C2: same change, reapplied) |
| `0086a48bfa810526b41f0da96c63c2b71f710395` | 2026-12-08 | docs(register): record I1 and I2 of WSR-H6 as implemented, not verified | `PENDIENTE` (folded into D-B) |
| `e7a07087346181757ac144c3773c9fffa2ffe5ad` | 2026-12-08 | docs(adr): record the support-session stock scope policy in ADR-0036 and ADR-0044 | `PENDIENTE` (folded into D-A) |
| `b4a07382873875e58a737fba732ab66fdee69ae2` | 2026-12-08 | fix(auth): enforce active platform admin for support sessions | `PENDIENTE` (C3: same change, reapplied) |
| `69f9b425eedc24167eff3568696388b31d4f6a23` | 2026-12-08 | test(auth): fix platform admin guard spec typing | `PENDIENTE` (C4: same change, reapplied) |
| `d0be0a8d22d43b106e0217bf87649795e916a7ae` | 2026-12-08 | fix(auth): block support start for inactive admins | `PENDIENTE` (C5: same change, reapplied) |
| `e23998f73c27f140869a1493f557a5c5e24b69d1` | 2026-12-08 | docs(inventory): document support session stock scope policy | `PENDIENTE` (folded into D-A and D-B) |
| `56573321bca27cef7fc2ca588f74b07cb82c3890` | 2026-12-09 | feat(inventory): scope balances reads to reader locations | `PENDIENTE` (C6: same change, reapplied) |
| `1143ea371884a39f4b6e0914f73aa61cace7c1f7` | 2026-12-09 | docs(inventory): record balances location scope status | `PENDIENTE` (folded into D-A and D-B) |
| `2de8a7e2ed795100f5eefbd66885d45b236a4663` | 2026-12-09 | docs(inventory): record approved U-R1 reader design | `PENDIENTE` (folded into D-B) |
| `0ff8741429622fd03cef3e124a2893fdbaa94d47` | 2026-12-09 | feat(inventory): build discriminated stock reader in TenantGuard | `PENDIENTE` (C7: same change, reapplied) |
| `cfaf680923e1f2b648007632678d82cb18edf7b6` | 2026-12-09 | docs(inventory): record U-R1 implementation status | `PENDIENTE` (folded into D-B) |
| `4f04e83fca6834e7010fad95ed5c4bc707051da9` | 2026-12-09 | feat(inventory): resolve tenant-wide support stock reads | `PENDIENTE` (C8: same change, reapplied) |
| `f4291428640793e8e3b23a759a72bb3e9d6ae6f1` | 2026-12-09 | docs(inventory): record U-R2 unit A implementation status | `PENDIENTE` (folded into D-A and D-B) |
| `0bdd6931b7e69853b11e2cd8c0592d7c922a25fc` | 2026-12-09 | test(inventory): verify location-scoped support stock reads | `PENDIENTE` (C9: same change, reapplied) |
| `b6d63c53a63c135c1b0884476208bdc531239642` | 2026-12-09 | docs(inventory): record U-R2 technical closure | `n/a`: base on which the new local `develop` was created; not an old hash awaiting a correspondence |
| `6b82ba2ecc3f937b365011f2214899adf70ac0c6` | 2026-12-09 | security(core): make self-modification guards independent of UUID letter case | `n/a`: result of the cherry-pick onto the new local `develop`; not an old hash awaiting a correspondence |
| `b34bec3cf9a747d01c12e8704e73c24180c5fffc` | 2026-12-10 | docs(security): record H-UUID fix | `PENDIENTE` (folded into D-B) |
