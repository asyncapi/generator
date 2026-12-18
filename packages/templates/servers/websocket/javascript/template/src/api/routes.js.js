import { File, Text } from '@asyncapi/generator-react-sdk';
import { getChannelFileName, getServer, getServerChannels, getServerPathname } from '@asyncapi/generator-helpers';
import { ServiceRequires } from '../../../components/ServiceRequires';
import { Route } from '../../../components/Route';

/**
 * Generates `src/api/routes.js`, which exports a `Map` of route path to connection handler, one entry per channel of the selected server.
 *
 * @param {object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @param {object} context.params - Template parameters; `server` names the server whose channels get a route and whose pathname, with its server variables resolved, every route path starts with.
 * @returns {JSX.Element} A `File` component containing the generated routes.
 * @throws {Error} If the document has no servers or `params.server` names none of them.
 */
export default function ({ asyncapi, params }) {
  const server = getServer(asyncapi.servers(), params.server);
  const pathname = getServerPathname(server);
  const channels = getServerChannels(server);

  const routes = channels.map((channel) => {
    const operations = channel.operations();

    return (
      <Route
        pathname={pathname}
        address={channel.address()}
        fileName={getChannelFileName(channel)}
        sendOperations={operations.filterBySend()}
        receiveOperations={operations.filterByReceive()}
      />
    );
  });

  return (
    <File name="routes.js">
      <Text>{'const util = require(\'util\');'}</Text>
      <ServiceRequires channels={channels} />
      <Text newLines={2}>
        {`
// A text message goes to the handlers as its JSON value, or as the text itself when it is not JSON.
const parseText = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const routes = new Map();`}
      </Text>
      {routes}
      <Text>{'module.exports = routes;'}</Text>
    </File>
  );
}
