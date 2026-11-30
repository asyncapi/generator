import { Text } from '@asyncapi/generator-react-sdk';
import { getChannelFileName, getOperationIds } from '@asyncapi/generator-helpers';

/**
 * Renders the `require` line of every channel's service file, with the handlers of all its operations.
 *
 * @param {object} props - Component props.
 * @param {object[]} props.channels - The AsyncAPI channels that the generated server has a route for.
 * @returns {JSX.Element[]} One `Text` component per channel.
 */
export function ServiceRequires({ channels }) {
  return channels.map((channel) => (
    <Text>
      {`const { ${getOperationIds(channel)} } = require('./services/${getChannelFileName(channel)}');`}
    </Text>
  ));
}
