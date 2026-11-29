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
 * Connects to the server at a path and sends the given messages. Then it sends every line typed in the terminal
 * and prints every message the server sends, until Ctrl+C or the server closes the connection.
 *
 * @param {string} path The path of the channel to connect to.
 * @param {string[]} messages The messages to send once connected.
 * @returns {Promise<void>} Resolves when the connection is closed. Rejects when it fails.
 */
function chat(path, messages) {
  return new Promise((resolve, reject) => {
    const connection = new WebSocket(\`ws://localhost:\${config.port}\${path}\`);
    let terminal;

    // Prints a line above the prompt and keeps what is already typed in it.
    const print = (...parts) => {
      if (process.stdout.isTTY) {
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
      }
      console.log(...parts);
      if (terminal) {
        terminal.prompt(true);
      }
    };

    connection.on('error', (error) => {
      if (terminal) {
        terminal.close();
      }
      reject(error);
    });
    connection.on('message', (data) => {
      print(\`\${path} server says:\`, data.toString());
    });
    connection.on('open', () => {
      console.log(\`\${path} connected. Type a message and press Enter to send it. Press Ctrl+C to quit.\`);
      for (const message of messages) {
        console.log(\`\${path} sending:\`, message);
        connection.send(message);
      }

      terminal = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
      terminal.on('line', (line) => {
        if (line) {
          connection.send(line);
        }
        terminal.prompt();
      });
      terminal.on('close', () => {
        terminal = undefined;
        connection.close();
      });
      terminal.prompt();

      connection.on('close', () => {
        if (terminal) {
          terminal.close();
        }
        print(\`\${path} disconnected.\`);
        resolve();
      });
    });
  });
}

async function main() {
  const paths = Object.keys(channels);
  // The channel to connect to: the first argument of the script, or the first channel of the server.
  const path = process.argv[2] || paths[0];

  if (!paths.includes(path)) {
    console.error(paths.length ? \`There is no channel \${path}. The server has: \${paths.join(', ')}\` : 'The server has no channel to connect to.');
    process.exitCode = 1;
    return;
  }
  if (paths.length > 1) {
    console.log(\`Connecting to \${path}. To connect to another channel, pass it as an argument: \${paths.join(', ')}\`);
  }

  await chat(path, channels[path]);
}

main().catch((error) => {
  // A refused connection has an error code and no message.
  console.error('The example failed. Is the server running?', error.message || error.code);
  process.exitCode = 1;
});`}
      </Text>
    </File>
  );
}
