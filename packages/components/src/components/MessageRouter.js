import { Text } from '@asyncapi/generator-react-sdk';
import { getMessageDiscriminatorData, toJSStringLiteral } from '@asyncapi/generator-helpers';
import { invalidOperation, unsupportedLanguage } from '../utils/ErrorHandling';

/**
 * @typedef {'javascript'} Language
 * Supported programming languages for the module that routes received messages.
 */

/**
 * Writes a value of the AsyncAPI document as a JavaScript literal.
 *
 * @private
 * @param {*} value - The value: a text, a number or a boolean.
 * @returns {string} The literal. A text comes in single quotes.
 */
function toJSLiteral(value) {
  return typeof value === 'string' ? toJSStringLiteral(value) : JSON.stringify(value);
}

/**
 * Gives the discriminator of every message of an operation that has a payload: the property that tells the message apart and the value it has.
 *
 * @private
 * @param {Object} operation - The AsyncAPI receive operation.
 * @returns {Array<{ key: string, value: * }|null>} One entry for each message with a payload, `null` for a payload without a discriminator.
 */
function getPayloadDiscriminators(operation) {
  // Why: the entries follow the order in which `@asyncapi/keeper` compiles the schemas of an operation,
  // which is the messages that have a payload, so that the generated module can pair an entry with its compiled schema.
  return operation.messages().all()
    .filter((message) => message.hasPayload())
    .map((message) => getMessageDiscriminatorData(message, operation.id()));
}

/**
 * Per-language source of the module. Each entry gets the receive operations, with their discriminators, and returns the whole module.
 *
 * @type {Record<Language, function(Array<{ id: string, discriminators: Array<Object|null> }>): string>}
 */
const messageRouterConfig = {
  javascript: (operations) => {
    const entries = operations.map(({ id, discriminators }) => {
      const list = discriminators
        .map((discriminator) => discriminator ? `{ key: ${toJSStringLiteral(discriminator.key)}, value: ${toJSLiteral(discriminator.value)} }` : 'null')
        .join(', ');
      return `\n  { id: ${toJSStringLiteral(id)}, discriminators: [${list}] },`;
    }).join('');
    const receiveOperations = entries ? `[${entries}\n]` : '[]';

    return `const { validateMessage } = require('@asyncapi/keeper');

// The receive operations of the AsyncAPI document. Each has one entry in \`discriminators\` for every message of it that has a payload,
// in the order of the compiled schemas of the operation: the property that tells the message apart and the value it has there,
// or null for a payload without a discriminator.
const receiveOperations = ${receiveOperations};

/**
 * Reads a received text message as its JSON value, or as the text itself when it is not JSON.
 *
 * @param {*} data - The text of a text message. Anything else, such as the binary data of a binary message, is returned as it is.
 * @returns {*} The message to pass to routeMessage.
 */
function parseMessage(data) {
  if (typeof data !== 'string') {
    return data;
  }
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
}

/**
 * Tells whether a message is binary data, which has no properties to read and no schema to check it against.
 *
 * @param {*} message - The message.
 * @returns {boolean} true for a Buffer, an ArrayBuffer, a typed array or a Blob.
 */
function isBinary(message) {
  return ArrayBuffer.isView(message) || message instanceof ArrayBuffer || (typeof Blob !== 'undefined' && message instanceof Blob);
}

/**
 * Tells whether a message has the discriminator of one of the messages of an operation.
 *
 * @param {Object} operation - An entry of receiveOperations.
 * @param {*} message - The message.
 * @returns {boolean} true when a discriminator of the operation matches.
 */
function matchesByDiscriminator(operation, message) {
  if (message === null || typeof message !== 'object') {
    return false;
  }
  return operation.discriminators.some((discriminator) => discriminator && Object.hasOwn(message, discriminator.key) && message[discriminator.key] === discriminator.value);
}

/**
 * Tells whether the schema of one of the messages of an operation accepts a message.
 * A message with a discriminator is reached only through it, so its schema is not checked here:
 * a schema that requires nothing would accept the messages of every other operation.
 *
 * @param {Object} operation - An entry of receiveOperations.
 * @param {*} message - The message.
 * @param {Array<function>} [schemas] - The compiled schema validator functions of the operation.
 * @returns {boolean} true when a schema accepts the message. An operation whose messages have no payload has no schema, so it never matches here.
 */
function matchesBySchema(operation, message, schemas = []) {
  return schemas.some((schema, index) => !operation.discriminators[index] && validateMessage(schema, message).isValid);
}

/**
 * Gives the receive operations a message can belong to.
 *
 * @param {Array<string>} [operationIds] - The ids of those operations. Without them, all receive operations.
 * @returns {Array<Object>} The entries of receiveOperations that can match.
 */
function getCandidates(operationIds) {
  return operationIds ? receiveOperations.filter((operation) => operationIds.includes(operation.id)) : receiveOperations;
}

/**
 * Finds the operations whose discriminator or schema accepts a message.
 *
 * @param {*} message - The message.
 * @param {Object<string, Array<function>>} schemas - The compiled schema validator functions of the operations, by operation id.
 * @param {Array<Object>} candidates - The receive operations that can match.
 * @returns {Array<Object>} The operations that match.
 */
function matchByContent(message, schemas, candidates) {
  let matched = candidates.filter((operation) => matchesByDiscriminator(operation, message));
  if (matched.length === 0) {
    matched = candidates.filter((operation) => matchesBySchema(operation, message, schemas[operation.id]));
  }
  return matched;
}

/**
 * Turns the matched operations into the result of the router.
 *
 * @param {Array<Object>} matched - The operations that match.
 * @returns {{ operationId: (string|undefined), matches: Array<string> }} The id of the operation, or undefined when no operation or more than one matches,
 * and the ids of all operations that match.
 */
function toRouteResult(matched) {
  const matches = matched.map((operation) => operation.id);
  return { operationId: matches.length === 1 ? matches[0] : undefined, matches };
}

/**
 * Finds the receive operation that a received message belongs to. A message doesn't say which operation it is for, so the router looks at its content:
 *
 * 1. An operation whose payload has a discriminator gets the message that has the value of the discriminator.
 * 2. When no discriminator matches, the operations whose schema accepts the message are looked up.
 * 3. When no schema accepts the message either, the operations whose messages have no payload are looked up.
 *    They have no schema to check the message against, so they get only what no other operation takes.
 *
 * The message is routed only when exactly one operation is found. Binary data is never routed.
 *
 * @param {*} message - The received message, as parseMessage returns it.
 * @param {Object<string, Array<function>>} [schemas] - The compiled schema validator functions of the operations, by operation id.
 * @param {Array<string>} [operationIds] - The ids of the receive operations the message can belong to. Without them, all receive operations.
 * @returns {{ operationId: (string|undefined), matches: Array<string> }} The id of the operation, or undefined when no operation or more than one matches,
 * and the ids of all operations that match.
 */
function routeMessage(message, schemas = {}, operationIds) {
  const candidates = getCandidates(operationIds);
  let matched = [];
  if (!isBinary(message)) {
    matched = matchByContent(message, schemas, candidates);
    if (matched.length === 0) {
      matched = candidates.filter((operation) => operation.discriminators.length === 0);
    }
  }
  return toRouteResult(matched);
}

/**
 * Reads a received message and finds the operation it belongs to.
 * A text message is read as its JSON value first. When no discriminator and no schema accepts that value, the text itself is tried,
 * so a string payload sent as plain text, such as 123, still matches its operation.
 * An operation whose messages have no payload is looked up only after that, so it does not take a string that a schema accepts.
 *
 * @param {*} data - The received message. A text frame is a string. Binary data is never routed.
 * @param {Object<string, Array<function>>} [schemas] - The compiled schema validator functions of the operations, by operation id.
 * @param {Array<string>} [operationIds] - The ids of the receive operations the message can belong to. Without them, all receive operations.
 * @returns {{ operationId: (string|undefined), matches: Array<string>, message: * }} The routing result, and the value that was matched:
 * the JSON value of a text message, the text itself when that is what a schema accepts, or the binary data.
 */
function routeReceivedMessage(data, schemas = {}, operationIds) {
  const message = parseMessage(data);
  if (typeof data !== 'string' || isBinary(message)) {
    return { ...routeMessage(message, schemas, operationIds), message };
  }
  const candidates = getCandidates(operationIds);
  let matched = matchByContent(message, schemas, candidates);
  let routedMessage = message;
  // JSON.parse turns the text 123 into a number, true into a boolean and null into null.
  // A string schema then rejects that value, so the original text is tried before an operation without a payload can take it.
  if (matched.length === 0 && message !== data) {
    const rawMatched = matchByContent(data, schemas, candidates);
    if (rawMatched.length > 0) {
      matched = rawMatched;
      routedMessage = data;
    }
  }
  if (matched.length === 0) {
    matched = candidates.filter((operation) => operation.discriminators.length === 0);
  }
  return { ...toRouteResult(matched), message: routedMessage };
}

module.exports = { parseMessage, routeMessage, routeReceivedMessage };`;
  }
};

/**
 * Renders a module that finds the receive operation a received message belongs to, so that only the handler of that operation is called.
 * The module exports `parseMessage(data)`, which reads a text message as its JSON value, `routeMessage(message, schemas, operationIds)`,
 * which finds the receive operation of a parsed message, and `routeReceivedMessage(data, schemas, operationIds)`, which reads a received message and routes it.
 * `routeMessage` routes by the discriminator of the payload (`discriminator: <property>` on the payload and a `const` on that property).
 * When no discriminator matches, it routes by schema with `@asyncapi/keeper`, and only when the schema of exactly one operation accepts the message.
 * An operation whose messages have no payload gets a message only when no schema accepts it.
 * `routeReceivedMessage` tries the JSON value first. When no discriminator and no schema accepts that value, it tries the original text,
 * so a string payload sent as plain text still matches. It returns `{ operationId, matches, message }`: `message` is the value that was matched.
 * `operationId` is `undefined` when no operation or more than one matches. A client and a server render the same module.
 *
 * @param {Object} props - Component props.
 * @param {Language} props.language - The target programming language.
 * @param {Array<Object>} [props.receiveOperations=[]] - Array of receive operations from AsyncAPI document. Without any, the module routes no message.
 * @returns {JSX.Element} A Text component that contains the whole module.
 * @throws {Error} When the specified language is not supported.
 * @throws {Error} When operation is invalid or missing.
 *
 * @example
 * import { File } from "@asyncapi/generator-react-sdk";
 * import { MessageRouter } from "@asyncapi/generator-components";
 *
 * // A template file that generates messageRouter.js.
 * export default function ({ asyncapi }) {
 *   return (
 *     <File name="messageRouter.js">
 *       <MessageRouter
 *         language="javascript"
 *         receiveOperations={asyncapi.operations().filterByReceive()}
 *       />
 *     </File>
 *   );
 * }
 */
export function MessageRouter({ language, receiveOperations = [] }) {
  const supportedLanguages = Object.keys(messageRouterConfig);

  if (!supportedLanguages.includes(language)) {
    throw unsupportedLanguage(language, supportedLanguages);
  }

  // A null list is treated as an empty one, as SendOperationsModule does.
  const operations = (receiveOperations || []).map((operation) => {
    if (!operation || typeof operation.id !== 'function' || !operation.id()) {
      throw invalidOperation();
    }
    return { id: operation.id(), discriminators: getPayloadDiscriminators(operation) };
  });

  return (
    <Text>
      {messageRouterConfig[language](operations)}
    </Text>
  );
}
