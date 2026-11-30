import { Text } from '@asyncapi/generator-react-sdk';
import { getMessageExamples, getOperationMessages, getRoutePath } from '@asyncapi/generator-helpers';

/**
 * Picks the message that the example sends for one receive operation:
 * the first example of the operation's first message, or a placeholder when the document has none.
 *
 * @param {object} operation - The AsyncAPI receive operation.
 * @returns {string} The message, as the text that goes over the connection.
 */
function exampleMessage(operation) {
  const placeholder = `TODO: replace with a message for ${operation.id()}`;
  const messages = getOperationMessages(operation);
  if (!messages) {
    return placeholder;
  }
  const examples = getMessageExamples(messages[0]);
  if (!examples) {
    return placeholder;
  }
  const payload = examples.all()[0].payload();
  // Why: the payload of a Message Example Object is optional, an example can have only headers.
  if (payload === undefined) {
    return placeholder;
  }
  return typeof payload === 'string' ? payload : JSON.stringify(payload);
}

/**
 * Renders the entry of one channel in the `channels` object of `example.js`:
 * the path of the channel, with one message for every receive operation of the channel.
 * The example sends these messages as soon as it connects to the channel.
 *
 * @param {object} props - Component props.
 * @param {string} [props.pathname] - The pathname of the server, which the path of the channel starts with.
 * @param {string} props.address - The address of the channel.
 * @param {object[]} props.receiveOperations - The receive operations of the channel, in document order.
 * @returns {JSX.Element} A `Text` component with the `"<path>": [<messages>],` entry.
 */
export function ExampleExchange({ pathname, address, receiveOperations }) {
  const routePath = getRoutePath(pathname, address);
  // JSON.stringify writes the path and each message as a JavaScript string literal, with every quote and line break escaped.
  const messages = receiveOperations.map((operation) => JSON.stringify(exampleMessage(operation))).join(', ');

  return (
    <Text indent={2}>
      {`${JSON.stringify(routePath)}: [${messages}],`}
    </Text>
  );
}
