import { Text } from '@asyncapi/generator-react-sdk';
import { getRoutePath, toJSStringLiteral } from '@asyncapi/generator-helpers';

/**
 * Renders the route of one endpoint: its route path and the handler called for each client that connects to it.
 * The route path keeps the parameters of the address, as in `/rooms/{roomId}`: the server matches them and passes their values in `params`.
 * The route calls the handler of every send operation when a client connects.
 * It passes each message the client sends to `dispatchMessage` of `src/api/routes.js`, with the ids of the receive operations of the endpoint:
 * only the handler of the operation that the message belongs to is called.
 * A handler comes from the service of its channel in the `services` object, by the operation's `id()`.
 * Channels that share an address share the route, and their services are merged into one.
 *
 * @param {object} props - Component props.
 * @param {string} [props.pathname] - The pathname of the server, which the route path starts with.
 * @param {string} props.address - The address of the endpoint.
 * @param {string[]} props.fileNames - The names of the service files of the channels of the endpoint, without the extension.
 * @param {object[]} props.sendOperations - The send operations of the endpoint, one channel after another.
 * @param {object[]} props.receiveOperations - The receive operations of the endpoint, one channel after another.
 * @returns {JSX.Element} A `Text` component with the `routes.set(...)` statement.
 */
export function Route({ pathname, address, fileNames, sendOperations, receiveOperations }) {
  // JSON.stringify writes the path as a JavaScript string literal, with every quote and backslash escaped.
  const routePath = JSON.stringify(getRoutePath(pathname, address));
  const services = fileNames.map((fileName) => `services[${toJSStringLiteral(fileName)}]`);
  // Every channel has its own service file. Operation ids are unique in a document, so merging the services replaces no handler.
  const isShared = services.length > 1;
  const service = isShared ? 'service' : services[0];
  const mergedService = isShared ? `\n  const service = { ${services.map((item) => `...${item}`).join(', ')} };` : '';
  const connectCalls = sendOperations
    .map((operation) => `\n  await ${service}.${operation.id()}(ws);`)
    .join('');
  // A blank line separates the message listener from the send handlers that follow it.
  const listenerGap = sendOperations.length > 0 && receiveOperations.length > 0 ? '\n' : '';
  const receiveOperationIds = receiveOperations.map((operation) => toJSStringLiteral(operation.id())).join(', ');
  const messageListener = receiveOperations.length > 0
    ? `
  // Listening starts before the send handlers run, so a message the client sends meanwhile isn't lost.
  ws.on('message', async (data, isBinary) => {
    // ws passes every frame as a Buffer. A binary frame stays one, and a text frame is read as text.
    // dispatchMessage reads that text and passes the handler the value that matched its operation.
    const msg = isBinary ? data : data.toString();
    // WebSocket doesn't tell which operation a message belongs to. Only the handler of the operation that the message matches is called.
    // The handler logs the message. A message that reaches no handler is logged by dispatchMessage.
    await dispatchMessage(ws, ${service}, [${receiveOperationIds}], { message: msg, path, query, params });
  });`
    : '';

  return (
    <Text newLines={2}>
      {`routes.set(${routePath}, async (ws, { path, query, params }) => {
  console.log(\`\${util.styleText('yellow', path)} client connected.\`);${mergedService}${messageListener}${listenerGap}${connectCalls}
});`}
    </Text>
  );
}
