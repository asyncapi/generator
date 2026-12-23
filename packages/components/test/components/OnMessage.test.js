import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { OnMessage } from '../../src/index';
import { loadMessageRouter } from '../utils/loadMessageRouter';

const parser = new Parser();
const asyncapiPath = path.resolve(__dirname, '../__fixtures__/asyncapi-receive-operations.yml');

const pingText = '{"event":"ping"}';
const cancelText = '{"orderId":1}';

describe('OnMessage renders per language', () => {
  const languages = ['javascript', 'python', 'dart'];
  test.each(languages)('renders %s OnMessage method', (language) => {
    const result = render(<OnMessage language={language} />);
    expect(result.trim()).toMatchSnapshot();
  });

  test('throws error for unsupported language', () => {
    expect(() =>
      render(<OnMessage language="java" />)
    ).toThrow(/Unsupported language "java". Supported languages:/);
  });
});

describe('the javascript onmessage listener that OnMessage renders', () => {
  let router;
  let routerWithHeartbeat;
  let logSpy;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiPath).parse();
    const receiveOperations = parseResult.document.operations().filterByReceive();
    // receiveHeartbeat has no payload, so it accepts every message that has no discriminator.
    router = loadMessageRouter(receiveOperations.filter((operation) => operation.id() !== 'receiveHeartbeat'));
    routerWithHeartbeat = loadMessageRouter(receiveOperations);
  });

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  /**
   * Runs the rendered listener on an object that has what the generated client has, with the functions of the rendered router module.
   *
   * @param {object} [properties] - Properties that replace the ones of the client, or `undefined` values that remove them.
   * @param {object} [messageRouter] - What the rendered router module exports.
   * @returns {object} The client. Its `websocket.onmessage` is the rendered listener.
   */
  function createClient(properties = {}, messageRouter = router) {
    const client = {
      websocket: {},
      messageHandlers: [],
      receiveOperationHandlers: new Map(),
      // Compiled schemas are functions that return whether a message is valid.
      compiledSchemas: { cancelOrder: [(message) => Number.isInteger(message?.orderId)] },
      compileOperationSchemas: jest.fn(async () => {}),
      handleMessage(message, cb) {
        if (cb) cb(message);
      },
      ...properties
    };
    const source = render(<OnMessage language="javascript" />);
    new Function('routeMessage', 'parseMessage', source).call(client, messageRouter.routeMessage, messageRouter.parseMessage);
    return client;
  }

  /**
   * Passes a message to the listener and waits until the listener has routed it.
   *
   * @param {object} client - The client of createClient.
   * @param {*} data - The data of the message event.
   * @returns {Promise<void>}
   */
  async function receive(client, data) {
    client.websocket.onmessage({ data });
    await new Promise((resolve) => setImmediate(resolve));
  }

  test('calls the handler of a receive operation only for the messages of its operation', async () => {
    const pingHandler = jest.fn();
    const orderHandler = jest.fn();
    const client = createClient();
    client.receiveOperationHandlers.set('receivePing', pingHandler);
    client.receiveOperationHandlers.set('placeOrder', orderHandler);

    await receive(client, pingText);

    expect(pingHandler.mock.calls).toEqual([[pingText]]);
    expect(orderHandler).not.toHaveBeenCalled();
  });

  test('routes with the compiled schemas of the client when the message has no discriminator', async () => {
    const cancelHandler = jest.fn();
    const client = createClient();
    client.receiveOperationHandlers.set('cancelOrder', cancelHandler);

    await receive(client, cancelText);
    await receive(client, '{"orderId":"one"}');

    expect(cancelHandler.mock.calls).toEqual([[cancelText]]);
    expect(client.compileOperationSchemas).toHaveBeenCalledTimes(2);
  });

  test('calls no operation handler and logs when more than one operation matches the message', async () => {
    const cancelHandler = jest.fn();
    const heartbeatHandler = jest.fn();
    const client = createClient({}, routerWithHeartbeat);
    client.receiveOperationHandlers.set('cancelOrder', cancelHandler);
    client.receiveOperationHandlers.set('receiveHeartbeat', heartbeatHandler);

    await receive(client, cancelText);

    expect(cancelHandler).not.toHaveBeenCalled();
    expect(heartbeatHandler).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith('Message matches more than one operation (cancelOrder, receiveHeartbeat), so no operation handler was called.');
  });

  test('calls no operation handler and logs when no operation matches the message', async () => {
    const cancelHandler = jest.fn();
    const client = createClient();
    client.receiveOperationHandlers.set('cancelOrder', cancelHandler);

    await receive(client, '{"orderId":"one"}');

    expect(cancelHandler).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith('Message matches no operation, so no operation handler was called.');
  });

  test('passes every message to the handlers of registerMessageHandler, routed or not', async () => {
    const genericHandler = jest.fn();
    const pingHandler = jest.fn();
    const client = createClient({ messageHandlers: [genericHandler] });
    client.receiveOperationHandlers.set('receivePing', pingHandler);

    await receive(client, pingText);
    await receive(client, cancelText);

    expect(genericHandler.mock.calls).toEqual([[pingText], [cancelText]]);
    expect(pingHandler).toHaveBeenCalledTimes(1);
  });

  test('does not compile the schemas or route when no operation handler is registered', async () => {
    const client = createClient();

    await receive(client, pingText);

    expect(client.compileOperationSchemas).not.toHaveBeenCalled();
    expect(logSpy.mock.calls).toEqual([['Message received:', pingText]]);
  });

  test('works in a client class that has no operation handlers', async () => {
    const genericHandler = jest.fn();
    const client = createClient({ messageHandlers: [genericHandler], receiveOperationHandlers: undefined });

    await receive(client, pingText);

    expect(genericHandler).toHaveBeenCalledWith(pingText);
  });

  test('logs an error of an operation handler and keeps the listener working', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('handler failed');
    const client = createClient();
    client.receiveOperationHandlers.set('receivePing', () => {
      throw failure;
    });

    await receive(client, pingText);

    expect(errorSpy).toHaveBeenCalledWith(expect.any(String), failure);
    errorSpy.mockRestore();
  });
});
