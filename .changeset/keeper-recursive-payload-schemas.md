---
"@asyncapi/keeper": patch
---

`compileSchema`, `compileSchemas` and `compileSchemasByOperationId` now accept recursive JSON Schemas. Circular object references, such as the payload the AsyncAPI Parser returns for a recursive message schema, are rewritten to local JSON Pointer `$ref`s before AJV compiles the schema, so recursive payloads no longer throw `RangeError: Maximum call stack size exceeded` and nested messages validate correctly.
