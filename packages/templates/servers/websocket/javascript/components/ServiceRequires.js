import { Text } from '@asyncapi/generator-react-sdk';
import { getChannelFileName, toJSStringLiteral } from '@asyncapi/generator-helpers';

/**
 * Renders the `services` object of `src/api/routes.js`: the service file of every channel, by its file name.
 * A route calls a handler as a property of its service, so the name of an operation never becomes a variable of `routes.js`.
 *
 * @param {object} props - Component props.
 * @param {object[]} props.channels - The AsyncAPI channels that the generated server has a route for.
 * @returns {JSX.Element|null} A `Text` component with the `const services = {...};` statement, or `null` without channels.
 */
export function ServiceRequires({ channels }) {
  if (channels.length === 0) {
    return null;
  }
  const services = channels
    .map((channel) => getChannelFileName(channel))
    .map((fileName) => `\n  ${toJSStringLiteral(fileName)}: require(${toJSStringLiteral(`./services/${fileName}`)}),`)
    .join('');

  return (
    <Text>
      {`const services = {${services}
};`}
    </Text>
  );
}
