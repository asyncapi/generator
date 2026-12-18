import { File, Text } from '@asyncapi/generator-react-sdk';
import { getServer, getServerChannels, getServerPathname } from '@asyncapi/generator-helpers';
import { ExampleExchange } from '../components/ExampleExchange';

/**
 * Generates `example.js`, an interactive client script that talks to the running generated server:
 * it connects to one channel, sends one message for every operation the server receives on it,
 * then sends every line typed in the terminal and prints the answers.
 *
 * @param {object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @param {object} context.params - Template parameters; `server` names the server whose channels the example lists and whose pathname, with its server variables resolved, every channel path starts with.
 * @returns {JSX.Element} A `File` component containing the example.
 * @throws {Error} If the document has no servers or `params.server` names none of them.
 */
export default function ({ asyncapi, params }) {
  const server = getServer(asyncapi.servers(), params.server);
  const pathname = getServerPathname(server);
  // The same channels that have a route in the generated server.
  const channels = getServerChannels(server);

  const exchanges = channels.map((channel) => (
    <ExampleExchange pathname={pathname} address={channel.address()} parameters={channel.parameters().all()} receiveOperations={channel.operations().filterByReceive()} />
  ));

  return (
    <File name="example.js">
      <Text>
        {`const readline = require('readline');
const WebSocket = require('ws');
const config = require('./src/lib/config');

// The channels of the server, by route path. A route path can have parameters, as in /rooms/{roomId}.
// Each channel has a path the example can connect to, with a value in place of every parameter, and the messages
// the example sends as soon as it connects: one message for every operation the server receives on the channel.
const channels = {`}
      </Text>
      {exchanges}
      <Text>
        {`};

/**
 * Finds the channel of a path the way the server finds its route: the path is split into its parts and each part
 * is decoded (%20 is a space), a route path without parameters comes first, then a {name} part of a route path
 * matches any part of the path.
 *
 * @param {string} path The path to connect to.
 * @returns {object|undefined} The channel, or undefined when the path matches no route path or has a broken encoding.
 */
function findChannel(path) {
  let parts;
  try {
    parts = path.split('/').map((part) => decodeURIComponent(part));
  } catch {
    return undefined;
  }
  const decodedPath = parts.join('/');
  // A part with a decoded slash in it can only be the value of a parameter.
  if (Object.hasOwn(channels, decodedPath) && !parts.some((part) => part.includes('/'))) {
    return channels[decodedPath];
  }
  const routePath = Object.keys(channels).find((candidate) => {
    const routeParts = candidate.split('/');
    return routeParts.length === parts.length && routeParts.every((routePart, index) => {
      const isParameter = routePart.startsWith('{') && routePart.endsWith('}');
      return isParameter ? parts[index] !== '' : routePart === parts[index];
    });
  });
  return channels[routePath];
}

/**
 * Connects to the server at a path and sends the messages of its channel. Then it sends every line typed
 * in the terminal and prints every message the server sends, until Ctrl+C or the server closes the connection.
 *
 * @param {string} path The path to connect to.
 * @param {string[]} messages The messages of the channel of the path.
 */
function chat(path, messages) {
  const connection = new WebSocket(\`ws://localhost:\${config.port}\${path}\`);

  connection.on('open', () => {
    console.log(\`Connected to \${path}. Type a message and press Enter to send it. Press Ctrl+C to quit.\`);
    for (const message of messages) {
      console.log('sending:', message);
      connection.send(message);
    }

    // Every typed line goes to the server. Closing the terminal or the connection closes the other, which ends the script.
    const terminal = readline.createInterface({ input: process.stdin });
    terminal.on('line', (line) => {
      if (line) {
        connection.send(line);
      }
    });
    terminal.on('close', () => connection.close());
    connection.on('close', () => terminal.close());
    // Without this, Ctrl+C would stop the script before it closes the connection.
    process.once('SIGINT', () => terminal.close());
  });
  connection.on('message', (data) => console.log('server says:', data.toString()));
  connection.on('error', (error) => {
    console.error(error.code === 'ECONNREFUSED' ? 'The example could not connect. Is the server running?' : \`The example failed: \${error.message}\`);
    process.exitCode = 1;
  });
}

// The path to connect to: the first argument of the script, with or without its leading slash,
// or the path of the first channel of the server. The argument can have any value in place of a parameter.
const routePaths = Object.keys(channels);
const argument = process.argv[2] || channels[routePaths[0]]?.path || '';
const path = argument.startsWith('/') ? argument : \`/\${argument}\`;
const channel = findChannel(path);

if (channel) {
  chat(path, channel.messages);
} else {
  console.error(routePaths.length ? \`There is no channel \${path}. The server has: \${routePaths.join(', ')}\` : 'The server has no channel to connect to.');
  process.exitCode = 1;
}`}
      </Text>
    </File>
  );
}
