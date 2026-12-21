---
"@asyncapi/generator-components": patch
"@asyncapi/generator-helpers": patch
---

fix: generate valid JavaScript and Dart method names when an operation ID is not a valid identifier (e.g. `send-message` becomes `sendMessage`), keeping the raw ID for schema lookup.
