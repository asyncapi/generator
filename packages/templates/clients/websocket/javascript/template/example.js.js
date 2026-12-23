import { File } from '@asyncapi/generator-react-sdk';
import { getClientName, getServer, getServerChannels, lowerFirst } from '@asyncapi/generator-helpers';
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
  const operations = asyncapi.operations();
  const sendOps = operations.filterBySend();
  const receiveOps = operations.filterByReceive();
  const hasSend = sendOps.length > 0;
  // The example connects to the first channel of the server.
  const channel = getServerChannels(getServer(asyncapi.servers(), params.server))[0];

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
