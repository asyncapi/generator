import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { ExampleExchange } from '../../components/ExampleExchange';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/integration-test/__fixtures__/asyncapi-trading-server.yml');

describe('ExampleExchange component', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    channels = parseResult.document.channels();
  });

  /**
   * Renders the example entry of one channel of the fixture.
   *
   * @param {string} channelId - The id of the channel.
   * @param {string} [pathname] - The pathname of the server.
   * @returns {string} The rendered entry.
   */
  function renderExchange(channelId, pathname) {
    const channel = channels.get(channelId);
    return render(
      <ExampleExchange pathname={pathname} address={channel.address()} parameters={channel.parameters().all()} receiveOperations={channel.operations().filterByReceive()} />
    );
  }

  test('renders the example of every receive operation of the channel', () => {
    expect(renderExchange('orderEntry')).toMatchSnapshot();
  });

  test('renders a placeholder for a message without an example', () => {
    expect(renderExchange('sandboxSimulator')).toMatchSnapshot();
  });

  test('renders no message for a channel that only sends', () => {
    expect(renderExchange('systemStatus')).toMatchSnapshot();
  });

  test('starts the path with the pathname of the server and fills the parameter of the address', () => {
    expect(renderExchange('marketData', '/v2')).toMatchSnapshot();
  });

  test('percent-encodes the value that fills a parameter', () => {
    expect(renderExchange('sandboxAccount')).toMatchSnapshot();
  });
});
