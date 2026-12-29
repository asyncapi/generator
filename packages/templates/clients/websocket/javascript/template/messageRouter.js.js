import { File } from '@asyncapi/generator-react-sdk';
import { MessageRouter } from '@asyncapi/generator-components';

/**
 * Generates messageRouter.js, the module that finds the receive operation a received message belongs to.
 * It is generated next to the client file: the client passes a message only to the handler registered for the operation of the message.
 *
 * @param {object} args Template arguments.
 * @param {object} args.asyncapi Parsed AsyncAPI document whose receive operations the module routes to.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated message router file component.
 */
export default function ({ asyncapi }) {
  return (
    <File name="messageRouter.js">
      <MessageRouter
        language="javascript"
        receiveOperations={asyncapi.operations().filterByReceive()}
      />
    </File>
  );
}
