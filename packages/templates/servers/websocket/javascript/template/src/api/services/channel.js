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
 * @throws {Error} If the document has no servers or `params.server` names none of them.
 */
export default function ({ asyncapi, params }) {
  const channels = getServerChannels(getServer(asyncapi.servers(), params.server));

  return channels.map((channel) => {
    const operations = channel.operations();

    return (
      <File name={`${getChannelFileName(channel)}.js`}>
        <Text>{'const service = module.exports = {};'}</Text>
        <ConnectHandlers operations={operations.filterBySend()} />
        <MessageHandlers operations={operations.filterByReceive()} />
      </File>
    );
  });
}
