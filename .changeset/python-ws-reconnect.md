---
"@asyncapi/generator-components": patch
"@asyncapi/generator": patch
---

WebSocket client templates: Python. The `Connect` and `CloseConnection` components now give each connection its own stop event and app, so a closed client can reconnect without stale or late-starting workers leaving orphaned connections. Callbacks from a replaced connection no longer reach the user's handlers.
