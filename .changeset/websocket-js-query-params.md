---
"@asyncapi/generator": minor
---

WebSocket client templates: the JavaScript client now supports query parameters declared in the channel `ws` binding, matching the Python client. The generated constructor accepts an optional `queryParams` object after `throwSendErrors`; binding defaults are sent when no value is provided, parameters without a default are omitted until provided, and values are URL-encoded and merged with any query string already present in the server URL.
