import { Text } from '@asyncapi/generator-react-sdk';

export function Constructor({ serverUrl, sendOperations, query }) {
  const sendOperationsId = sendOperations.map((operation) => operation.id());
  const sendOperationsArray = JSON.stringify(sendOperationsId);
  // Why: server-variable defaults are user-controlled and may contain quotes,
  // backslashes or line breaks. Serialize the URL as a JS string literal so the
  // generated client stays syntactically valid and cannot be injected into.
  const serverUrlLiteral = JSON.stringify(String(serverUrl));
  // Endpoint identity ignores any query string/fragment, so the document
  // default endpoint with an existing query still counts as the default.
  const defaultEndpointLiteral = JSON.stringify(String(serverUrl).split('#')[0].split('?')[0]);

  // Query parameters declared in the channel `ws` binding, as a Map of
  // parameter name to its default value (undefined when the binding declares
  // no default, so an explicit empty-string default stays distinguishable).
  const queryParamsArray = query ? Array.from(query.entries()) : [];
  const hasQueryParams = queryParamsArray.length > 0;
  // Only parameters with a binding default are sent when the caller does not
  // provide a value; parameters without a default are omitted until provided,
  // while an explicit empty-string default is kept and sent as `name=`.
  // Serialize the defaults as [name, value] entries, not an object literal:
  // names and defaults come from the AsyncAPI document, and an object literal
  // would silently drop a parameter named `__proto__` (it sets the prototype
  // instead of creating an own property). globalThis.Object.fromEntries in the generated
  // client restores every entry as data.
  const defaultQueryParamEntries = queryParamsArray.filter(([, defaultValue]) => defaultValue !== undefined);
  const defaultQueryParamEntriesLiteral = JSON.stringify(defaultQueryParamEntries);
  const queryParamsDocs = queryParamsArray
    .map(([name, defaultValue]) => {
      // Keep document-controlled names from breaking out of the JSDoc comment.
      const safeName = String(name).replace(/[^\w.-]/g, '');
      const defaultNote = defaultValue !== undefined ? ' Defaults to the binding default.' : '';
      return `  * @param {string} [queryParams.${safeName}] - Query parameter from the channel ws binding.${defaultNote}`;
    })
    .join('\n');

  const queryParamsParam = hasQueryParams ? ', queryParams = {}' : '';
  const queryParamsJsDoc = hasQueryParams
    ? `\n  * @param {object} [queryParams] - Values for the query parameters declared in the channel ws binding. Binding defaults are only sent to the default server URL from the AsyncAPI document; when a different url is given, pass values explicitly here to send them. A value given here wins over the same key already present in the url, and null suppresses the key.\n${queryParamsDocs}`
    : '';
  // Collision and forwarding rules for the generated constructor, explicit so
  // a receiver never sees two values for one key and document-owned defaults
  // are never leaked to a different endpoint by accident:
  // - Binding defaults are only sent to the document's default endpoint. When
  //   the caller overrides `url` with a different endpoint, defaults are not
  //   forwarded; the caller opts in per parameter via `queryParams`.
  // - Precedence for a single key is: caller `queryParams` value (a null or
  //   undefined value suppresses the key) over a value already present in the
  //   URL query string over the binding default. Existing URL pairs for keys
  //   that are not appended are preserved verbatim, including repeats.
  // - An explicit `queryParams` of null is treated as an empty object.
  const urlAssignment = hasQueryParams
    ? `const requestedUrl = typeof url === 'string' ? url.replace(/[\\t\\n\\r]/g, '').replace(/^[\\u0000-\\u0020]+|[\\u0000-\\u0020]+$/g, '') : '';
  const baseUrl = requestedUrl || ${serverUrlLiteral}.replace(/[\\t\\n\\r]/g, '').replace(/^[\\u0000-\\u0020]+|[\\u0000-\\u0020]+$/g, '');
  const callerQueryParamEntries = globalThis.Object.entries(queryParams ?? {});
  const fragmentIndex = baseUrl.indexOf('#');
  const urlWithoutFragment = fragmentIndex === -1 ? baseUrl : baseUrl.slice(0, fragmentIndex);
  const fragment = fragmentIndex === -1 ? '' : baseUrl.slice(fragmentIndex);
  const queryIndex = urlWithoutFragment.indexOf('?');
  const urlWithoutQuery = queryIndex === -1 ? urlWithoutFragment : urlWithoutFragment.slice(0, queryIndex);
  const existingQueryPairs = queryIndex === -1 ? [] : urlWithoutFragment.slice(queryIndex + 1).split('&').filter(Boolean);
  // Endpoint identity is compared after WHATWG URL normalization, so host
  // case and an explicit default port (WSS://EXAMPLE.COM/ws,
  // wss://example.com:443/ws) still count as the document default endpoint,
  // while distinct paths (/ws vs /ws/) stay distinct. Unparseable values
  // fall back to the raw string; the original URL spelling (host case,
  // explicit port) is kept for transmission. Parser-ignored boundary
  // whitespace and tab/newline characters are removed up front, so an
  // endpoint that only matches after normalization does not gain a
  // literal space in its path when parameters are appended. The
  // platform parsers and Object/Set helpers are qualified via
  // globalThis so a generated client class named URL, Object or
  // Set cannot shadow them.
  const normalizeEndpoint = (endpoint) => {
    try {
      const parsed = new globalThis.URL(endpoint);
      parsed.search = '';
      parsed.hash = '';
      return parsed.href;
    } catch {
      return endpoint;
    }
  };
  const defaultQueryParamEntries = normalizeEndpoint(urlWithoutQuery) === normalizeEndpoint(${defaultEndpointLiteral}) ? ${defaultQueryParamEntriesLiteral} : [];
  const appendedQueryParamKeys = new globalThis.Set([...defaultQueryParamEntries, ...callerQueryParamEntries].map(([name]) => name));
  // The leading '&' keeps URLSearchParams from stripping a '?' that is part
  // of the first parameter name (e.g. '?mode' in 'ws??mode=manual'), and the
  // removal pass decodes names with the same forgiving form decoder, so an
  // invalid sequence like '%FF' matches U+FFFD in both passes.
  const existingAppendedEntries = [...new globalThis.URLSearchParams('&' + existingQueryPairs.join('&')).entries()]
    .filter(([name]) => appendedQueryParamKeys.has(name));
  const mergedQueryParams = globalThis.Object.fromEntries([...defaultQueryParamEntries, ...existingAppendedEntries, ...callerQueryParamEntries]);
  const queryString = new globalThis.URLSearchParams(
    globalThis.Object.entries(mergedQueryParams).filter(([, value]) => value !== undefined && value !== null)
  ).toString();
  const keptQueryPairs = existingQueryPairs.filter((pair) => {
    const name = [...new globalThis.URLSearchParams('&' + pair.split('=')[0]).keys()][0] ?? '';
    return !appendedQueryParamKeys.has(name);
  });
  const allQueryPairs = queryString ? [...keptQueryPairs, queryString] : keptQueryPairs;
  this.url = allQueryPairs.length ? \`\${urlWithoutQuery}?\${allQueryPairs.join('&')}\${fragment}\` : \`\${urlWithoutQuery}\${fragment}\`;`
    : `this.url = url || ${serverUrlLiteral};`;

  return (
    <Text indent={2}>
      {
        `/*
  * Constructor to initialize the WebSocket client
  * @param {string} url - The WebSocket server URL. Use it if the server URL is different from the default one taken from the AsyncAPI document.
  * @param {boolean} [throwSendErrors=true] - Controls how the instance send methods react to a send failure.
  *   When true (default) the error is re-thrown after the registered error handlers run, so the caller can
  *   handle each failure. When false the error is suppressed after the handlers run, which keeps a
  *   high-throughput producer loop going.${queryParamsJsDoc}
*/
constructor(url, throwSendErrors = true${queryParamsParam}) {
  ${urlAssignment}
  this.websocket = null;
  this.messageHandlers = [];
  this.errorHandlers = [];
  this.outgoingProcessors = [];
  this.compiledSchemas = {};
  this.schemasCompiled = false;
  this.sendOperationsId = ${sendOperationsArray};
  this.throwSendErrors = throwSendErrors; // Re-throw send failures after handlers run
}
`
      }
    </Text>
  );
}
