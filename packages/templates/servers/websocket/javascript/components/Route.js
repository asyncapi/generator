import { Text } from '@asyncapi/generator-react-sdk';
import { getRoutePath } from '@asyncapi/generator-helpers';
import { toPropertyAccess, toStringLiteral } from '../helpers/javascript';

/**
 * Renders the route of one channel: its route path and the handler called for each client that connects to it.
 * The route path keeps the parameters of the address, as in `/rooms/{roomId}`: the server matches them and passes their values in `params`.
 * The route calls the handler of every send operation when a client connects,
 * and the handler of every receive operation for each message the client sends.
 * It takes each handler from the service of the channel in the `services` object, by the operation's `id()`.
 *
 * @param {object} props - Component props.
 * @param {string} [props.pathname] - The pathname of the server, which the route path starts with.
 * @param {string} props.address - The address of the channel.
 * @param {string} props.fileName - The name of the service file of the channel, without the extension.
 * @param {object[]} props.sendOperations - The send operations of the channel, in document order.
 * @param {object[]} props.receiveOperations - The receive operations of the channel, in document order.
 * @returns {JSX.Element} A `Text` component with the `routes.set(...)` statement.
 */
export function Route({ pathname, address, fileName, sendOperations, receiveOperations }) {
  // JSON.stringify writes the path as a JavaScript string literal, with every quote and backslash escaped.
  const routePath = JSON.stringify(getRoutePath(pathname, address));
  const service = `services[${toStringLiteral(fileName)}]`;
  const connectCalls = sendOperations
    .map((operation) => `\n  await ${service}${toPropertyAccess(operation.id())}(ws);`)
    .join('');
  // A blank line separates the message listener from the send handlers that follow it.
  const listenerGap = sendOperations.length > 0 && receiveOperations.length > 0 ? '\n' : '';
  const messageHandlers = receiveOperations.map((operation) => `${service}${toPropertyAccess(operation.id())}`).join(', ');
  // WebSocket doesn't tell which operation a message belongs to, so the route calls every receive handler.
  const sharedMessageNote = receiveOperations.length > 1
    ? '\n    // Every handler below is called for each message: a handler has to ignore the messages of the other operations.'
    : '';
  const messageListener = receiveOperations.length > 0
    ? `
  // Listening starts before the send handlers run, so a message the client sends meanwhile isn't lost.
  ws.on('message', async (data, isBinary) => {
    // ws passes every frame as a Buffer. A binary frame stays one, and a text frame goes to the handlers parsed.
    const msg = isBinary ? data : parseText(data.toString());
    console.log(\`\${util.styleText('yellow', path)} message was received:\`, util.inspect(msg, { depth: null, colors: true }));${sharedMessageNote}
    for (const handler of [${messageHandlers}]) {
      // Each handler has its own try, so a handler that throws doesn't stop the ones after it.
      try {
        await handler(ws, { message: msg, path, query, params });
      } catch (err) {
        console.error(err);
      }
    }
  });`
    : '';

  return (
    <Text newLines={2}>
      {`routes.set(${routePath}, async (ws, { path, query, params }) => {
  console.log(\`\${util.styleText('yellow', path)} client connected.\`);${messageListener}${listenerGap}${connectCalls}
});`}
    </Text>
  );
}
