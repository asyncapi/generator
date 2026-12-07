import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { getChannelFileName } from '@asyncapi/generator-helpers';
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
      <Route pathname={pathname} address={channel.address()} fileName={getChannelFileName(channel)} sendOperations={operations.filterBySend()} receiveOperations={operations.filterByReceive()} />
    );
  }

  test('renders the route of a channel with one send operation and several receive operations', () => {
    expect(renderRoute('orderEntry')).toMatchSnapshot();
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

  test('calls a handler whose operation id is not a valid identifier in brackets', () => {
    expect(renderRoute('sandboxAccount')).toMatchSnapshot();
  });

  test('starts the route path with the pathname of the server', () => {
    expect(renderRoute('systemStatus', '/v2')).toMatchSnapshot();
  });
});
