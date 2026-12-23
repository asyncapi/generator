const path = require('path');
const { readFile, stat } = require('fs').promises;
const Generator = require('@asyncapi/generator');
const { cleanTestResultPaths } = require('@asyncapi/generator-helpers');
const { runCommonTests, runCommonSlackTests } = require('./common-test.js');
const asyncapi_v3_path_hoppscotch = path.resolve(__dirname, '../__fixtures__/asyncapi-hoppscotch-client.yml');
const asyncapi_v3_json_path = path.resolve(__dirname, '../__fixtures__/asyncapi-postman-echo.json');
const asyncapi_v3_path_components = path.resolve(__dirname, '../__fixtures__/asyncapi-websocket-components.yml');

/**
 * Configuration for different target languages.
 * Defines template location, client file name, and output directory for test results.
 */
const languageConfig = {
  python: {
    clientFileName: 'client.py',
    testResultPath: path.resolve(__dirname, '../../python/test/temp/snapshotTestResult'),
    template: path.resolve(__dirname, '../../python')
  },
  javascript: {
    clientFileName: 'client.js',
    testResultPath: path.resolve(__dirname, '../../javascript/test/temp/snapshotTestResult'),
    template: path.resolve(__dirname, '../../javascript')
  },
  dart: {
    clientFileName: 'client.dart',
    testResultPath: path.resolve(__dirname, '../../dart/test/temp/snapshotTestResult'),
    template: path.resolve(__dirname, '../../dart')
  },
  'java-quarkus': {
    clientFileName: 'Client.java',
    testResultPath: path.resolve(__dirname, '../../java/quarkus/test/temp/snapshotTestResult'),
    template: path.resolve(__dirname, '../../java/quarkus')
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

describe('WebSocket Clients Integration Tests', () => {
  beforeAll(async () => {
    const client = process.env.TEST_CLIENT;
    const configsToClean = getConfig(client);
    await Promise.all(
      configsToClean.map((config) =>
        cleanTestResultPaths({ testResultPath: config.testResultPath }) 
      )
    );
  });

  runTestSuiteForClient('dart', () => {
    describe('Dart Client', () => {
      const config = languageConfig.dart;
      runCommonTests('Dart', config);
    });
  });

  runTestSuiteForClient('java-quarkus', () => {
    describe('Java Quarkus Client', () => {
      const config = languageConfig['java-quarkus'];
      runCommonTests('Java', config);
      runCommonSlackTests('Java', config);

      describe('Additional tests for Java client', () => {
        it('escapes a quoted server variable default in the generated pathname', async () => {
          const outputPath = path.join(config.testResultPath, 'quoted_pathname');
          const generator = new Generator(config.template, outputPath, {
            forceWrite: true,
            templateParams: {
              server: 'withQuotedVariables'
            }
          });
          await generator.generateFromFile(asyncapi_v3_path_components);

          const client = await readFile(
            path.join(outputPath, 'src/main/java/com/asyncapi/WebSocketComponentsTestFixture.java'),
            'utf8'
          );
          const connector = await readFile(
            path.join(outputPath, 'src/main/java/com/asyncapi/WebSocketComponentsTestFixtureConnector.java'),
            'utf8'
          );

          expect(client).toContain('@WebSocketClient(path = "/ws/btc\\"usd")');
          expect(connector).toContain('String queryUri = baseURI + "/ws/btc\\"usd" + "?" + query;');
        }, 30000);
      });
    });
  });
  
  runTestSuiteForClient('python', () => {
    describe('Python Client', () => {
      const config = languageConfig.python;
      runCommonTests('Python', config);
      runCommonSlackTests('Python', config);
    });
  });

  runTestSuiteForClient('javascript', () => {
    describe('JavaScript Client', () => {
      const config = languageConfig.javascript;
      runCommonTests('JavaScript', config);

      describe('Additional tests for JavaScript client', () => {
        it('generate simple client for hoppscotch echo without clientFileName param', async () => {
          const defaultOutputFile = 'client.js';
          const generator = new Generator(config.template, config.testResultPath, {
            forceWrite: true,
            templateParams: {
              server: 'echoServer',
            }
          });
          await generator.generateFromFile(asyncapi_v3_path_hoppscotch);
          const clientOutputFile = path.join(config.testResultPath, defaultOutputFile);
          const checkClientOutputFileExists = await stat(clientOutputFile);
          expect(checkClientOutputFileExists.isFile()).toBeTruthy();
        }, 30000);

        it('references the generated JSON AsyncAPI file for JSON input', async () => {
          const outputPath = path.join(config.testResultPath, 'json_input');
          const generator = new Generator(config.template, outputPath, {
            forceWrite: true,
            templateParams: {
              server: 'echoServer'
            }
          });
          await generator.generateFromFile(asyncapi_v3_json_path);
          const asyncapiOutputFile = await stat(path.join(outputPath, 'asyncapi.json'));
          expect(asyncapiOutputFile.isFile()).toBeTruthy();

          // The client compiles its schemas with schemas.js, which is the file that reads the AsyncAPI document.
          const schemas = await readFile(path.join(outputPath, 'schemas.js'), 'utf8');
          expect(schemas).toContain('path.resolve(__dirname, \'./asyncapi.json\')');
          const client = await readFile(path.join(outputPath, 'client.js'), 'utf8');
          expect(client).toContain('require(\'./schemas\')');
        }, 30000);

        // The JavaScript tests of the client connect to these channels with the client generated here.
        it('generates a client that knows the address of every channel of the server', async () => {
          const outputPath = path.join(config.testResultPath, 'client_channels');
          const generator = new Generator(config.template, outputPath, {
            forceWrite: true,
            templateParams: {
              server: 'testServer'
            }
          });
          await generator.generateFromFile(asyncapi_v3_path_components);

          const client = await readFile(path.join(outputPath, 'client.js'), 'utf8');
          expect(client).toContain('this.url = url || "wss://test.example.com/ws";');
          expect(client).toContain('[\'testChannel\', \'/test\'],');
          expect(client).toContain('[\'tickerChannel\', \'/ticker/{symbol}\'],');
          expect(client).toContain('connect(channel, parameters = {}) {');

          // The example connects to the first channel of the server.
          const example = await readFile(path.join(outputPath, 'example.js'), 'utf8');
          expect(example).toMatch(/await \w+\.connect\('testChannel'\);/);
        }, 30000);
      });
    });
  });
});
