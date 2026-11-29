import { File } from '@asyncapi/generator-react-sdk';

/**
 * Generates src/api/index.js, the entry point of the WebSocket server project. It starts the HTTP server
 * and passes each WebSocket connection to the handler that src/api/routes.js maps to the request path.
 *
 * @returns {JSX.Element} A `File` component containing the generated entry point.
 */
export default function () {
  return (
    <File name="index.js">
      {`const http = require('node:http');
const { WebSocketServer } = require('ws');
const config = require('../lib/config');
const routes = require('./routes');

// The routes hold the paths as the AsyncAPI document writes them, and a request path arrives percent-encoded:
// a space is %20 and { is %7B. So a path that matches no route as it arrived is decoded before it is looked up.
// A path with a broken encoding stays as it arrived, and matches no route.
const decodePath = (pathname) => {
  if (routes.has(pathname)) {
    return pathname;
  }
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
};

const start = () => {
  const server = http.createServer((req, res) => {
    res.writeHead(404);
    res.end('Error: path not found');
  });
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    // URL.parse returns null for a request target that is not a valid URL. Such a request matches no route.
    const url = URL.parse(req.url, 'http://localhost');
    const path = url && decodePath(url.pathname);
    const handler = path && routes.get(path);

    if (!handler) {
      socket.write('HTTP/1.1 404 Not Found\\r\\n\\r\\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, async (ws) => {
      // Without this listener, one invalid frame from a client would stop the whole server.
      ws.on('error', (err) => console.error(err));
      try {
        await handler(ws, { path, query: Object.fromEntries(url.searchParams) });
      } catch (err) {
        console.error(err);
      }
    });
  });

  server.on('error', (err) => {
    console.error(\`The server could not start on port \${config.port}: \${err.message}\`);
    process.exitCode = 1;
  });
  server.listen(config.port, () => {
    console.info(\`Listening on port \${config.port}\`);
  });
};

start();
`}
    </File>
  );
}
