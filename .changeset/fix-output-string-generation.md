---
"@asyncapi/generator": patch
---

Return rendered entrypoint content from `Generator.generate()` when `output` is `'string'` and skip `'generate:after'` hooks outside `'fs'` output mode so in-memory string generation does not crash or discard rendered output.
