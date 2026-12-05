---
"@asyncapi/generator-components": patch
"@asyncapi/generator": patch
---

fix: give each Python WebSocket connection its own stop event and app in `connect()` so a closed client can reconnect without a stale worker picking up the new connection
