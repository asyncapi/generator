import { File } from '@asyncapi/generator-react-sdk';
import { getClientName, lowerFirst, validateVariableLang } from '@asyncapi/generator-helpers';
import { Imports, Handlers, OutgoingProcessor } from '@asyncapi/generator-components';
import { Main } from '../components/Main';

/**
 * Generates the runnable JavaScript WebSocket example file.
 *
 * @param {Object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @param {object} context.params - Template generation parameters (e.g. `exampleFileName`, `clientFileName`).
 * @returns {JSX.Element} A `File` component containing the generated example.
 */
export default function ({ asyncapi, params }) {
  const clientName = getClientName(asyncapi, params.appendClientSuffix, params.customClientName, 'javascript');
  const rawInstanceName = lowerFirst(clientName);
  const sendOps = asyncapi.operations().filterBySend();
  const hasSend = sendOps.length > 0;
  const reservedBindings = new Set([
    'myMessageHandler',
    'myErrorHandler',
    'main',
    clientName,
    ...(hasSend ? ['outgoingProcessor'] : []),
  ]);
  const instanceName = validateVariableLang(rawInstanceName, 'javascript') && !reservedBindings.has(rawInstanceName)
    ? rawInstanceName
    : `${rawInstanceName}Instance`;

  return (
    <File name={params.exampleFileName}>
      <Imports language="javascript" clientName={clientName} clientFileName={params.clientFileName} />
      <Handlers language="javascript" />
      {hasSend && <OutgoingProcessor language="javascript" />}
      <Main
        clientName={clientName}
        instanceName={instanceName}
        sendOps={sendOps}
      />
    </File>
  );
}
