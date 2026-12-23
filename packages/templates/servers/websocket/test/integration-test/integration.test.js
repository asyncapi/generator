const path = require('path');
const { readFile } = require('fs/promises');
const { cleanTestResultPaths } = require('@asyncapi/generator-helpers');
const { generateAndVerify } = require('./common-test.js');
// A trading API written from the server's perspective, shaped like the public APIs of crypto exchanges.
// Its production server has a pathname that is a server variable, and its channels differ: one only sends, one has a parameter in its address
// and a query binding, one has several receive operations and a reply, and two exist only on the sandbox server.
// One of those two has operation ids that are not valid JavaScript identifiers.
const asyncapi_v3_path_trading_server = path.resolve(__dirname, './__fixtures__/asyncapi-trading-server.yml');

/**
 * Configuration for different target languages.
 * Defines template location and output directory for test results.
 */
const languageConfig = {
  javascript: {
    testResultPath: path.resolve(__dirname, '../../javascript/test/temp/snapshotTestResult'),
    template: path.resolve(__dirname, '../../javascript')
  }
};

function getConfig(client) {
  if (!client) return Object.values(languageConfig);

  const config = languageConfig[client];

  if (!config) {
    throw new Error(
      `Invalid TEST_CLIENT="${client}". Valid options: ${Object.keys(languageConfig).join(', ')}`
    );
  }

  return [config];
}

function runTestSuiteForClient(clientKey, testSuiteFn) {
  const targetClient = process.env.TEST_CLIENT;
  if (!targetClient || targetClient === clientKey) {
    testSuiteFn();
  }
}

describe('WebSocket Servers Integration Tests', () => {
  beforeAll(async () => {
    const client = process.env.TEST_CLIENT;
    const configsToClean = getConfig(client);
    await Promise.all(
      configsToClean.map((config) =>
        cleanTestResultPaths({ testResultPath: config.testResultPath })
      )
    );
  });

  runTestSuiteForClient('javascript', () => {
    describe('JavaScript Server', () => {
      const config = languageConfig.javascript;

      // Only one server of the document is generated. The output is an npm package inside the workspaces of this
      // repository, and a second output of the same document has the same package name, which npm refuses.
      it('generate server for the trading API', async () => {
        await generateAndVerify(
          config.template,
          path.join(config.testResultPath, 'server_trading'),
          asyncapi_v3_path_trading_server,
          { server: 'production' }
        );
      });

      // The handlers of received messages send nothing, so the log is the only sign of which operation a message was routed to.
      it('logs every received message once: in the handler it is routed to, or in the route when it reaches no handler', async () => {
        const api = path.join(config.testResultPath, 'server_trading', 'src', 'api');
        const service = await readFile(path.join(api, 'services', 'order-entry.js'), 'utf8');
        const routes = await readFile(path.join(api, 'routes.js'), 'utf8');

        expect(service).toContain('const util = require(\'util\');');
        expect(service).toContain('console.log(util.styleText(\'yellow\', path), \'cancelOrder received:\', util.inspect(message, { depth: null, colors: true }));');
        expect(routes).toContain('No handler was called:`, util.inspect(options.message, { depth: null, colors: true }));');
        expect(routes).not.toContain('message was routed to');
        expect(routes).not.toContain('message was received');
      });
    });
  });
});
