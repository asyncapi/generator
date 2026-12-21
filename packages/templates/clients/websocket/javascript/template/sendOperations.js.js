import { File } from '@asyncapi/generator-react-sdk';
import { SendOperationFunctions } from '@asyncapi/generator-components';

/**
 * Generates sendOperations.js, the module with one function for every send operation that validates a message and sends it.
 * It is generated next to the client file: the static send methods of the client call its functions.
 *
 * @param {object} args Template arguments.
 * @param {object} args.asyncapi Parsed AsyncAPI document whose send operations get a function.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated send operations file component.
 */
export default function ({ asyncapi }) {
  return (
    <File name="sendOperations.js">
      <SendOperationFunctions
        language="javascript"
        sendOperations={asyncapi.operations().filterBySend()}
      />
    </File>
  );
}
