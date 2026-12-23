---
"@asyncapi/generator": patch
---

Handle empty `parameters: {}` and falsy parameter definitions cleanly in `validateTemplateConfig` (preventing `TypeError` in `isRequiredParamProvided` and self-referential suggestions in `isProvidedParameterSupported`), and reject array `conditionalGeneration` values, non-object/null entries, and `null` or array `validation` schemas in `validateConditionalGeneration`.
