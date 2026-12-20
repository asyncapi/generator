---
"@asyncapi/generator": minor
"@asyncapi/generator-helpers": major
---

WebSocket client templates: the JavaScript client now supports query parameters declared in the channel `ws` binding, matching the Python client. The generated constructor accepts an optional `queryParams` object after `throwSendErrors`; binding defaults are sent when no value is provided, parameters without a default are omitted until provided, and values are URL-encoded and merged with any query string already present in the server URL. Binding defaults are only sent to the document's default endpoint (an overridden URL receives only values the caller passes explicitly), and for a repeated key the precedence is caller value over URL value over binding default, so each key is sent once. The helpers now report `undefined` (instead of an empty string) for query parameters without a binding default, so an explicit empty-string default is preserved instead of being treated as no default; consumers of `getQueryParams`/`getQueryParamsForAllChannels` must handle the `undefined` value; this return-value change is a breaking change for `@asyncapi/generator-helpers`, hence the major bump.
