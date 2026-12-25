import { File } from '@asyncapi/generator-react-sdk';
import { getClientName, getServerUrl, getServer, getServerEndpoints, getInfo, getTitle } from '@asyncapi/generator-helpers';
import { FileHeaderInfo, DependencyProvider } from '@asyncapi/generator-components';
import { ClientClass } from '../components/ClientClass';

/**
 * Generates the JavaScript WebSocket client file.
 *
 * @param {object} args Template arguments.
 * @param {object} args.asyncapi Parsed AsyncAPI document used to build the client.
 * @param {object} args.params Template parameters, including output paths and client options.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated client file component.
 * @throws {Error} If the parsed AsyncAPI document or required template parameters are invalid.
 */
export default function ({ asyncapi, params }) {
  const server = getServer(asyncapi.servers(), params.server);
  const info = getInfo(asyncapi);
  const title = getTitle(asyncapi);
  const clientName = getClientName(asyncapi, params.appendClientSuffix, params.customClientName);
  const serverUrl = getServerUrl(server);
  const endpoints = getServerEndpoints(server);
  const sendOperations = asyncapi.operations().filterBySend();
  const receiveOperations = asyncapi.operations().filterByReceive();
  return (
    <File name={params.clientFileName}>
      <FileHeaderInfo
        info={info}
        server={server}
        language="javascript"
      />
      <DependencyProvider
        language="javascript"
        additionalDependencies={[
          'const { compileOperationSchemas } = require(\'./schemas\');',
          'const sendOperations = require(\'./sendOperations\');',
          'const { parseMessage, routeMessage } = require(\'./messageRouter\');'
        ]}
      />
      <ClientClass clientName={clientName} serverUrl={serverUrl} endpoints={endpoints} title={title} sendOperations={sendOperations} receiveOperations={receiveOperations} />
    </File>
  );
}
