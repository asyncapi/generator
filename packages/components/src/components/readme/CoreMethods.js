import { Text } from '@asyncapi/generator-react-sdk';
import { unsupportedLanguage } from '../../utils/ErrorHandling';

/**
 * @typedef {'python' | 'javascript'} Language
 * Supported programming languages.
 */

const methodConfig = {
  python: {
    connect: 'connect()',
    connectDocs: 'Establishes a WebSocket connection.',
    msgHandler: 'register_message_handler(handler_function)',
    errHandler: 'register_error_handler(handler_function)',
  },
  javascript: {
    connect: 'connect(channel, parameters)',
    connectDocs: `Establishes a WebSocket connection. Both arguments are optional.

Without arguments it connects to the URL of the client.

With \`channel\`, the name of a channel in the AsyncAPI document, it connects to the address of that channel. \`parameters\` is an object with the value of every parameter in the address, by parameter name: \`connect('rooms', { roomId: 'lobby' })\` connects to \`/rooms/lobby\` when the channel \`rooms\` is at \`/rooms/{roomId}\`.

After \`connect(channel)\`, the send methods of the client instance and the handler of each receive operation are limited to the endpoint of that channel: the operations of every channel with its address. \`connect()\` without arguments stays unscoped.

A client has one connection: close it before you connect to another channel.`,
    msgHandler: 'registerMessageHandler(handlerFunction)',
    errHandler: 'registerErrorHandler(handlerFunction)',
  },
};

/**
 * Renders a list of core WebSocket client methods for a given target language.
 * @param {Object} props - Component props 
 * @param {Language} props.language - Target language used to select method names.
 * @returns {JSX.Element} A Text component that contains a list of core client methods.
 * @throws {Error} When an unsupported language is provided.
 * 
 * @example
 * import { CoreMethods } from "@asyncapi/generator-components";
 * const language = "javascript";
 * 
 * function renderCoreMethods() {
 *   return (
 *     <CoreMethods language={language} />
 *   )
 * }
 * 
 * renderCoreMethods();
 */

export function CoreMethods({ language }) {
  const supportedLanguages = Object.keys(methodConfig);
  const config = methodConfig[language];
  
  if (!config) {
    throw unsupportedLanguage(language, supportedLanguages);
  }

  const { connect, connectDocs, msgHandler, errHandler } = config;

  return (
    <Text newLines={2}>
      {`## API

### \`${connect}\`
${connectDocs}

### \`${msgHandler}\`
Registers a callback for incoming messages.

### \`${errHandler}\`
Registers a callback for connection errors.

### \`close()\`
Closes the WebSocket connection.
`}
    </Text>
  );
}
