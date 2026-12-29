import { File, Text } from '@asyncapi/generator-react-sdk';
import { getChannelFileName, getServer, getServerEndpoints, getServerPathname } from '@asyncapi/generator-helpers';
import { ServiceRequires } from '../../../components/ServiceRequires';
import { Route } from '../../../components/Route';

/**
 * Generates `src/api/routes.js`, which exports a `Map` of route path to connection handler, one entry per endpoint of the selected server.
 * Channels that have the same address share one endpoint.
 * A route passes each received message to the handler of the one operation it belongs to, which `routeReceivedMessage` of `src/lib/messageRouter.js` finds.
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
  const endpoints = getServerEndpoints(server);
  const channels = endpoints.flatMap((endpoint) => endpoint.channels);
  // A server that only sends has no message to route.
  const receivesMessages = endpoints.some((endpoint) => endpoint.receiveOperations.length > 0);

  const routes = endpoints.map((endpoint) => (
    <Route
      pathname={pathname}
      address={endpoint.address}
      fileNames={endpoint.channels.map((channel) => getChannelFileName(channel))}
      sendOperations={endpoint.sendOperations}
      receiveOperations={endpoint.receiveOperations}
    />
  ));

  return (
    <File name="routes.js">
      <Text>{'const util = require(\'util\');'}</Text>
      {receivesMessages && (
        <Text>
          {`const { compileOperationSchemas } = require('../lib/schemas');
const { routeReceivedMessage } = require('../lib/messageRouter');`}
        </Text>
      )}
      <ServiceRequires channels={channels} />
      {receivesMessages && (
        <Text>
          {`
/**
 * Passes a received message to the handler of the one operation it belongs to. The handler logs the message.
 * A message that matches no operation of the channel, or more than one, reaches no handler: the client gets an error message instead.
 *
 * @param {object} ws WebSocket connection.
 * @param {object} service The service of the channel, which has the handler of each operation by operation id.
 * @param {string[]} operationIds The ids of the receive operations of the channel.
 * @param {object} options What the handler gets: the message, the path, the query parameters and the values of the path parameters.
 */
const dispatchMessage = async (ws, service, operationIds, options) => {
  // A handler that throws, or a message that can't be answered, doesn't stop the server.
  try {
    const schemas = await compileOperationSchemas();
    const { operationId, matches, message } = routeReceivedMessage(options.message, schemas, operationIds);
    options.message = message;
    if (operationId === undefined) {
      const reason = matches.length > 1 ? \`more than one operation (\${matches.join(', ')})\` : 'no operation';
      console.error(\`\${util.styleText('yellow', options.path)} message matches \${reason} of the channel. No handler was called:\`, util.inspect(options.message, { depth: null, colors: true }));
      ws.send(JSON.stringify({ error: \`The message matches \${reason} of this channel.\` }));
      return;
    }
    await service[operationId](ws, options);
  } catch (err) {
    console.error(err);
  }
};`}
        </Text>
      )}
      <Text newLines={2}>
        {`
const routes = new Map();`}
      </Text>
      {routes}
      <Text>{'module.exports = routes;'}</Text>
    </File>
  );
}
