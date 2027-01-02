---
"@asyncapi/generator": patch
---

`utils.exists()` now uses `fs.promises.access()` instead of passing `fs.constants.F_OK` to `fs.promises.stat()`. `F_OK` is an `fs.access` mode, not a `stat` option. Node.js 24 and 25 ignore it, but recent Node.js 26 releases (seen on 26.13.1) throw `ERR_INVALID_ARG_TYPE`, and the catch then reported every path, even existing ones, as missing.
