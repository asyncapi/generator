---
"@asyncapi/generator": patch
---

Fix `Generator Error: git is not a function` when `simple-git` 4.x is installed. `simple-git` 4 no longer exports a callable default, so the generator now imports the named `simpleGit` export, which works with both 3.x and 4.x. The `simple-git` dependency moves from `^3.36.0` to `^4.0.1`, so users get the fixes for GHSA-x6jw-m9v5-85vh, GHSA-858h-whjf-mvg5 and GHSA-g4wm-2vf7-vfgr without an override.
