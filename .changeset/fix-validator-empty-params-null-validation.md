---
"@asyncapi/generator": patch
---

Handle empty `parameters: {}` cleanly in `validateTemplateConfig` when unknown parameters are provided, and reject `null` or array `validation` schemas in `validateConditionalGeneration`.
