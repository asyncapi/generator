import { File, Text } from '@asyncapi/generator-react-sdk';
import { ExampleExchange } from '../components/ExampleExchange';

/**
 * Generates `example.js`, an interactive client script that talks to the running generated server:
 * it connects to one channel, sends one message for every operation the server receives on it,
 * then sends every line typed in the terminal and prints the answers.
 *
 * @param {object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @returns {JSX.Element} A `File` component containing the example.
 */
export default function ({ asyncapi }) {
  // Why: an AsyncAPI 3 channel may have no address (`address: null`, or no `address` field). Such a channel
  // has no route in the generated server, so the example doesn't connect to it.
  const channels = asyncapi.channels().all().filter((channel) => {
    const address = channel.address();
    return address !== null && address !== undefined;
  });

  const exchanges = channels.map((channel) => (
    <ExampleExchange address={channel.address()} receiveOperations={channel.operations().filterByReceive()} />
  ));

  return (
    <File name="example.js">
      <Text>
        {`const readline = require('readline');
const WebSocket = require('ws');
const config = require('./src/lib/config');

// The channels of the server, each with the messages the example sends as soon as it connects.
const channels = {`}
      </Text>
      {exchanges}
      <Text>
        {`};

/**
 * Connects to the server at a path and sends the messages of that channel. Then it sends every line typed
 * in the terminal and prints every message the server sends, until Ctrl+C or the server closes the connection.
 *
 * @param {string} path The path of the channel to connect to.
 */
function chat(path) {
  const connection = new WebSocket(\`ws://localhost:\${config.port}\${path}\`);

  connection.on('open', () => {
    console.log(\`Connected to \${path}. Type a message and press Enter to send it. Press Ctrl+C to quit.\`);
    for (const message of channels[path]) {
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

// The channel to connect to: the first argument of the script, with or without its leading slash,
// or the first channel of the server.
const paths = Object.keys(channels);
const argument = process.argv[2] || paths[0] || '';
const path = argument.startsWith('/') ? argument : \`/\${argument}\`;

if (paths.includes(path)) {
  chat(path);
} else {
  console.error(paths.length ? \`There is no channel \${path}. The server has: \${paths.join(', ')}\` : 'The server has no channel to connect to.');
  process.exitCode = 1;
}`}
      </Text>
    </File>
  );
}
