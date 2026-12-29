import { Text } from '@asyncapi/generator-react-sdk';
import { toJSStringLiteral } from '@asyncapi/generator-helpers';

/**
 * Renders the constructor of the client. It sets the URL of the server and, for every channel of the server, its address
 * and the ids of the operations of its endpoint. `connect(channel, parameters)` of the client adds the address to the URL.
 * Channels that share an address are one endpoint, so each of them gets the operation ids of all of them.
 *
 * @param {object} props - Component props.
 * @param {string} props.serverUrl - The URL of the server, which the client connects to by default.
 * @param {object[]} [props.endpoints] - The endpoints of the server, as `getServerEndpoints` returns them.
 * @returns {JSX.Element} A `Text` component with the constructor.
 */
export function Constructor({ serverUrl, endpoints = [] }) {
  // Why: server-variable defaults are user-controlled and may contain quotes,
  // backslashes or line breaks. Serialize the URL as a JS string literal so the
  // generated client stays syntactically valid and cannot be injected into.
  const serverUrlLiteral = JSON.stringify(String(serverUrl));
  // The channel names, the addresses and the operation ids come from the document too, so they are written as string literals.
  const toIdList = (operations) => `[${operations.map((operation) => toJSStringLiteral(operation.id())).join(', ')}]`;
  const channelEntries = endpoints
    .flatMap(({ address, channels, sendOperations, receiveOperations }) => channels.map((channel) => `
    [${toJSStringLiteral(channel.id())}, {
      address: ${toJSStringLiteral(address)},
      sendOperationIds: ${toIdList(sendOperations)},
      receiveOperationIds: ${toIdList(receiveOperations)},
    }],`))
    .join('');
  const channelsMap = channelEntries ? `new Map([${channelEntries}\n  ])` : 'new Map()';

  return (
    <Text indent={2}>
      {
        `/*
  * Constructor to initialize the WebSocket client
  * @param {string} url - The WebSocket server URL. Use it if the server URL is different from the default one taken from the AsyncAPI document.
  *   connect(channel, parameters) adds the address of the channel to this URL.
  * @param {boolean} [throwSendErrors=true] - Controls how the instance send methods react to a send failure.
  *   When true (default) the error is re-thrown after the registered error handlers run, so the caller can
  *   handle each failure. When false the error is suppressed after the handlers run, which keeps a
  *   high-throughput producer loop going.
*/
constructor(url, throwSendErrors = true) {
  this.url = url || ${serverUrlLiteral};
  this.channels = ${channelsMap}; // The address and the operation ids of each channel of the server, by channel name
  this.websocket = null;
  this.messageHandlers = [];
  this.receiveOperationHandlers = new Map(); // The handler of each receive operation, by operation id
  this.errorHandlers = [];
  this.outgoingProcessors = [];
  this.compiledSchemas = {};
  this.schemasCompiled = false;
  this.throwSendErrors = throwSendErrors; // Re-throw send failures after handlers run
}
`
      }
    </Text>
  );
}
