import { File, Text } from '@asyncapi/generator-react-sdk';
import { getChannelFileName, getServer, getServerChannels } from '@asyncapi/generator-helpers';
import { ConnectHandlers } from '../../../../components/ConnectHandlers';
import { MessageHandlers } from '../../../../components/MessageHandlers';

/**
 * Generates one service file per channel of the selected server, with the handlers of all the channel's operations.
 *
 * @param {object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @param {object} context.params - Template parameters; `server` names the server whose channels get a service file.
 * @returns {JSX.Element[]} One `File` component for each channel that has a route in `src/api/routes.js`.
 * @throws {Error} If the document has no servers, `params.server` names none of them, or two channels get the same file name.
 */
export default function ({ asyncapi, params }) {
  const channels = getServerChannels(getServer(asyncapi.servers(), params.server));

  // The file name is the channel id in kebab-case, so `chat_room` and `chatRoom` both give `chat-room.js`.
  // The second file would replace the first, and the handlers of the first channel would be missing.
  const channelIdByFileName = new Map();
  for (const channel of channels) {
    const fileName = getChannelFileName(channel);
    if (channelIdByFileName.has(fileName)) {
      throw new Error(`The channels "${channelIdByFileName.get(fileName)}" and "${channel.id()}" both get the service file "${fileName}.js". Rename one of the channels.`);
    }
    channelIdByFileName.set(fileName, channel.id());
  }

  return channels.map((channel) => {
    const operations = channel.operations();
    const sendOperations = operations.filterBySend();
    const receiveOperations = operations.filterByReceive();

    return (
      <File name={`${getChannelFileName(channel)}.js`}>
        {/* The handlers of received messages log with util. */}
        {receiveOperations.length > 0 && <Text>{'const util = require(\'util\');'}</Text>}
        {sendOperations.length > 0 && (
          <Text>
            {`const { compileOperationSchemas } = require('../../lib/schemas');
const sendOperations = require('../../lib/sendOperations');
`}
          </Text>
        )}
        <Text>{'const service = module.exports = {};'}</Text>
        <ConnectHandlers operations={sendOperations} />
        <MessageHandlers operations={receiveOperations} />
      </File>
    );
  });
}
