import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { getChannelFileName, getServerEndpoints } from '@asyncapi/generator-helpers';
import { Route } from '../../components/Route';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/integration-test/__fixtures__/asyncapi-trading-server.yml');

describe('Route component', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    channels = parseResult.document.channels();
  });

  /**
   * Renders the route of one channel of the fixture.
   *
   * @param {string} channelId - The id of the channel.
   * @param {string} [pathname] - The pathname of the server.
   * @returns {string} The rendered route.
   */
  function renderRoute(channelId, pathname) {
    const channel = channels.get(channelId);
    const operations = channel.operations();
    return render(
      <Route pathname={pathname} address={channel.address()} fileNames={[getChannelFileName(channel)]} sendOperations={operations.filterBySend()} receiveOperations={operations.filterByReceive()} />
    );
  }

  test('renders the route of a channel with one send operation and several receive operations', () => {
    expect(renderRoute('orderEntry')).toMatchSnapshot();
  });

  test('passes a message to the handler of its operation only, among the receive operations of the channel', () => {
    const result = renderRoute('orderEntry');

    expect(result).toContain('await dispatchMessage(ws, services[\'order-entry\'], [\'placeOrder\', \'cancelOrder\', \'receivePing\'], { message: msg, path, query, params });');
    expect(result).not.toContain('for (const handler of');
  });

  test('routes the messages of a channel with one receive operation too, so that the operation gets only the messages its schema accepts', () => {
    expect(renderRoute('marketData')).toContain('await dispatchMessage(ws, services[\'market-data\'], [\'manageSubscription\'], { message: msg, path, query, params });');
  });

  test('writes the receive operation id of the sandbox account channel as a string', () => {
    expect(renderRoute('sandboxAccount')).toContain('await dispatchMessage(ws, services[\'sandbox-account\'], [\'resetFunds\'], { message: msg, path, query, params });');
  });

  test('renders no message listener for a channel that only sends', () => {
    const result = renderRoute('systemStatus');

    expect(result).not.toContain('ws.on(\'message\'');
    expect(result).not.toContain('dispatchMessage');
  });

  test('renders the route of a channel with several send operations and one receive operation', () => {
    expect(renderRoute('marketData')).toMatchSnapshot();
  });

  test('renders the route of a channel that only sends', () => {
    expect(renderRoute('systemStatus')).toMatchSnapshot();
  });

  test('renders the route of a channel that only receives', () => {
    expect(renderRoute('sandboxSimulator')).toMatchSnapshot();
  });

  test('renders the route of a channel with a parameter in its address', () => {
    expect(renderRoute('sandboxAccount')).toMatchSnapshot();
  });

  test('starts the route path with the pathname of the server', () => {
    expect(renderRoute('systemStatus', '/v2')).toMatchSnapshot();
  });

  test('renders one route for channels that share an address', async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    const endpoint = getServerEndpoints(parseResult.document.servers().get('production')).find((item) => item.channels.length > 1);

    const result = render(
      <Route
        pathname="/v2"
        address={endpoint.address}
        fileNames={endpoint.channels.map((channel) => getChannelFileName(channel))}
        sendOperations={endpoint.sendOperations}
        receiveOperations={endpoint.receiveOperations}
      />
    );

    expect(result).toMatchSnapshot();
  });
});
