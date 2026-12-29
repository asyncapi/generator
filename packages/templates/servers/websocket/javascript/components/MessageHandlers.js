import { Text } from '@asyncapi/generator-react-sdk';
import { escapeCommentEnd, getJSDocParam, getJSDocType, getOperationMessages, toJSStringLiteral, toSingleLine } from '@asyncapi/generator-helpers';

/**
 * Builds the JSDoc `@param` lines for the properties of a message's payload schema.
 * The route passes the payload itself as `options.message`, so its properties are documented right under it.
 *
 * @param {object} schema - The AsyncAPI schema object, or `undefined` when the message has none.
 * @returns {string[]} One JSDoc line per property.
 */
function getPayloadJSDocParams(schema) {
  if (!schema) {
    return [];
  }
  // Why: the Parser returns `undefined`, not an empty map, for a schema without `properties`.
  const properties = schema.properties() || {};
  return Object.entries(properties).map(([fieldName, field]) => getJSDocParam(field, fieldName, 'options.message'));
}

/**
 * Builds the JSDoc lines that document every message of a receive operation:
 * the payload type of the message, then its payload properties.
 * A WebSocket message carries only a payload, so the headers of the AsyncAPI message are not documented.
 *
 * @param {object} operation - The AsyncAPI receive operation.
 * @returns {string[]} The JSDoc lines. Empty when the operation has no message.
 */
function getMessageJSDocParams(operation) {
  const messages = getOperationMessages(operation) || [];
  return messages.flatMap((message) => {
    // Why: the Parser returns `undefined` for a message without a `payload` (AsyncAPI 3 Message Object, `payload` is optional).
    const payload = message.payload();
    return [
      // A message without a payload, or a payload schema without a type, accepts any value, which JSDoc writes as `*`.
      ` * @param {${getJSDocType(payload)}} options.message The payload of the received message: the JSON value of a text message, the text itself when it is not JSON or when a string schema accepts that text, or a Buffer for binary data.`,
      ...getPayloadJSDocParams(payload)
    ];
  });
}

/**
 * Renders one message handler for every receive operation of a channel.
 * The generated server calls a handler only for the messages of its operation: `src/api/routes.js` finds the operation a message belongs to.
 * Each handler is named by the operation's `id()`, the name `src/api/routes.js` calls it by.
 * A handler logs the message it gets and sends nothing: what a server answers to a message is business logic, which the user adds.
 * The log needs `util`, which the service file requires.
 *
 * @param {object} props - Component props.
 * @param {object[]} props.operations - The receive operations of the channel, in document order.
 * @returns {JSX.Element[]} One `Text` component per operation.
 */
export function MessageHandlers({ operations }) {
  return operations.map((operation) => {
    const messageDocs = getMessageJSDocParams(operation).map((line) => `\n${line}`).join('');

    return (
      <Text>
        {`
/**
 * ${escapeCommentEnd(toSingleLine(operation.summary() || operation.description() || '').trim())}
 * @param {object} ws WebSocket connection.
 * @param {object} options
 * @param {string} options.path The path in which the message was received.
 * @param {object} options.query The query parameters used when connecting to the server.
 * @param {object} options.params The values of the parameters in the path of the channel, by name.${messageDocs}
 */
service.${operation.id()} = async (ws, { message, path, query, params }) => {
  // Implement here your business logic that reacts on messages sent from a client.
  console.log(util.styleText('yellow', path), ${toJSStringLiteral(`${operation.id()} received:`)}, util.inspect(message, { depth: null, colors: true }));
};`}
      </Text>
    );
  });
}
