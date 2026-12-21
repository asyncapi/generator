import { Text } from '@asyncapi/generator-react-sdk';
import { escapeCommentEnd, getMessageExamplePayloads, getOperationMessages, toJSPropertyAccess, toSingleLine } from '@asyncapi/generator-helpers';

/**
 * Picks the message that a connect handler sends: the first example payload among the messages of the operation.
 *
 * @param {object} operation - The AsyncAPI send operation.
 * @returns {*} The payload, or `undefined` when no message of the operation has an example with a payload.
 */
function getExamplePayload(operation) {
  // Why: the Parser returns `undefined`, not an empty list, for an operation without messages.
  const messages = getOperationMessages(operation) || [];
  return messages.flatMap((message) => getMessageExamplePayloads(message))[0];
}

/**
 * Renders the body of a connect handler. With an example payload in the AsyncAPI document, the handler sends it
 * with the function of the operation in `src/lib/sendOperations.js`, which validates it against the schemas of the operation.
 * Without one, any made-up message would fail that validation, so the handler sends nothing and shows the call in a comment.
 *
 * @param {object} operation - The AsyncAPI send operation.
 * @returns {string} The lines of the body.
 */
function getHandlerBody(operation) {
  const property = toJSPropertyAccess(operation.id());
  const payload = getExamplePayload(operation);
  if (payload === undefined) {
    return `  // Implement here your business logic that sends messages to a client after it connects.
  // The AsyncAPI document has no example of a message for this operation, so nothing is sent yet. Send a message like this:
  // const schemas = await compileOperationSchemas();
  // sendOperations${property}(message, ws, schemas${property});`;
  }
  return `  const schemas = await compileOperationSchemas();
  // An example message from the AsyncAPI document. Implement here your business logic that sends messages to a client after it connects.
  const message = ${JSON.stringify(payload)};
  // The message is sent only when a schema of the operation accepts it. A message that none accepts throws an error.
  sendOperations${property}(message, ws, schemas${property});`;
}

/**
 * Renders one connect handler for every send operation of a channel.
 * The generated server calls these handlers when a client connects to the channel.
 * Each handler is named by the operation's `id()`, the name `src/api/routes.js` calls it by.
 *
 * @param {object} props - Component props.
 * @param {object[]} props.operations - The send operations of the channel, in document order.
 * @returns {JSX.Element[]} One `Text` component per operation.
 */
export function ConnectHandlers({ operations }) {
  return operations.map((operation) => {
    return (
      <Text>
        {`
/**
 * ${escapeCommentEnd(toSingleLine(operation.summary() || operation.description() || '').trim())}
 * @param {object} ws WebSocket connection.
 */
service${toJSPropertyAccess(operation.id())} = async (ws) => {
${getHandlerBody(operation)}
};`}
      </Text>
    );
  });
}
