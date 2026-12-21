import { Text } from '@asyncapi/generator-react-sdk';
import { escapeCommentEnd, toJSPropertyAccess, toJSStringLiteral, toSingleLine } from '@asyncapi/generator-helpers';
import { invalidOperation, unsupportedLanguage } from '../utils/ErrorHandling';

/**
 * @typedef {'javascript'} Language
 * Supported programming languages for the module with the send functions.
 */

/**
 * Per-language source of the module. Each entry gets the ids of the send operations and returns the whole module.
 *
 * @type {Record<Language, function(string[]): string>}
 */
const sendOperationFunctionsConfig = {
  javascript: (operationIds) => {
    const functions = operationIds.map((operationId) => {
      // The id goes into a block comment on one line, and can't end the comment.
      const name = escapeCommentEnd(toSingleLine(operationId));
      return `
/**
 * Sends a ${name} message over a WebSocket connection, after the message is validated against the schemas of the operation.
 *
 * @param {Object} message - The message payload to send. Should match the schema defined in the AsyncAPI document.
 * @param {WebSocket} socket - The WebSocket connection to use.
 * @param {Array<function>} [schemas] - Array of compiled schema validator functions for this operation. Without them the message is sent unchecked.
 * @returns {Object} { isValid: true } once the message has been sent.
 * @throws {TypeError} If message cannot be stringified to JSON
 * @throws {Error} If WebSocket connection is not in OPEN state
 * @throws {Error} If message validation fails against all schemas
 */
sendOperations${toJSPropertyAccess(operationId)} = (message, socket, schemas) => validateAndSend(${toJSStringLiteral(operationId)}, message, socket, schemas);
`;
    }).join('');

    return `const { validateMessage } = require('@asyncapi/keeper');

/**
 * Validates a message against the compiled schemas of an operation and sends it over a WebSocket connection.
 * The message is sent when one of the schemas accepts it, or when there are no schemas to check it against.
 *
 * @param {string} operationId - The id of the operation, for the error message.
 * @param {Object} message - The message payload to send.
 * @param {WebSocket} socket - The WebSocket connection to use.
 * @param {Array<function>} [schemas] - Array of compiled schema validator functions for the operation.
 * @returns {Object} { isValid: true } once the message has been sent.
 * @throws {Error} If message validation fails against all schemas
 */
function validateAndSend(operationId, message, socket, schemas) {
  if (!schemas || schemas.length === 0) {
    socket.send(JSON.stringify(message));
    return { isValid: true };
  }
  const allValidationErrors = [];
  for (const compiledSchema of schemas) {
    const validationResult = validateMessage(compiledSchema, message);
    if (validationResult.isValid) {
      socket.send(JSON.stringify(message));
      return { isValid: true };
    }
    if (validationResult.validationErrors) {
      allValidationErrors.push(...validationResult.validationErrors);
    }
  }
  // No schema matched: surface the failure instead of silently dropping the message.
  throw new Error(\`Message validation failed for \${operationId}: \` + JSON.stringify(allValidationErrors));
}

// One function for every send operation, by operation id. Each function takes (message, socket, schemas).
const sendOperations = {};
${functions}
module.exports = sendOperations;`;
  }
};

/**
 * Renders a module with one plain function for every send operation. Each function takes `(message, socket, schemas)`:
 * it validates the message against the compiled schemas of the operation with `@asyncapi/keeper` and sends it over the given WebSocket connection.
 * The module exports the functions in one object, by operation id. A client and a server render the same module:
 * the static send methods that `SendOperations` renders for a JavaScript client call these functions.
 *
 * @param {Object} props - Component props.
 * @param {Language} props.language - The target programming language.
 * @param {Array<Object>} [props.sendOperations=[]] - Array of send operations from AsyncAPI document. Without any, the module exports an empty object.
 * @returns {JSX.Element} A Text component that contains the whole module.
 * @throws {Error} When the specified language is not supported.
 * @throws {Error} When operation is invalid or missing.
 *
 * @example
 * import { File } from "@asyncapi/generator-react-sdk";
 * import { SendOperationFunctions } from "@asyncapi/generator-components";
 *
 * // A template file that generates sendOperations.js.
 * export default function ({ asyncapi }) {
 *   return (
 *     <File name="sendOperations.js">
 *       <SendOperationFunctions
 *         language="javascript"
 *         sendOperations={asyncapi.operations().filterBySend()}
 *       />
 *     </File>
 *   );
 * }
 */
export function SendOperationFunctions({ language, sendOperations = [] }) {
  const supportedLanguages = Object.keys(sendOperationFunctionsConfig);

  if (!supportedLanguages.includes(language)) {
    throw unsupportedLanguage(language, supportedLanguages);
  }

  // A null list is treated as an empty one, as SendOperations does.
  const operationIds = (sendOperations || []).map((operation) => {
    if (!operation || typeof operation.id !== 'function' || !operation.id()) {
      throw invalidOperation();
    }
    return operation.id();
  });

  return (
    <Text>
      {sendOperationFunctionsConfig[language](operationIds)}
    </Text>
  );
}
