import { File, Text } from '@asyncapi/generator-react-sdk';
import { getInfo, getServer } from '@asyncapi/generator-helpers';
import { DependencyProvider, FileHeaderInfo } from '@asyncapi/generator-components';

/**
 * Generates src/api/index.js, the entry point of the WebSocket server project. It compiles the schemas of the operations
 * with src/lib/schemas.js, starts the HTTP server and passes each WebSocket connection to the handler that src/api/routes.js maps to the request path.
 *
 * @param {object} context - Template render context.
 * @param {object} context.asyncapi - The parsed AsyncAPI document.
 * @param {object} context.params - Template parameters; `server` names the server that the header of the file describes.
 * @returns {JSX.Element} A `File` component containing the generated entry point.
 * @throws {Error} If the document has no info or no servers, or `params.server` names none of them.
 */
export default function ({ asyncapi, params }) {
  const server = getServer(asyncapi.servers(), params.server);

  return (
    <File name="index.js">
      <FileHeaderInfo
        info={getInfo(asyncapi)}
        server={server}
        language="javascript"
      />
      <DependencyProvider
        language="javascript"
        role="server"
        additionalDependencies={[
          'const config = require(\'../lib/config\');',
          'const { compileOperationSchemas } = require(\'../lib/schemas\');',
          'const routes = require(\'./routes\');'
        ]}
      />
      <Text>
        {`
// Finds the handler of a request path. A route path can have parameters, as in /rooms/{roomId}:
// a {name} part matches any part of the request path, and its value goes to the handler in params.
// A request path arrives percent-encoded (a space is %20). It is split into its parts first and each part is decoded after,
// so an encoded slash (%2F) stays inside its part. A path with a broken encoding matches no route.
const findRoute = (pathname) => {
  let parts;
  try {
    parts = pathname.split('/').map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
  const path = parts.join('/');
  // A route without parameters comes first: /rooms/lobby wins over /rooms/{roomId}.
  // A part with a decoded slash in it can only be the value of a parameter.
  if (routes.has(path) && !parts.some((part) => part.includes('/'))) {
    return { handler: routes.get(path), path, params: {} };
  }
  for (const [routePath, handler] of routes) {
    const routeParts = routePath.split('/');
    const params = {};
    const matches = routeParts.length === parts.length && routeParts.every((routePart, index) => {
      const isParameter = routePart.startsWith('{') && routePart.endsWith('}');
      if (isParameter) {
        params[routePart.slice(1, -1)] = parts[index];
      }
      return isParameter ? parts[index] !== '' : routePart === parts[index];
    });
    if (matches) {
      return { handler, path, params };
    }
  }
  return null;
};

const start = async () => {
  // The schemas are compiled before the server listens: an AsyncAPI document that can't be read or compiled
  // stops the server here, and not on the first message of a client.
  await compileOperationSchemas();

  const server = http.createServer((req, res) => {
    res.writeHead(404);
    res.end('Error: path not found');
  });
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    // URL.parse returns null for a request target that is not a valid URL. Such a request matches no route.
    const url = URL.parse(req.url, 'http://localhost');
    const route = url && findRoute(url.pathname);

    if (!route) {
      socket.write('HTTP/1.1 404 Not Found\\r\\n\\r\\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, async (ws) => {
      // Without this listener, one invalid frame from a client would stop the whole server.
      ws.on('error', (err) => console.error(err));
      try {
        await route.handler(ws, { path: route.path, query: Object.fromEntries(url.searchParams), params: route.params });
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

start().catch((err) => {
  console.error(\`The server could not start: \${err.message}\`);
  process.exitCode = 1;
});`}
      </Text>
    </File>
  );
}
