import { Text } from '@asyncapi/generator-react-sdk';
import { escapeCommentEnd, toCamelCase, toJSStringLiteral, toSingleLine, upperFirst } from '@asyncapi/generator-helpers';

/**
 * Renders one method for every receive operation that registers the handler of the operation.
 * The `onmessage` listener of the client passes a message only to the handler of the operation the message belongs to.
 * The method is named `register<OperationId>Handler`, with the operation id in camel case: `reset-funds` gives `registerResetFundsHandler`.
 *
 * @param {object} props - Component props.
 * @param {object[]} [props.receiveOperations] - The receive operations of the AsyncAPI document.
 * @returns {JSX.Element[]|null} One `Text` component per operation, or `null` without receive operations.
 */
export function RegisterReceiveOperations({ receiveOperations }) {
  if (!receiveOperations || receiveOperations.length === 0) {
    return null;
  }

  return receiveOperations.map((operation) => {
    const operationId = operation.id();
    const methodName = `register${upperFirst(toCamelCase(operationId))}Handler`;
    // The id goes into a block comment on one line, and can't end the comment.
    const name = escapeCommentEnd(toSingleLine(operationId));

    return (
      <Text indent={2} newLines={2}>
        {`/**
 * Registers the handler of the ${name} operation. It replaces the handler that was registered for the operation before.
 * The handler gets only the messages of this operation. A message belongs to the operation when it has the discriminator
 * of the operation's payload, or, without a discriminator, when the schema of this operation is the only one that accepts it.
 * An operation whose messages have no payload gets a message only when no schema accepts it.
 * A message that matches no operation, or more than one, reaches no operation handler.
 * The handlers of registerMessageHandler() get every message, also the ones this handler gets.
 *
 * @param {Function} handler - Callback that gets the message as it was received.
 */
${methodName}(handler) {
  if (typeof handler === 'function') {
    this.receiveOperationHandlers.set(${toJSStringLiteral(operationId)}, handler);
  } else {
    console.warn('Operation handler must be a function');
  }
}`}
      </Text>
    );
  });
}
