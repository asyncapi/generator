import { Text } from '@asyncapi/generator-react-sdk';
import { toCamelCase, toJSStringLiteral, toSnakeCase, upperFirst } from '@asyncapi/generator-helpers';
import { unsupportedLanguage } from '../../utils/ErrorHandling';

/**
 * @typedef {'python' | 'javascript' | 'dart'} Language
 * Supported programming languages for the example handlers block.
 */

const JS_MESSAGE_HANDLER = `function myMessageHandler(message) {
  console.log('====================');
  console.log('Just proving I got the message in myMessageHandler:', message);
  console.log('====================');
}`;

const JS_ERROR_HANDLER = `function myErrorHandler(error) {
  console.error('Errors from WebSocket:', error.message);
}`;

const DART_HANDLERS = `void myMessageHandler(String message) {
  print('====================');
  print('Just proving I got the message in myMessageHandler: $message');
  print('====================');
}

void myErrorHandler(Object error) {
  print('Errors from WebSocket: $error');
}`;

const PYTHON_ERROR_HANDLER = `def custom_error_handler(error):
    print(f"WebSocket error: {error}")`;

function buildJavaScriptHandlers(receiveOps) {
  const ops = Array.isArray(receiveOps) ? receiveOps : [];
  // Without receive operations the client has no handler of an operation to register, so the example gets the handler of every message.
  if (ops.length === 0) {
    return `${JS_MESSAGE_HANDLER}\n\n${JS_ERROR_HANDLER}`;
  }
  const handlerDefs = ops
    .map((op) => {
      const id = op.id();
      return `function handle${upperFirst(toCamelCase(id))}(message) {
  console.log(${toJSStringLiteral(`[${id}] Received message:`)}, message);
}`;
    })
    .join('\n\n');

  return `${handlerDefs}\n\n${JS_ERROR_HANDLER}`;
}

function buildPythonHandlers(receiveOps) {
  const ops = Array.isArray(receiveOps) ? receiveOps : [];
  const handlerDefs = ops
    .map((op) => {
      const id = op.id();
      const snake = toSnakeCase(id);
      return `def handle_${snake}(message):
    print(f"[${id}] Received message: {message}")`;
    })
    .join('\n\n');

  return handlerDefs.length > 0
    ? `${handlerDefs}\n\n${PYTHON_ERROR_HANDLER}`
    : PYTHON_ERROR_HANDLER;
}

/**
 * Per-language renderer for the message/error handler definitions block in
 * the runnable example script. Dart emits a fixed pair of
 * `myMessageHandler` / `myErrorHandler` functions; JavaScript emits the same pair
 * without receive operations, and with them one `handle<OperationId>` per receive
 * operation plus `myErrorHandler`; Python emits one `handle_<snake_id>` per
 * receive operation plus a `custom_error_handler`.
 *
 * @type {Record<Language, Function>}
 */
const handlersConfig = {
  javascript: ({ receiveOps }) => buildJavaScriptHandlers(receiveOps),
  dart: () => DART_HANDLERS,
  python: ({ receiveOps }) => buildPythonHandlers(receiveOps),
};

/**
 * Renders the message/error handler definitions block for the runnable
 * example script. Dart renders a static pair of placeholder handlers.
 * Python and JavaScript render one handler per receive operation plus an
 * error handler; without receive operations JavaScript renders the static pair.
 *
 * @param {Object} props - Component props.
 * @param {Language} props.language - Target programming language.
 * @param {Array<object>} [props.receiveOps] - Python and JavaScript: the AsyncAPI receive operations to generate handler definitions for. Defaults to an empty array. Ignored for Dart.
 * @returns {JSX.Element} A `Text` component containing the handler definitions.
 * @throws When the specified language is not supported.
 *
 * @example
 * import { Handlers } from "@asyncapi/generator-components";
 *
 * function renderHandlers() {
 *   return (
 *     <Handlers language="dart" />
 *   );
 * }
 *
 * renderHandlers();
 */
export function Handlers({ language, receiveOps = [] }) {
  const supportedLanguages = Object.keys(handlersConfig);
  const buildSource = handlersConfig[language];

  if (!buildSource) {
    throw unsupportedLanguage(language, supportedLanguages);
  }

  const source = buildSource({ receiveOps });

  return (
    <Text newLines={2}>
      {source}
    </Text>
  );
}
