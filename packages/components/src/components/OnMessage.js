import { Text } from '@asyncapi/generator-react-sdk';
import { unsupportedLanguage } from '../utils/ErrorHandling';

/**
 * @typedef {'python' | 'javascript' | 'dart'} Language
 * Supported programming languages for WebSocket onMessage handler generation.
 */

/**
 * Mapping of supported programming languages to their WebSocket onMessage event handler implementations.
 * 
 * @type {Object.<Language, Function>}
 */
const websocketOnMessageMethod = {
  javascript: () => {
    return {
      onMessageMethod: `// On receiving a message
    this.websocket.onmessage = (event) => {
      // Read for each message: a later connect() can reuse this connection for another endpoint
      const receiveOperationIds = this._endpoint ? this._endpoint.receiveOperationIds : undefined;
      if (this.messageHandlers.length > 0) {
        // Call custom message handlers
        this.messageHandlers.forEach(handler => {
          if (typeof handler === 'function') {
            this.handleMessage(event.data, handler);
          }
        });
      } else {
        // Default message logging
        console.log('Message received:', event.data);
      }
      // The handler of a receive operation gets only the messages of its operation
      if (this.receiveOperationHandlers?.size > 0) {
        this.compileOperationSchemas()
          .then(() => {
            const { operationId, matches } = routeMessage(parseMessage(event.data), this.compiledSchemas, receiveOperationIds);
            if (operationId === undefined) {
              const reason = matches.length > 1 ? \`more than one operation (\${matches.join(', ')})\` : 'no operation';
              console.log(\`Message matches \${reason}, so no operation handler was called.\`);
              return;
            }
            const handler = this.receiveOperationHandlers.get(operationId);
            if (handler) {
              this.handleMessage(event.data, handler);
            }
          })
          .catch((error) => console.error('Error in the handler of a receive operation:', error));
      }
    };`
    };
  },
  python: () => {
    return {
      onMessageMethod: `def on_message(self, ws, message):
  # Parse message for routing
  try:
      parsed_message = json.loads(message)
  except:
      parsed_message = message

  handled = False

  # Check each operation's discriminator
  for discriminator in self.receive_operation_discriminators:
    key = discriminator.get("key")
    value = discriminator.get("value")
    operation_id = discriminator.get("operation_id")

    # Check if message matches this discriminator
    if key and isinstance(parsed_message, dict) and parsed_message.get(key) == value:
      handler = self.receive_operation_handlers.get(operation_id)
      if handler:
        try:
          handler(message)
          handled = True
        except Exception as error:
          print(f"Error in {operation_id} handler: {error}")

  # Fallback to generic handlers if not handled
  if not handled:
      self.handle_message(message)`
    };
  },
  dart: () => {
    return {
      onMessageMethod: `(message) {
        if (_messageHandlers.isNotEmpty) {
          for (var handler in _messageHandlers) {
            _handleMessage(message, handler);
          }
        } else {
          print('Message received: $message');
        }
      },`
    };
  }
};

/**
 * Renders a WebSocket onMessage event handler for the specified programming language.
 *
 * The JavaScript handler passes every message to the handlers of `registerMessageHandler`. When the client has handlers
 * of receive operations in its `receiveOperationHandlers` map, by operation id, it also passes a message to the handler of the operation
 * the message belongs to, and only to that one. For that it calls `parseMessage` and `routeMessage` of the module that `MessageRouter` renders,
 * which the client file has to require, and `compileOperationSchemas()` and `compiledSchemas` of the client.
 * A message that matches no operation, or more than one, is logged and reaches no operation handler.
 * When the client has an `_endpoint` at the time a message arrives, only the operations in its `receiveOperationIds` can match.
 * 
 * @param {Object} props - Component props.
 * @param {Language} props.language - The programming language for which to generate onMessage handler code.
 * @returns {JSX.Element} A Text component containing the onMessage handler code for the specified language.
 * @throws {Error} When the specified language is not supported.
 * @example
 * import { OnMessage } from "@asyncapi/generator-components";
 * const language = "javascript";
 * 
 * function renderOnMessage() {
 *   return (
 *     <OnMessage language={language} />
 *   )
 * }
 * 
 * renderOnMessage();
 */
export function OnMessage({ language }) {
  const supportedLanguages = Object.keys(websocketOnMessageMethod);
  const generateOnMessageCode = websocketOnMessageMethod[language];
  
  if (!generateOnMessageCode) {
    throw unsupportedLanguage(language, supportedLanguages);
  }
  
  const messageResult = generateOnMessageCode();
  const { onMessageMethod } = messageResult;

  return (
    <Text>
      {onMessageMethod}
    </Text>
  );
}