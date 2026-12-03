# History rewrite of 2026-12-03 — map of old to new commit hashes

## What this is

On 2026-12-03 the local commits of `develop` that had not been published were rewritten to remove protected strings (owner decision D6, point 5: the old-to-new map of every rewritten commit is kept). This file is that map. The record of the operation, its checks, evidence and limits is in [pending-register.md](../roadmap/pending-register.md), `PRIVACY-GUARD`; the guard is described in [privacy-guard.md](privacy-guard.md). The protected strings are not written here.

## How to read it

- **A hash written in a document or in a commit message before this rewrite is an old hash.** Find it by prefix in the first column. A hash that is not listed there was not part of the rewrite.
- Commit messages were kept byte for byte, so some of them still cite old hashes. Dated statements in the documents were not substituted either.
- Author, committer and dates are unchanged. The content of many commits differs from the original (only in lines that matched the protected strings), so **a test or audit run on an old commit was not run on its new image**.
- The published history up to `913ae6a` and the 10 commits after it up to `03087f2` keep their hashes.
- `develop` was replaced; `develop-pre-rewrite` keeps the old history locally. `work/pg-verify-a2`, the stash and the linked worktrees were **not** moved: they still point at old commits. Those old refs hold protected strings and must not be published. Old hashes resolve in a clone only while such a ref or a backup holds the object.
- Commits made after the rewrite are not listed.

## Figures

99 commits processed: 88 changed hash, 11 kept it. 86 changed commits have their new image in `develop`; 2 new objects (the rewritten stash commit and its index commit) were created only in the disposable clones and **do not exist in this repository**. The source of this table is `hash-map-old-new.tsv` of the evidence kept outside the repository (SHA-256 `33604bc7538cf5c68c15145d95963c1b66a5f4f9e765514df5c2fa76adbecbaf`).

## Map

In the order of the rewrite (parents before children).

| Old | New | Subject (unchanged) | Notes |
|---|---|---|---|
| `fdd1eef125bd25a3262a8b9047de86e1e7c4542b` | `fdd1eef125bd25a3262a8b9047de86e1e7c4542b` | docs(auth): consolidate identity retention decisions | unchanged |
| `84ecb979bc2903b12ce7c6605d565f9fa5763f88` | `84ecb979bc2903b12ce7c6605d565f9fa5763f88` | docs(auth): annotate superseded retention and acceptance references | unchanged |
| `d058c63870175d920cafeef943b092764364f96b` | `d058c63870175d920cafeef943b092764364f96b` | docs(auth): annotate J-4 reference to H-5 as superseded by D-7 | unchanged |
| `f0e776bcbfa6517a8fe388bd806257c1bb9fb2ed` | `f0e776bcbfa6517a8fe388bd806257c1bb9fb2ed` | docs(auth): clarify accumulated identity status and nomenclature | unchanged |
| `028c2624f0a3075c6dc9a4b809501dce12d0145b` | `028c2624f0a3075c6dc9a4b809501dce12d0145b` | docs(auth): add ADR-0043 addenda and identity notes to related docs | unchanged |
| `8a0a8a82b745e3c07bdae3084a8cc7892ab91ea9` | `8a0a8a82b745e3c07bdae3084a8cc7892ab91ea9` | docs(auth): add identity notes to database.md and roadmap | unchanged |
| `32192c8e103a2f57e770fdbae8a7d69b709e0389` | `32192c8e103a2f57e770fdbae8a7d69b709e0389` | docs(auth): update M11 retention status in database architecture | unchanged |
| `54ca9bfbf0f6294f12256dba74c9073379631bb4` | `54ca9bfbf0f6294f12256dba74c9073379631bb4` | docs(auth): record approved retirement of public tenant registration | unchanged |
| `2f4dcc4a2d33ced1d4b0ffefb2a438f51d123a77` | `2f4dcc4a2d33ced1d4b0ffefb2a438f51d123a77` | test(database): add destination guards and the F19 profile | unchanged |
| `03087f26154ccac16117e154a6407ef079ef1db6` | `03087f26154ccac16117e154a6407ef079ef1db6` | test(pg-verify): protect the F19 port and keep TEST_DB_PROFILE parent-only | unchanged |
| `d1339bc64faf2722e4f02e96bcbeeece55d32ce8` | `2832c280d6df4ceb9dcf37f58bfa169bc4ba32d4` | test(pg-verify): reliable shutdown, exit code and declared table classification |  |
| `984874494212c712e77794449e77300edc631426` | `ed5aaa58c0f76bf7f44b5b9882bc21b7d30b23fe` | fix(security): reject a malformed tenant id in the support-session guard |  |
| `1207323279d70b4b9ce0f4d1ec592f1eaefe8a74` | `ef2edc7b937ae760d4dcd8594c6d602e71c7c1a7` | refactor(api): extract the lenient JSON body parser from main |  |
| `2f8a83de2949819da1d489cb098186d6829c7a97` | `a52261c0ef0439195074024d3e23fc4c1f29f63d` | fix(security): serialize role deletion against role assignment |  |
| `aab3a4c988ba6d900403359cbd3f9d173093900e` | `933246e99d8ee71e9d0f559fedfe3d67efda17c6` | test(sales): assign locations to approvers in the approval suites |  |
| `efdc65325bfa19480cacc7d32b2c7e3961e8f59d` | `228c5beb248b73ff690a2e7d0a5cca9c72b97d73` | docs(roadmap): move the F19 status update to its place |  |
| `1d6387f3db718c09d8eb42e5603ab3bd7cbfeb10` | `235a4667ca26d15f54ac6dca2bb315de7fdedd29` | security(sales): scope price approvals to assigned locations and fix lock order |  |
| `0144876bdb3d8e56b151d8b2e54f76d503e6e05e` | `e3d8994f20543016867f9718dc2bf5973a89b75e` | test(database): add RLS INSERT/UPDATE/SELECT/DELETE coverage suites |  |
| `536ee13c4e76d0e40bf465f1b6acdeaf39e095df` | `b0387caffdfb130e4e7fe4a8c5f07bec40cd1091` | test(security): add static route and tenant-isolation specs and product-image isolation |  |
| `dfb5864ec64bb0372029b8628bdded2352660755` | `929af6e0d8b3e8bd64aa3d5c61d41087e14157ba` | docs(auth): record the ADR-0043 identity note in CLAUDE.md |  |
| `bb8a46315495cdd0af11173c0030ded0859301a8` | `c87e22bf3ba1742970f6f95cf68266acf1975ff9` | chore(claude): add inventory-change-review skill, subagents and READMEs |  |
| `5aa88fa33a0edcdaac97a042f8b8da3e1bc5159d` | `6f4ba15e06c19bf0d9cd9a57fd47b4dd648b1ed9` | test(api): exclude F19-only and F5 characterization suites from the baseline integration profile |  |
| `4021ee4ecdbffd793bd8b1f2587cb168a392a772` | `143bacadda88fbfac596877f23735a13b38c0b8f` | test(security): add the F5 global-identity reuse characterization suite and its no-reset config |  |
| `dcb6ec879ddb5ff417c35e609f3fa45ed5b192cc` | `381f567f42302b479c797fb2375abd8ccf5c67ed` | chore(tools): add nest --watch diagnostics preload for INC-B54-02 |  |
| `13aaf58409adaddb5e88dc8c7b39e97e29b58469` | `c9e49e9ab656c34f488d2e91ed7cccf8f1cc64b0` | docs(roadmap): register INC-B54-02 as to-verify pending diagnosis |  |
| `94addb68b3754acd62272cfdc937fe66bc492b88` | `7c222cc0e87bb07c47e282d0c1dd59140367fa03` | chore(diagnostics): harden B5 activation and forensic reporting |  |
| `a9435985330c7c6e22e92d7aedb40d88238b9fcb` | `35cf23759e9d76495d022cd0d3603a07c646ba0f` | fix(diagnostics): harden summarize input handling |  |
| `39f7f76d32f17206c3e1ded54bae93b5b66997a6` | `0db13ce0ba34a81039fbbb7fdc135eb03f0eb6e0` | docs(diagnostics): record the F-5 and F-13 fixes |  |
| `5732f7d025f6a4c55b300223abb80c12b2c02dfb` | `6805c2bb69c3c48988da98c108a1b2371dbee1ec` | test(api): isolate registration abuse characterization to F19 |  |
| `04c78d7b0aa4f453c464f6b1f8323f16abf22421` | `159d3cc44e9e39318d06ad0cad95c3264b1c1128` | test(api): characterize public registration abuse from one IP |  |
| `318bc805e494a47579583369c4388dc3da3c6c48` | `f857ac68adf5c52a36b0d303fe12c7be5c01eeac` | test(api): add a no-reset F19 config for register abuse characterization |  |
| `08bb9e8300a5a5c68e51857eda8b98d9fc92fff9` | `1ab085fb49e2a23e82e0ad5568f11a958b448895` | test(api): refuse the destructive reset against the F19 server |  |
| `05b37df10277a93082214e972fd97eea966d72e9` | `178628e2879c92a9ea75cc8c88fadd1016551093` | docs: record the F19 reset veto, its limits and the pending Model A work |  |
| `7ddf535a08974aaa0db19cbf7d051f71d4ccc82a` | `f3c52ec1555d227d0f29b3f81bb940e21403d895` | test(diagnostics): replace the dead assertion in burst.test.cjs |  |
| `2a550bc50ed7fa5f3b41da45acc4fcd7d4775de4` | `87e857ac4ad8b34962099a25c1b08e77ad11010d` | docs: record partial resolution of F-4 burst assertion |  |
| `f3b93aa56932294932007c07c498de42328dbbb6` | `ffaeec8d3f6339352eff79dc34fd3ca29a9cb918` | test(diagnostics): remove dead assertions in F-4 tests |  |
| `592ee13af8f48b656baf457083f1ab792cd2cd94` | `7483bfbaeafc4c29521d42214edf362f447762cf` | docs: record partial resolution of F-4 diagnostic tests |  |
| `b599f8eb911555a828c363abfd491385db534955` | `2adb264cd03cb65164caa320dc9c3705135cef42` | test(diagnostics): harden F-4 preload-static detector and separator coverage |  |
| `fe2f90ba06ee3cbe18e1d41badf3272435a63fb8` | `be7cd3c755991668b3aa258564cd482ade41aa3e` | docs: record resolution of F-4 diagnostic tests |  |
| `a1857f58f22fa1c723674b16d64c89dbc0eea502` | `28b2cf1e7990f20c5aabe9570a0c115e942b34bb` | test(api): complete F19 reset guard port protection |  |
| `e46f375aeabb16cc6d96fa808e48ab15ada2c558` | `470478013dfe6fc042a5ace7b61a7a77528afe2d` | docs: record F19 reset guard port protection (unit B) |  |
| `c4ead1a5562ea685056d00a9fa64c5ff927ac52c` | `0d69cdee6cf33f7b5def4069b0286fa5d69cf11a` | refactor(api): extract F19 destructive reset veto |  |
| `a1714cdb114f37c295ea95f17da9da5e0104681b` | `a6782487d114fd108ae9c6a4fa0e8c099e988be0` | security(api): refuse the F19 server in bootstrap-dev-roles |  |
| `8e6e9cbc945250ace6b19390a517b1f7cedc425e` | `5f737bd71d946fc6585b01196bd0e32e51232e8c` | security(database): refuse the F19 server in reset-demo and demo seed |  |
| `55fcd237e1f87df391f38835ac3965e325c9cdbb` | `9a6e8e127bf8aae2fae805b4562fea7c2f85b970` | security(database): refuse the F19 server in seed:platform-admin |  |
| `323a29da924175db299dff89fd9fcdf5237595e5` | `44f0f7e096716ad7cca634fa61862c2a4c8972e1` | docs: record the F19 veto in the operational commands (U1–U4) |  |
| `fee511a459aa0885a67a15f5d2b33ccb66b816b9` | `4b1b9d16d138b63d2983ebee5eba98d642bc5aa9` | fix(pg-verify): isolate PGOPTIONS during database creation |  |
| `955a2b2ea8b56866fe255c0c4f364e7b04d0826c` | `8e0472bfd10ae0bef1d6e8f9711fcedc0ac2acea` | feat(pg-verify): add structured failure summary |  |
| `553838f4afff6d522d711ddd767e9c08e1d797a4` | `42db704ca8adddeeb928bf58ac2336b7522e67a2` | docs: regularize F19, pg-verify and project-status documentation |  |
| `b0590418012f1320f1cbbadb2a99ab0de11c1189` | `0e36a50125d8299b2244f55a468109fca9b42467` | security(pg-verify): harden embedded shutdown ownership |  |
| `377545621f7dab16acf85d24506e5485cb6045e0` | `97924d5cc0075dad07d1e8414641075d04b687fa` | feat(pg-verify): add embedded lifecycle with bounded exit confirmation |  |
| `a89f1394d68501d6a0fd77456df577cb8a87f50e` | `35cfe8e9afa5c44c51e6d48307cc6e9f4dbf2db3` | security(pg-verify): refuse a pre-existing data directory and busy loopback ports |  |
| `bb31068aceb2be610058c85f051444ceff9ed232` | `1cb151987884ad5e03bf908058cc9112fc657f6a` | security(pg-verify): allow-list the environment of the verifier steps |  |
| `19a4a20a6d624efba430092407b8414e571b2556` | `0391771204685eff879ab30b8032d467375289c6` | — | stash commit; **the new object is not in this repository** |
| `889d2ee438bd2b44df75098e4ce9ba43d59dc444` | `889d2ee438bd2b44df75098e4ce9ba43d59dc444` | — | unchanged; stash commit, outside `develop` |
| `a4960a10f913f59aac0d338ab0ab0f41fcb77072` | `078977774c88b7a8938790c471f91f4cce67dd2a` | — | old tip of `stash`; stash commit; **the new object is not in this repository** |
| `ba2133bd929009ca6b1eadbf28054a5a1fb13ccf` | `a3a2757313db3ca1157f5910e6dd2c7de7f388c8` | security(pg-verify): verify the server identity before creating the database |  |
| `ea2b8fe1538eb812d4bd1d9008109952bd55e5d6` | `fb52944b5f2375f0ecca3164ffcd7e81052ecec8` | fix(pg-verify): wire EmbeddedLifecycle into the embedded start |  |
| `0b770b33bf351a24aa9584ed87a2ffb62e6ce17b` | `fd023280cf40166f80599ba3f76ef05252d4c88f` | fix(pg-verify): clean up after a failed external start | old tip of `work/pg-verify-a2` |
| `7cae976386958b2803ea16fa3126c3769f8a5b24` | `df043646e86999c57a4f494bfcf8ce40c4d40bd2` | docs(pg-verify): synchronize PGV-HARDEN-A status, README and register |  |
| `97d423b2f4f41378fed3abd49ae534a441d58785` | `31c15ab300d2fb0c708ffa2e1bf9cd3b36fb69bd` | fix(pg-verify): keep draining the server log while a step runs |  |
| `4b6b5e27fd3d1773b1ebbe65cca1bfb7d35865cb` | `67e73d5e2ee647c00b2c60f4acfc209de4cf813d` | docs(pg-verify): synchronize PGV-HARDEN-A execution evidence |  |
| `4874f430cdfc1a9d419c7fbcd51c1e0e989f4aef` | `eaf7984245ff0ed79c32c79277b03fe70c0271c5` | security(privacy-guard): add a pre-push guard against publishing protected strings |  |
| `e4af8587054dcb17b79bac8ceb5c09a7476bbee4` | `5801a53efe8d3c404c3ce09fd1b670cb7af4bdb4` | docs(pg-verify): record unit, typecheck and lint validation of PGV-HARDEN-A |  |
| `ff4bf893088d984550d1f14780306bf1761bf6dd` | `a2afc01e5fb875bbb0e48cefb37b6fab02b1d371` | docs(privacy-guard): register PRIVACY-GUARD and refresh the repository snapshots |  |
| `ca8dc09f3e288d048fdd47ae47cf75b4b52e58e9` | `0cd645545ad3718354ba26a5ca0c82146c18c4f6` | docs(privacy-guard): record owner decision D6 on history cleanup scope |  |
| `adfd265c0e0f2cae0c89b4b6b79cba13d94b10f1` | `c65a4a6faed54f366e5d9eeecbd48f723c272866` | fix(api): normalise file headers when the global filter answers a download error |  |
| `84f2cb58f82aa6d94bb3b6c113d9be6ac383b850` | `0200df1bf2eff8c0de412784e5bb49a99331b554` | docs(register): record the confirmed C-03 defect and its verification |  |
| `f3f3adbb2a48a4bff9c43c721aad53382c8061ac` | `fb6002b9548d0e2625951a5d9b4e580a43995e63` | docs: refresh the repository snapshots in CLAUDE.md and roadmap.md |  |
| `355020e648bc05c1f05059c0f26e16297a3735bf` | `e56f2399d2edf21dc0ec50accb11e7176071e5b7` | docs(roadmap): record privacy-guard validation evidence |  |
| `643f24b7bb6d95be81aa4b538a60cad8d593f0e0` | `d1342a41d5ea617a2e71554ffffcf79e88f057da` | docs(privacy-guard): document hook and CI protection layers |  |
| `e27ec5e966fea1ded968ccf3207c52a42df0b592` | `3c0064f7254b414e16b387e5a410b8543c4e3a7c` | docs(roadmap): update the committed state of the C-03 entry |  |
| `fdd440d1333ef54801582f8ac6def72c4c9a482f` | `e2bad5a2864096dea27e84f6d6662134b83abc2a` | docs(roadmap): record the owner's blocking classification of PRIVACY-GUARD |  |
| `28ee6b572d860ba6e71d8b5355b93a1ad8bae39d` | `adeaa6faf0c50dc1478e1b139f4957180b5e4372` | docs(privacy-guard): label the historical 23-file-version figure as communicated |  |
| `4e2d764f1f63d28a4462374427de199ffc9ffd9e` | `6c622f1609be7d16fb62e9debabe7747a1e09d97` | docs(privacy-guard): record the 2026-12-02 hooksPath readings and explain the [C] label |  |
| `1a9e7585a46b731b723c5a7bd86301cd248c3fdc` | `3e5406956cd34ce31158739f45d73ba89398da65` | docs: refresh the repository snapshots after the privacy-guard documentation |  |
| `2214f26287649d340e244ec446c1ffd1398a1d61` | `030ad55109403e6937836cf27c2c89513da7b75a` | docs(rls): reconcile GAP-F19-RLS-IDOR-DEPTH with preserved evidence |  |
| `77cceeaafb7c4a8c7f41a9554bfd9e2d3769fc54` | `741e50adf285fc10d01ad3ce9a5f35975118fc6c` | test(api): verify direct app_tenant own-row RLS mutations |  |
| `39db5c708cb896e4537913b2508b745e95dfa041` | `419ad0f6e406b90e89d652bb5bf4d1d9b8b4a30d` | docs(rls): record direct own-row UPDATE/DELETE evidence and reconcile contradictions |  |
| `c92e3956705f90f76fc89cacace485d8e49bacaf` | `88b90de28e93ff507c8a0805a5dc38c56f950ee5` | test(api): verify tenant table ownership from the catalog |  |
| `ce8f0ef8a98d549667b7fcb297a50c1c9fac7df8` | `71940319725cb03e9d4b0875eeb2221016cd7adb` | docs(rls): record the tenant table ownership check and its run |  |
| `d07d2b2b678612bc67a349a4e30f5ed0ef7af820` | `4821853d770c20eff01c5102097db49288fe20c9` | docs(register): record the local backup and its restore test |  |
| `ce30671c313180ec6b80664384955eb0fceb231e` | `c2fe15cac392079f4aeeed2b3acb2c9202a41d4f` | docs(register): record the second copy of the backup evidence |  |
| `2bee27a524599f6bee0ccaa1b38abe5cf9814088` | `9122525b4261924dc5c28750a9573900dcd1af9a` | docs(register): record the 2026-12-03 full verify run |  |
| `a02db0240f8f5cdb02d907ed5910db70fe11ea28` | `b40669332b9c4f952a8fe88beee99f5418d31461` | fix(sales): stop stating that approvers cannot resolve their own requests |  |
| `da10b23d11f0be9154bf8a1f79795587b7b679ef` | `5498b376db38404bc6f7c4439867303d9d0da55a` | docs(register): record the F6 H5 correction and two price approval findings |  |
| `57e9674919c64a29c59cebed3303fe20bed8bcfe` | `1bc4761ea183d6200167c8abb9d3f1bf2afb6eca` | fix(sales): refuse to approve a price request of a non-pending order |  |
| `ce70ae9e8811b3e389a6c567542f40af6cfabb61` | `1ab2cd7733b2a0f7dc385df2c6bd7e09d5ce89d9` | docs(register): record the price approval defect runs and the status fix |  |
| `a81f2bbc505bf5a6ec5c7ecde7dd03bae0e5f3b8` | `c5a14ec8d92724f3643af46605b596d3e6d3fbfe` | fix(sales): save a price raised out of the exceptional band |  |
| `b6556a6ac6d4150901bd7ddf15532c72337c1636` | `00c4abc231a1ae3c5d765bac6258ddf79ad7e6f9` | docs: record the newPrice contract and the request location scope finding |  |
| `3981ad3d59a85bdef802e1457898a501cb372aee` | `1d4eb6997eaca2ffadefdbb4447bc67bff73e494` | test(ci): expect the privacy-guard job in the workflow spec |  |
| `cf4355e179695e61ff8cdbb0ab98b3f37f2c8314` | `9479ca4ae14b2757320f282bc4e19e0c4ae5475a` | docs(register): record the CI workflow spec correction |  |
| `32e4d087ab4aa2b46eb5bcabde53cf3614a43495` | `2b7139d034626899170a6ebcc5cfe305ace81c63` | docs(register): record the full verify run on cf4355e |  |
| `ccf950f62673a5b9e8252faa84c17a764e5f164f` | `ee1606e337363f2c8779cd449b82a69896cbf81c` | docs(register): record the privacy-guard audits of 2026-12-03 |  |
| `08562a8e11b25fe0816b106c0b8058028e7154f7` | `617d51646ccf33491bdb61674a18404247e618b4` | security(tools): replace identifying strings in comments and test data | became empty |
| `5cf22c0bb249f9ddad0ca8d2646a45e5f24914fd` | `1c4ebd5c133d805a7fef6ddb6745eb944672ffaf` | docs(register): redact local profile paths and a short-name example | became empty |
| `d85ff5addb33e5b0408f97fff546d3d3fd64d6e1` | `31084159a4058fe9a420263a5e0f781b6d476a46` | docs(register): record the privacy-guard correction of 2026-12-03 |  |
| `e45d423ffc54c987e5e95ef838506c9cab3590cb` | `433cba3c1187adba1c14f41d1f31f435e300ada0` | docs(register): record the remote verification and the bundle backup |  |
| `bb0167480536054782df800aa73494c16972fa32` | `caff8c82d0c9e3cc46a74c8497736ece632f786d` | docs(register): record the history-rewrite rehearsals and the autofetch | old tip of `develop` |
