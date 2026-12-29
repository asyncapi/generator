---
'@asyncapi/generator': minor
'@asyncapi/generator-helpers': minor
'@asyncapi/generator-components': minor
'@asyncapi/keeper': minor
---

Add the baked-in template `core-template-server-websocket-javascript`, which generates a Node.js WebSocket server from an AsyncAPI 3 document. The JavaScript WebSocket client now routes each received message to the handler of its operation, can connect to one channel of the server, and compiles its message schemas once.

#### New template: WebSocket server for JavaScript

`core-template-server-websocket-javascript` is https://github.com/asyncapi-archived-repos/nodejs-ws-template ported to the React engine and the v3 Parser API. It generates a server built on the `ws` package. Parameters: `server` (required) and `asyncapiFileDir`.

- Each path a client can connect to gets one route: the `pathname` of the selected server followed by the address of the channel. Channels that share an address share one route.
- The handlers are in `src/api/services/<channel>.js`. A handler that runs when a client connects sends the example message of its operation, validated with `@asyncapi/keeper`. A handler of a received message logs the message until you add your code to it.
- A channel address can have parameters, as in `/marketdata/{symbol}`. The handlers get their values in `params`.
- The server listens on the port in the host of the selected server, else on 3000. The `PORT` environment variable overrides it.

#### Message routing

A WebSocket message doesn't say which operation it belongs to. The JavaScript client and server now find the operation and call only its handler:

1. **By discriminator.** A payload with `discriminator: <property>` and a `const` on that property gets the messages that have that value.
2. **By schema.** Otherwise the message goes to the operation whose schema accepts it, when that is exactly one operation.
3. **Without a payload.** An operation whose messages have no payload gets a message only when no schema accepts it.

```yaml
components:
  messages:
    newOrder:
      payload:
        type: object
        discriminator: event # the property that tells the messages apart
        properties:
          event:
            type: string
            const: newOrder # the value that routes a message to the operation of this message
```

In the client, every receive operation has a new method `register<OperationId>Handler(handler)`:

```js
// Gets only the messages of the handleTimeStampMessage operation.
client.registerHandleTimeStampMessageHandler((message) => console.log(message));

// Unchanged: gets every message.
client.registerMessageHandler((message) => console.log(message));
```

A message that matches no operation, or more than one, reaches no operation handler: the client logs it, and the server logs it and answers with `{"error": "..."}`. Binary data is never routed.

> **Why a discriminator matters**: a schema that requires nothing accepts almost any message, so a channel with several such receive operations can't tell their messages apart. Give the payloads of such a channel a discriminator.

#### Connecting the client to one channel

`connect` of the JavaScript client takes two optional arguments, so the client can reach the channel paths of a server:

```js
// The channel `rooms` has the address /rooms/{roomId}.
await client.connect('rooms', { roomId: 'lobby' }); // connects to <URL of the client>/rooms/lobby

// Without arguments: connects to the URL of the client, as before.
await client.connect();
```

- `connect(channel)` limits the client to the endpoint of that channel, which is every channel with its address: the send methods of the instance reject an operation of another endpoint, and only the receive operations of the endpoint get messages. `connect()` without arguments stays unscoped.
- The promise rejects for a channel the client does not have, for a parameter without a value, and for a connection to another URL while the client is connected or connecting.

#### What changed in each package

`@asyncapi/keeper`:

- New `compileSchemasForAllOperations(asyncapiFilepath)`. It parses the AsyncAPI document once and returns the compiled schema validators of every send and receive operation, by operation id.
- Fix: the package is now built before it is published. Versions 0.5.0 and 0.5.1 were published without `lib/`, and `require('@asyncapi/keeper')` failed with `Cannot find module`.

`@asyncapi/generator-components`, new components:

- `CompileOperationSchemas` renders a module that exports `compileOperationSchemas()`, which compiles the schemas of all operations once for the whole process.
- `SendOperationsModule` renders a module with one function for every send operation. Each function takes `(message, socket, schemas)`, validates the message and sends it.
- `MessageRouter` renders a module that exports `parseMessage`, `routeMessage` and `routeReceivedMessage`, which find the receive operation of a message.

`@asyncapi/generator-components`, updated components (JavaScript output only, unless noted):

- `Connect` renders `connect(channel, parameters)` and the new `getChannelUrl(channel, parameters)`.
- `OnMessage` also passes a message to the handler of its operation. The handlers of `registerMessageHandler` still get every message.
- `SendOperations`: the static send methods call the functions that `SendOperationsModule` renders. Their arguments and results are the same.
- `DependencyProvider` has the roles `client` (default) and `server`. It no longer renders the `@asyncapi/keeper` require.
- `Handlers` takes `receiveOps` and renders one `handle<OperationId>(message)` function for each of them.
- `OpenConnection` takes `channel` and `parameters` and renders `connect('<channel>', { ... })` with them.
- `CoreMethods` documents `connect(channel, parameters)`.
- `SendInvocations` and `MessageExamples`, all languages: a message example without a payload is left out.

`@asyncapi/generator-helpers`, new helpers:

- `getServerPort(server)`: the port in the host of a server, or `undefined`.
- `getRoutePath(pathname, address)`: the pathname of the server followed by the address of a channel.
- `getServerChannels(server)`: the channels of a server that have an address.
- `getServerEndpoints(server)`: one endpoint for every path of a server, with the channels and operations that share it.
- `getParameterExampleValue(parameter)`: the default of a channel parameter, else its first example, else its first allowed value, else its name.
- `getChannelFileName(channel)`: the id of a channel in kebab-case.
- `getMessageExamplePayloads(message)`: the payload of every example of a message that has one.
- `toKebabCase(inputStr)`: `'/chatRoom'` becomes `'chat-room'`.
- `toSingleLine(inputStr)`: every line break becomes a space.
- `toJSStringLiteral(text)`: the text as a single-quoted JavaScript string literal.
- `escapeCommentEnd(value)`: the value with every `*/` escaped, so it can go into a block comment.
- `getJSDocType(schema, fallbackType)`: the JSDoc type of a schema.
- `getJSDocParam(field, fieldName, scopePropName)`: the JSDoc `@param` lines of a schema property.

`@asyncapi/generator`, templates:

- WebSocket server template: JavaScript. New.
- WebSocket client template: JavaScript. The client is generated with three new files next to `client.js`: `schemas.js`, `sendOperations.js` and `messageRouter.js`. It has the `register<OperationId>Handler` methods and a `this.channels` map with the address and operation ids of every channel. The generated `example.js` connects to one endpoint and uses only its operations.