import { Text } from '@asyncapi/generator-react-sdk';
import { getMessageExamplePayloads, getOperationMessages, getParameterExampleValue, getRoutePath, toJSStringLiteral } from '@asyncapi/generator-helpers';

/**
 * Picks the message that the example sends for one receive operation:
 * the first example payload of the operation's first message, or a placeholder when the document has none.
 *
 * @param {object} operation - The AsyncAPI receive operation.
 * @returns {string} The message, as the text that goes over the connection.
 */
function exampleMessage(operation) {
  const messages = getOperationMessages(operation);
  const payload = messages ? getMessageExamplePayloads(messages[0])[0] : undefined;
  if (payload === undefined) {
    return `TODO: replace with a message for ${operation.id()}`;
  }
  return typeof payload === 'string' ? payload : JSON.stringify(payload);
}

/**
 * Fills the parameters of a channel address with a value the example can connect with, which `getParameterExampleValue` gives.
 * The value is percent-encoded, so a character such as `?` or `/` stays part of the value.
 *
 * @param {string} address - The address of the channel, as in `/rooms/{roomId}`.
 * @param {object[]} parameters - The AsyncAPI parameters of the channel.
 * @returns {string} The address with a value in place of every parameter.
 */
function fillParameters(address, parameters) {
  return parameters.reduce(
    (filled, parameter) => filled.replaceAll(`{${parameter.id()}}`, encodeURIComponent(getParameterExampleValue(parameter))),
    address
  );
}

/**
 * Renders the entry of one endpoint in the `channels` object of `example.js`, under the route path of the endpoint:
 * a path the example can connect to, with a value in place of every parameter of the route path,
 * and one message for every receive operation of the endpoint.
 * Each message is on its own line, followed by the name of the operation it is for.
 * The example sends these messages as soon as it connects to the endpoint.
 *
 * @param {object} props - Component props.
 * @param {string} [props.pathname] - The pathname of the server, which the path of the endpoint starts with.
 * @param {string} props.address - The address of the endpoint.
 * @param {object[]} [props.parameters] - The AsyncAPI parameters of the channels of the endpoint. The path to connect to has a value in place of each.
 * @param {object[]} props.receiveOperations - The receive operations of the endpoint, one channel after another.
 * @returns {JSX.Element} A `Text` component with the `'<route path>': { path: '<path>', messages: [<messages>] },` entry.
 */
export function ExampleExchange({ pathname, address, parameters = [], receiveOperations }) {
  const routePath = toJSStringLiteral(getRoutePath(pathname, address));
  const path = toJSStringLiteral(getRoutePath(pathname, fillParameters(address, parameters)));
  const messages = receiveOperations
    // A line break in the id would end the line comment, and the rest of the id would be read as code.
    .map((operation) => `\n    ${toJSStringLiteral(exampleMessage(operation))}, // ${operation.id().replaceAll(/\p{Zl}|\p{Zp}|[\r\n]/gu, ' ')}`)
    .join('');
  // The closing bracket of a channel with messages goes on its own line.
  const closing = receiveOperations.length > 0 ? '\n  ]' : ']';

  return (
    <Text indent={2}>
      {`${routePath}: {
  path: ${path},
  messages: [${messages}${closing},
},`}
    </Text>
  );
}
