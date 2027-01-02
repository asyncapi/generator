---
"@asyncapi/generator": patch
---

`utils.exists()` now uses `fs.promises.access()` instead of passing `fs.constants.F_OK` to `fs.promises.stat()`. `F_OK` is an `fs.access` mode, not a `stat` option, so `stat` threw `ERR_INVALID_ARG_TYPE`; the catch then reported every path — even existing ones — as missing.
