import { File } from '@asyncapi/generator-react-sdk';
import { getServer, getServerChannels } from '@asyncapi/generator-helpers';
import { MessageRouter } from '@asyncapi/generator-components';

/**
 * Generates src/lib/messageRouter.js, the module that finds the receive operation a received message belongs to.
 * src/api/routes.js calls it for each message, so that only the handler of that operation runs.
 *
 * @param {object} args Template arguments.
 * @param {object} args.asyncapi Parsed AsyncAPI document.
 * @param {object} args.params Template parameters; `server` names the server whose channels give the receive operations.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated message router file component.
 * @throws {Error} If the document has no servers or `params.server` names none of them.
 */
export default function ({ asyncapi, params }) {
  const channels = getServerChannels(getServer(asyncapi.servers(), params.server));
  const receiveOperations = channels.flatMap((channel) => channel.operations().filterByReceive());

  return (
    <File name="messageRouter.js">
      <MessageRouter language="javascript" receiveOperations={receiveOperations} />
    </File>
  );
}
