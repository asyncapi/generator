import { Text } from '@asyncapi/generator-react-sdk';
import { toCamelCase, upperFirst } from '@asyncapi/generator-helpers';
import { OpenConnection, Close, SendInvocations } from '@asyncapi/generator-components';

/**
 * Renders the JavaScript `main()` entry point for the generated WebSocket example.
 * With receive operations it registers one handler for each, which gets only the messages of its operation.
 * Without them it registers `myMessageHandler`, which gets every message.
 *
 * @param {Object} props - Component props.
 * @param {string} props.clientName - Name of the generated client class.
 * @param {string} props.instanceName - Variable name used for the client instance.
 * @param {Array<object>} props.sendOps - Send operations used to conditionally emit outgoing-message logic.
 * @param {Array<object>} [props.receiveOps] - Receive operations used to generate per-operation handler registrations.
 * @returns {JSX.Element} A `Text` component containing the rendered `main()` source.
 */
export function Main({ clientName, instanceName, sendOps, receiveOps }) {
  const hasSend = Array.isArray(sendOps) && sendOps.length > 0;
  const hasReceive = Array.isArray(receiveOps) && receiveOps.length > 0;
  // The names are the ones that RegisterReceiveOperations gives the methods and Handlers gives the functions.
  const messageHandlerRegistrations = hasReceive
    ? receiveOps
      .map((op) => {
        const name = upperFirst(toCamelCase(op.id()));
        return `${instanceName}.register${name}Handler(handle${name});`;
      })
      .join('\n')
    : `${instanceName}.registerMessageHandler(myMessageHandler);`;

  return (
    <Text>
      <Text>{'async function main() {'}</Text>
      <Text indent={2}>{`const ${instanceName} = new ${clientName}();`}</Text>
      <Text indent={2}>{messageHandlerRegistrations}</Text>
      <Text indent={2} newLines={2}>{`${instanceName}.registerErrorHandler(myErrorHandler);`}</Text>
      {hasSend && (
        <Text indent={2} newLines={2}>{`${instanceName}.registerOutgoingProcessor(outgoingProcessor);`}</Text>
      )}
      <Text indent={2}>{'try {'}</Text>
      <OpenConnection language="javascript" instanceName={instanceName} />
      {hasSend && (
        <SendInvocations language="javascript" instanceName={instanceName} sendOps={sendOps} />
      )}
      <Text indent={2}>{'} catch (error) {'}</Text>
      <Text indent={4}>{'console.error(\'Failed to connect to WebSocket:\', error.message);'}</Text>
      <Text indent={2}>{'} finally {'}</Text>
      <Close language="javascript" instanceName={instanceName} />
      <Text indent={2}>{'}'}</Text>
      <Text newLines={2}>{'}'}</Text>
      <Text>{'main();'}</Text>
    </Text>
  );
}
