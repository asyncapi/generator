---
"@asyncapi/generator-helpers": minor
"@asyncapi/generator-components": patch
"@asyncapi/generator": patch
---

Add `validateVariableLang` helper to validate identifiers across JavaScript, TypeScript, Python, Java, and Dart, and update `getClientName` to sanitize invalid client identifiers. Updated `Readme` (`@asyncapi/generator-components`), WebSocket client templates (JavaScript, Python, Dart, Java Quarkus), and Kafka client template (Java Quarkus) to pass the target language and guard example instance names.
