import { Text } from '@asyncapi/generator-react-sdk';
import { toJSStringLiteral } from '@asyncapi/generator-helpers';
import { unsupportedLanguage } from '../../utils/ErrorHandling';

/**
 * @typedef {'python' | 'javascript' | 'dart'} Language
 * Supported programming languages for the example connect invocation.
 */

/**
 * Writes the arguments of the JavaScript `connect(channel, parameters)` call: the name of the channel,
 * then the values of the parameters in its address as an object. Without a channel there are no arguments.
 *
 * @private
 * @param {string} [channel] - The name of the channel to connect to.
 * @param {Object<string, string>} [parameters] - The value of each parameter in the address of the channel, by parameter name.
 * @returns {string} The code between the parentheses of the call.
 */
const javascriptConnectArguments = (channel, parameters = {}) => {
  if (channel === undefined || channel === null) {
    return '';
  }
  const entries = Object.entries(parameters)
    // A name that is not a valid identifier, such as room-id, is written as a string.
    .map(([name, value]) => `${(/^[A-Za-z_$][\w$]*$/).test(name) ? name : toJSStringLiteral(name)}: ${toJSStringLiteral(String(value))}`);
  const channelArgument = toJSStringLiteral(channel);
  return entries.length > 0 ? `${channelArgument}, { ${entries.join(', ')} }` : channelArgument;
};

/**
 * Per-language configuration for rendering the `client.connect()` invocation
 * line inside the generated runnable example script. Each entry takes the
 * client instance name, the channel and its parameters, and returns `{ text, indent, newLines }`.
 * Only JavaScript uses the channel and the parameters.
 *
 * @type {Record<Language, Function>}
 */
const openConnectionConfig = {
  javascript: (instanceName, channel, parameters) => ({
    text: `await ${instanceName}.connect(${javascriptConnectArguments(channel, parameters)});`,
    indent: 4,
    newLines: 2,
  }),
  python: (instanceName) => ({
    text: `${instanceName}.connect()`,
    indent: 8,
    newLines: 1,
  }),
  dart: (instanceName) => ({
    text: `await ${instanceName}.connect();`,
    indent: 4,
    newLines: 2,
  }),
};

/**
 * Renders the `client.connect()` invocation line for the runnable example
 * script in the chosen language. Sibling of `Close` and
 * `SendInvocations`; meant to be embedded inside the example script.
 *
 * @param {Object} props - Component props.
 * @param {Language} props.language - Target programming language.
 * @param {string} props.instanceName - The client instance variable name (e.g. `echoClient`, `echo_client`).
 * @param {string} [props.channel] - JavaScript only: the name of the channel to connect to. With it the line is `connect('<channel>')`; without it the line is `connect()`, which connects to the URL of the client.
 * @param {Object<string, string>} [props.parameters] - JavaScript only: the value of each parameter in the address of the channel, by parameter name. They are written after the channel, as in `connect('rooms', { roomId: 'lobby' })`.
 * @returns {JSX.Element} A `Text` component containing the connect invocation line.
 * @throws When the specified language is not supported.
 *
 * @example
 * import { OpenConnection } from "@asyncapi/generator-components";
 *
 * function renderOpenConnection() {
 *   return (
 *     <OpenConnection language="javascript" instanceName="echoClient" />
 *   );
 * }
 *
 * renderOpenConnection();
 */
export function OpenConnection({ language, instanceName, channel, parameters }) {
  const supportedLanguages = Object.keys(openConnectionConfig);
  const buildLine = openConnectionConfig[language];

  if (!buildLine) {
    throw unsupportedLanguage(language, supportedLanguages);
  }

  const { text, indent, newLines } = buildLine(instanceName, channel, parameters);

  return (
    <Text indent={indent} newLines={newLines}>
      {text}
    </Text>
  );
}
