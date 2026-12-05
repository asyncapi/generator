---
"@asyncapi/generator-components": patch
"@asyncapi/generator": patch
---

fix: give each Python WebSocket connection its own stop event and app so a closed client can reconnect without stale or late-starting workers leaving orphaned connections
