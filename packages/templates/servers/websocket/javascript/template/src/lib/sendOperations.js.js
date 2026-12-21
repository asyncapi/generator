import { File } from '@asyncapi/generator-react-sdk';
import { getServer, getServerChannels } from '@asyncapi/generator-helpers';
import { SendOperationFunctions } from '@asyncapi/generator-components';

/**
 * Generates src/lib/sendOperations.js, the module with one function for every send operation that validates a message and sends it.
 * The handlers in src/api/services call its functions to send a message to a client.
 *
 * @param {object} args Template arguments.
 * @param {object} args.asyncapi Parsed AsyncAPI document.
 * @param {object} args.params Template parameters; `server` names the server whose channels give the send operations.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated send operations file component.
 * @throws {Error} If the document has no servers or `params.server` names none of them.
 */
export default function ({ asyncapi, params }) {
  const channels = getServerChannels(getServer(asyncapi.servers(), params.server));
  const sendOperations = channels.flatMap((channel) => channel.operations().filterBySend());

  return (
    <File name="sendOperations.js">
      <SendOperationFunctions language="javascript" sendOperations={sendOperations} />
    </File>
  );
}
