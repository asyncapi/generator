import { Text } from '@asyncapi/generator-react-sdk';
import { getRoutePath } from '@asyncapi/generator-helpers';

/**
 * Renders the route of one channel: its route path and the handler called for each client that connects to it.
 * The route calls the handler of every send operation when a client connects,
 * and the handler of every receive operation for each message the client sends.
 *
 * @param {object} props - Component props.
 * @param {string} [props.pathname] - The pathname of the server, which the route path starts with.
 * @param {string} props.address - The address of the channel.
 * @param {object[]} props.sendOperations - The send operations of the channel, in document order.
 * @param {object[]} props.receiveOperations - The receive operations of the channel, in document order.
 * @returns {JSX.Element} A `Text` component with the `routes.set(...)` statement.
 */
export function Route({ pathname, address, sendOperations, receiveOperations }) {
  // JSON.stringify writes the path as a JavaScript string literal, with every quote and backslash escaped.
  const routePath = JSON.stringify(getRoutePath(pathname, address));
  const connectCalls = sendOperations
    .map((operation) => `\n  await ${operation.id()}(ws);`)
    .join('');
  // A blank line separates the message listener from the send handlers that follow it.
  const listenerGap = sendOperations.length > 0 && receiveOperations.length > 0 ? '\n' : '';
  const messageCalls = receiveOperations
    .map((operation) => `\n      await ${operation.id()}(ws, { message: msg, path, query });`)
    .join('');
  const messageListener = receiveOperations.length > 0
    ? `
  // Listening starts before the send handlers run, so a message the client sends meanwhile isn't lost.
  ws.on('message', async (data, isBinary) => {
    // ws passes every frame as a Buffer. A text frame goes to the handler as a string.
    const msg = isBinary ? data : data.toString();
    console.log(\`\${util.styleText('yellow', path)} message was received:\`, util.inspect(msg, { depth: null, colors: true }));
    try {${messageCalls}
    } catch (err) {
      console.error(err);
    }
  });`
    : '';

  return (
    <Text newLines={2}>
      {`routes.set(${routePath}, async (ws, { path, query }) => {
  console.log(\`\${util.styleText('yellow', path)} client connected.\`);${messageListener}${listenerGap}${connectCalls}
});`}
    </Text>
  );
}
