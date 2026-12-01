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
 * Fills the parameters of a channel address with a value the example can connect with:
 * the default of the parameter, else its first example, else its first allowed value, else its own name.
 *
 * @param {string} address - The address of the channel, as in `/rooms/{roomId}`.
 * @param {object[]} parameters - The AsyncAPI parameters of the channel.
 * @returns {string} The address with a value in place of every parameter.
 */
function fillParameters(address, parameters) {
  return parameters.reduce((filled, parameter) => {
    // Why: the Parser gives the `default`, `examples` and `enum` of an AsyncAPI 3 Parameter Object through `schema()`.
    const schema = parameter.schema();
    const value = schema.default() ?? schema.examples()?.[0] ?? schema.enum()?.[0] ?? parameter.id();
    return filled.replaceAll(`{${parameter.id()}}`, value);
  }, address);
}

/**
 * Writes a text as a single-quoted JavaScript string literal.
 * A JSON message is full of double quotes, which need no escaping between single quotes.
 *
 * @param {string} text - The text to write.
 * @returns {string} The string literal, with its quotes.
 */
function toStringLiteral(text) {
  // JSON.stringify escapes every backslash, line break and double quote. Its double quotes go back to plain ones and the single quotes are escaped instead.
  const escaped = JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, '\\\'');
  return `'${escaped}'`;
}

/**
 * Renders the entry of one channel in the `channels` object of `example.js`:
 * the path of the channel, with one message for every receive operation of the channel.
 * Each message is on its own line, followed by the name of the operation it is for.
 * The example sends these messages as soon as it connects to the channel.
 *
 * @param {object} props - Component props.
 * @param {string} [props.pathname] - The pathname of the server, which the path of the channel starts with.
 * @param {string} props.address - The address of the channel.
 * @param {object[]} [props.parameters] - The AsyncAPI parameters of the channel. The path has a value in place of each.
 * @param {object[]} props.receiveOperations - The receive operations of the channel, in document order.
 * @returns {JSX.Element} A `Text` component with the `'<path>': [<messages>],` entry.
 */
export function ExampleExchange({ pathname, address, parameters = [], receiveOperations }) {
  const routePath = toStringLiteral(getRoutePath(pathname, fillParameters(address, parameters)));
  const messages = receiveOperations
    .map((operation) => `\n  ${toStringLiteral(exampleMessage(operation))}, // ${operation.id()}`)
    .join('');
  // The closing bracket of a channel with messages goes on its own line.
  const closing = receiveOperations.length > 0 ? '\n]' : ']';

  return (
    <Text indent={2}>
      {`${routePath}: [${messages}${closing},`}
    </Text>
  );
}
