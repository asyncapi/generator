---
"@asyncapi/generator-components": patch
"@asyncapi/generator": patch
---

fix: clear the stop event in the Python WebSocket client's `connect()` so a closed client can reconnect
