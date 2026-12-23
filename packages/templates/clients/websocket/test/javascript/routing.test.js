/**
 * @jest-environment node
 */

const { once } = require('events');
const WebSocket = require('ws');
const WSClient = require('../../javascript/test/temp/snapshotTestResult/client_hoppscotch/client.js');
const { waitForMessage } = require('./utils');

describe('generated JavaScript client routing of received messages', () => {
  const timestamp = '11:13:24 GMT+0000 (Coordinated Universal Time)';
  // The payload of the timestamp message is a string, so the schema of handleTimeStampMessage doesn't accept an object.
  const notATimestamp = JSON.stringify({ time: timestamp });
  let server;
  let client;
  let logSpy;

  beforeEach(async () => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    server = new WebSocket.Server({ host: '127.0.0.1', port: 0 });
    await once(server, 'listening');
    client = new WSClient(`ws://127.0.0.1:${server.address().port}`);
  });

  afterEach(async () => {
    const socket = client.websocket;
    if (socket && socket.readyState !== WebSocket.CLOSED) {
      const closed = new Promise(resolve => socket.once('close', resolve));
      socket.terminate();
      await closed;
    }
    for (const peer of server.clients) peer.terminate();
    await new Promise(resolve => server.close(resolve));
    logSpy.mockRestore();
  });

  it('passes a message only to the handler of its operation, and every message to the generic handlers', async () => {
    const operationMessages = [];
    const allMessages = [];
    client.registerHandleTimeStampMessageHandler(message => operationMessages.push(message));
    client.registerMessageHandler(message => allMessages.push(message));

    const connection = once(server, 'connection');
    await client.connect();
    const [peer] = await connection;
    // Messages are routed in the order they arrive: once the timestamp reached its handler, the message before it has been routed too.
    peer.send(notATimestamp);
    peer.send(timestamp);
    await waitForMessage(operationMessages, timestamp);

    expect(operationMessages).toEqual([timestamp]);
    expect(allMessages).toEqual([notATimestamp, timestamp]);
    expect(logSpy).toHaveBeenCalledWith('Message matches no operation, so no operation handler was called.');
  });

  it('refuses an operation handler that is not a function', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    client.registerHandleTimeStampMessageHandler('not a function');

    expect(warnSpy).toHaveBeenCalledWith('Operation handler must be a function');
    expect(client.receiveOperationHandlers.size).toBe(0);
    warnSpy.mockRestore();
  });
});
