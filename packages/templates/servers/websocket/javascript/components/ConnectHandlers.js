import { Text } from '@asyncapi/generator-react-sdk';
import { toSingleLine } from '@asyncapi/generator-helpers';

/**
 * Renders one connect handler for every send operation of a channel.
 * The generated server calls these handlers when a client connects to the channel.
 * Each handler is named by the operation's `id()`, the name `src/api/routes.js` imports it by.
 *
 * @param {object} props - Component props.
 * @param {object[]} props.operations - The send operations of the channel, in document order.
 * @returns {JSX.Element[]} One `Text` component per operation.
 */
export function ConnectHandlers({ operations }) {
  return operations.map((operation) => (
    <Text>
      {`
/**
 * ${toSingleLine(operation.summary() || operation.description() || '').trim()}
 * @param {object} ws WebSocket connection.
 */
service.${operation.id()} = async (ws) => {
  ws.send('Message from ${operation.id()}: Implement here your business logic that sends messages to a client after it connects.');
};`}
    </Text>
  ));
}
