---
'@asyncapi/generator': minor
'@asyncapi/generator-helpers': minor
'@asyncapi/generator-components': minor
'@asyncapi/keeper': minor
---

Add the baked-in template `core-template-server-websocket-javascript`, ported from https://github.com/asyncapi-archived-repos/nodejs-ws-template to the React engine and the v3 Parser API. It generates a Node.js WebSocket server built on the `ws` package from an AsyncAPI 3 document. New `@asyncapi/generator-helpers` exports: `getServerPort`, `getRoutePath`, `getServerChannels`, `getChannelFileName`, `getOperationIds`, `getMessageExamplePayloads`, `toKebabCase`, `toSingleLine`, `toJSStringLiteral`, `toJSPropertyAccess`, `escapeCommentEnd`, `getJSDocParam`, `getJSDocType`.

The JavaScript WebSocket client and server now share the code that compiles the message schemas and the code that validates and sends a message:

- `@asyncapi/keeper`: new `compileSchemasForAllOperations(asyncapiFilepath)`. It parses the AsyncAPI document once and returns the compiled schema validators of every send and receive operation, by operation id. `compileSchemasByOperationId` parses the document on every call. Each call compiles with an AJV instance of its own, so a document whose schemas have an `$id` can be compiled more than once in a process.
- `@asyncapi/generator-components`: new `CompileOperationSchemas` component. It renders a module that exports `compileOperationSchemas()`, which calls `compileSchemasForAllOperations` once for the whole process and returns the validators by operation id.
- `@asyncapi/generator-components`: new `SendOperationFunctions` component. It renders a module with one function for every send operation, by operation id. Each function takes `(message, socket, schemas)`, validates the message against the compiled schemas with `@asyncapi/keeper` and sends it over the given WebSocket connection.
- `@asyncapi/generator-components`: the static send methods that `SendOperations` renders for JavaScript now call the functions of the `SendOperationFunctions` module instead of validating and sending themselves. Their arguments and results are the same. The JavaScript entry of `DependencyProvider` no longer imports `@asyncapi/keeper`, because the two new modules import it.
- WebSocket client template: JavaScript. The client is generated with two new files next to it: `schemas.js`, rendered by `CompileOperationSchemas`, and `sendOperations.js`, rendered by `SendOperationFunctions`. The schemas of send and receive operations are compiled once for all client instances, instead of once per send operation for each instance. The generated client needs the version of `@asyncapi/keeper` that has `compileSchemasForAllOperations`.
- WebSocket server template: JavaScript. The server is generated with `src/lib/schemas.js` and `src/lib/sendOperations.js`, rendered by the same two components. It waits for the schemas to compile before it listens. A handler that runs when a client connects sends the example message of its operation with the function of the operation, which validates it, instead of a placeholder text; an operation without an example in the document sends nothing. The generated `package.json` depends on `@asyncapi/keeper`.
