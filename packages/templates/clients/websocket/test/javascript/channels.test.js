/**
 * @jest-environment node
 */

const { once } = require('events');
const WebSocket = require('ws');
// Generated from asyncapi-websocket-components.yml: testChannel is at /test and tickerChannel at /ticker/{symbol}.
const ChannelsClient = require('../../javascript/test/temp/snapshotTestResult/client_channels/client.js');
// Generated from asyncapi-hoppscotch-client.yml: its only channel, echo, is at /.
const RootChannelClient = require('../../javascript/test/temp/snapshotTestResult/client_hoppscotch/client.js');

describe('generated JavaScript client connection to a channel', () => {
  let server;
  let serverUrl;
  let client;
  let logSpy;

  // Connects and gives back the path and query of the request that reached the server.
  const requestedUrl = async (connect) => {
    const connection = once(server, 'connection');
    await connect();
    const [, request] = await connection;
    return request.url;
  };

  beforeEach(async () => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    server = new WebSocket.Server({ host: '127.0.0.1', port: 0 });
    await once(server, 'listening');
    serverUrl = `ws://127.0.0.1:${server.address().port}`;
    client = new ChannelsClient(`${serverUrl}/ws`);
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

  it('connects to the address of the channel, after the URL of the client', async () => {
    expect(await requestedUrl(() => client.connect('testChannel'))).toBe('/ws/test');
  });

  it('puts the value of a parameter in the address of the channel, percent-encoded', async () => {
    expect(await requestedUrl(() => client.connect('tickerChannel', { symbol: 'btc/usd' }))).toBe('/ws/ticker/btc%2Fusd');
  });

  it('connects to the URL of the client when no channel is given', async () => {
    expect(await requestedUrl(() => client.connect())).toBe('/ws');
  });

  it('connects to the address of the channel when the URL of the client ends with a slash', async () => {
    client = new ChannelsClient(`${serverUrl}/ws/`);

    expect(await requestedUrl(() => client.connect('testChannel'))).toBe('/ws/test');
  });

  it('connects to the URL of the client for a channel at /', async () => {
    client = new RootChannelClient(`${serverUrl}/ws`);

    expect(await requestedUrl(() => client.connect('echo'))).toBe('/ws');
  });

  it('rejects a channel that the client does not have, and opens no connection', async () => {
    await expect(client.connect('orders')).rejects.toThrow('Channel "orders" not found. Available channels: testChannel, tickerChannel');
    expect(client.websocket).toBeNull();
  });

  it('rejects when a parameter in the address of the channel has no value', async () => {
    await expect(client.connect('tickerChannel')).rejects.toThrow('Channel "tickerChannel" needs a value for the parameter "symbol" of its address /ticker/{symbol}');
    expect(client.websocket).toBeNull();
  });

  it('rejects a connection to another channel while the client is connected, and keeps the connection it has', async () => {
    await client.connect('testChannel');
    const socket = client.websocket;

    await expect(client.connect('tickerChannel', { symbol: 'btcusd' })).rejects.toThrow(
      `The client is already connected to ${serverUrl}/ws/test. Close the connection before you connect to ${serverUrl}/ws/ticker/btcusd.`
    );
    await expect(client.connect('testChannel')).resolves.toBeUndefined();
    expect(client.websocket).toBe(socket);
    expect(server.clients.size).toBe(1);
  });
});
