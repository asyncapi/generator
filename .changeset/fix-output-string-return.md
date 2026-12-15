---
"@asyncapi/generator": patch
---

Return the rendered result from `Generator.generate()` when `output` is `'string'`, and skip filesystem `generate:after` hooks unless `output` is `'fs'`.
