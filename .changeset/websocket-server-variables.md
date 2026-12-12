---
"@asyncapi/generator-helpers": minor
"@asyncapi/generator": patch
---

- **New helper**: `getServerPathname` returns the server pathname with server variables resolved.
- **Updated helpers**: `getServerUrl` and `getServerHost` now replace `{variable}` placeholders with the variable's `default`. A placeholder without a default is kept.
- **WebSocket client templates**: the server URL now uses the variable defaults, and the URL is escaped in the generated code:
  - JavaScript
  - Python
  - Dart (also escapes `$`)
  - Java (Quarkus): the path in `@WebSocketClient` and in the connector URI is resolved and escaped
