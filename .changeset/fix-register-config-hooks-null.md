---
"@asyncapi/generator": patch
---
Guard registerConfigHooks against a null templateConfig.hooks value so templates that leave hooks unset in .ageneratorrc or package.json no longer crash generation with a TypeError from Object.keys(null).
