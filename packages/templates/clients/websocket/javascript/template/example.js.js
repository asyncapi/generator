import { File } from '@asyncapi/generator-react-sdk';
import { getClientName, getServer, getServerEndpoints, lowerFirst } from '@asyncapi/generator-helpers';
import { Imports, Handlers, OutgoingProcessor } from '@asyncapi/generator-components';
import { Main } from '../components/Main';

/**
 * Generates the runnable JavaScript WebSocket example file.
 *
 * @param {Object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @param {object} context.params - Template generation parameters (e.g. `server`, `exampleFileName`, `clientFileName`).
 * @returns {JSX.Element} A `File` component containing the generated example.
 */
export default function ({ asyncapi, params }) {
  const clientName = getClientName(asyncapi, params.appendClientSuffix, params.customClientName);
  const instanceName = lowerFirst(clientName);
  // The example uses one connection, so it takes the operations of one endpoint: the first one it can send to,
  // else the first one.
  const endpoints = getServerEndpoints(getServer(asyncapi.servers(), params.server));
  const endpoint = endpoints.find((item) => item.sendOperations.length > 0) || endpoints[0];
  const sendOps = endpoint ? endpoint.sendOperations : [];
  const receiveOps = endpoint ? endpoint.receiveOperations : [];
  const hasSend = sendOps.length > 0;
  // A channel at / has the URL of the client itself.
  const channel = endpoint && endpoint.address !== '/' ? endpoint.channels[0] : undefined;

  return (
    <File name={params.exampleFileName}>
      <Imports language="javascript" clientName={clientName} clientFileName={params.clientFileName} />
      <Handlers language="javascript" receiveOps={receiveOps} />
      {hasSend && <OutgoingProcessor language="javascript" />}
      <Main
        clientName={clientName}
        instanceName={instanceName}
        sendOps={sendOps}
        receiveOps={receiveOps}
        channel={channel}
      />
    </File>
  );
}
