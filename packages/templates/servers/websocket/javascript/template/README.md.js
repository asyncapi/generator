import { File } from '@asyncapi/generator-react-sdk';
import { getInfo, getTitle } from '@asyncapi/generator-helpers';

/**
 * Generates the README.md file of the generated WebSocket server.
 *
 * @param {object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @returns {JSX.Element} A `File` component containing the README.
 * @throws {Error} If the AsyncAPI document has no info object or its title is empty.
 */
export default function ({ asyncapi }) {
  const title = getTitle(asyncapi);
  // Why: `description()` returns undefined for a document without a description, which a template literal prints as the text `undefined`.
  // A description written as a YAML block ends with a line break, which would leave two empty lines under it.
  const description = (getInfo(asyncapi).description() || '').trim();

  return (
    <File name="README.md">
      {`# ${title}

${description}

## Run the server

\`\`\`
npm install
npm start
\`\`\`

The port is set in \`src/lib/config.js\`. Set the \`PORT\` environment variable to use another one.

## Try it

With the server running, in a second terminal:

\`\`\`
npm run example
\`\`\`

\`example.js\` connects to the first channel and sends one message for every operation the server receives on it. Then type a message and press Enter to send it: the example prints what the server sends. Press Ctrl+C to quit.

To connect to another channel, pass its path, with or without the leading slash: \`npm run example -- <channel>\`.

## Add your logic

The handlers are in \`src/api/services/\`, one file per channel: add your own code to them.

A handler that runs when a client connects sends the example message that the AsyncAPI document has for its operation, with the function of the operation in \`src/lib/sendOperations.js\`. The function checks the message against the schemas of the operation and sends it only when one of them accepts it; a message that none accepts throws an error. An operation without an example in the document sends nothing until you add a message.

A handler of a received message logs the message with the name of its operation and sends nothing: replace the log with your own code. To answer a client, send a message from the handler as the handlers that run on connect do.

A handler gets a text message as its JSON value, so \`message.<property>\` reads a property of the payload. A text message that is not JSON arrives as a string, and so does a string payload sent as plain text, such as \`123\`. Binary data arrives as a Buffer.

A channel path can have parameters, as in \`/rooms/{roomId}\`. A client connects with a value in place of each, such as \`/rooms/lobby\`, and the handlers of received messages get the values in \`params\`: \`params.roomId\` is \`lobby\`.

A message doesn't say which operation it belongs to, so the server finds it with \`src/lib/messageRouter.js\` and calls only the handler of that operation. A payload with a discriminator in the AsyncAPI document (\`discriminator: <property>\` and a \`const\` on that property) gets the messages that have that value. A message without one goes to the operation whose schema accepts it, when that is exactly one operation of the channel. An operation whose messages have no payload has no schema, so it gets a message only when no schema of the channel accepts it. A message that matches no operation, or more than one, and binary data reach no handler: the server logs it and answers with \`{"error": "..."}\`. Schemas that require nothing accept almost any message, so give the payloads of a channel with several receive operations a discriminator.
`}
    </File>
  );
}
