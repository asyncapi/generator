import { Text } from '@asyncapi/generator-react-sdk';

export function Constructor({ serverUrl, sendOperations, query }) {
  const sendOperationsId = sendOperations.map((operation) => operation.id());
  const sendOperationsArray = JSON.stringify(sendOperationsId);
  // Why: server-variable defaults are user-controlled and may contain quotes,
  // backslashes or line breaks. Serialize the URL as a JS string literal so the
  // generated client stays syntactically valid and cannot be injected into.
  const serverUrlLiteral = JSON.stringify(String(serverUrl));

  // Query parameters declared in the channel `ws` binding, as a Map of
  // parameter name to its default value ('' when the binding has no default).
  const queryParamsArray = query ? Array.from(query.entries()) : [];
  const hasQueryParams = queryParamsArray.length > 0;
  // Only parameters with a binding default are sent when the caller does not
  // provide a value; parameters without a default are omitted until provided.
  // Serialize as a JS object literal for the same injection-safety reason as
  // the server URL above: names and defaults come from the AsyncAPI document.
  const defaultQueryParams = {};
  for (const [name, defaultValue] of queryParamsArray) {
    if (defaultValue !== '') {
      defaultQueryParams[name] = defaultValue;
    }
  }
  const defaultQueryParamsLiteral = JSON.stringify(defaultQueryParams);
  const queryParamsDocs = queryParamsArray
    .map(([name, defaultValue]) => {
      // Keep document-controlled names from breaking out of the JSDoc comment.
      const safeName = String(name).replace(/[^\w.-]/g, '');
      const defaultNote = defaultValue !== '' ? ' Defaults to the binding default.' : '';
      return `  * @param {string} [queryParams.${safeName}] - Query parameter from the channel ws binding.${defaultNote}`;
    })
    .join('\n');

  const queryParamsParam = hasQueryParams ? ', queryParams = {}' : '';
  const queryParamsJsDoc = hasQueryParams
    ? `\n  * @param {object} [queryParams] - Values for the query parameters declared in the channel ws binding.\n${queryParamsDocs}`
    : '';
  const urlAssignment = hasQueryParams
    ? `const baseUrl = url || ${serverUrlLiteral};
  const mergedQueryParams = { ...${defaultQueryParamsLiteral}, ...queryParams };
  const queryString = new URLSearchParams(
    Object.entries(mergedQueryParams).filter(([, value]) => value !== undefined && value !== null)
  ).toString();
  const fragmentIndex = baseUrl.indexOf('#');
  const urlWithoutFragment = fragmentIndex === -1 ? baseUrl : baseUrl.slice(0, fragmentIndex);
  const fragment = fragmentIndex === -1 ? '' : baseUrl.slice(fragmentIndex);
  const separator = urlWithoutFragment.includes('?') ? '&' : '?';
  this.url = queryString ? \`\${urlWithoutFragment}\${separator}\${queryString}\${fragment}\` : baseUrl;`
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
