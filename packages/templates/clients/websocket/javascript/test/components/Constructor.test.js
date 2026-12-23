import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { getServerChannels } from '@asyncapi/generator-helpers';
import { Constructor } from '../../components/Constructor';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/__fixtures__/asyncapi-websocket-components.yml');

describe('Testing of Constructor component', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    channels = getServerChannels(parseResult.document.servers().get('testServer'));
  });

  test('renders the address of every channel of the server, by channel name', () => {
    const result = render(<Constructor serverUrl="wss://test.example.com/ws" channels={channels} />);

    expect(result).toContain('this.url = url || "wss://test.example.com/ws";');
    expect(result).toContain('[\'testChannel\', \'/test\'],');
    expect(result).toContain('[\'tickerChannel\', \'/ticker/{symbol}\'],');
    expect(result.trim()).toMatchSnapshot();
  });

  // No fixture: the fixture of the WebSocket clients has no channel whose name or address has a quote in it,
  // and the name of such a channel would end up in the snapshots of every client.
  test('writes a channel name and an address with a quote in them as strings', () => {
    const channel = { id: () => 'user\'s room', address: () => '/rooms/it\'s' };
    const result = render(<Constructor serverUrl="wss://test.example.com/ws" channels={[channel]} />);

    expect(result).toContain(String.raw`['user\'s room', '/rooms/it\'s'],`);
  });

  test('renders an empty map when the server has no channels', () => {
    expect(render(<Constructor serverUrl="wss://test.example.com/ws" channels={[]} />)).toContain('this.channelAddresses = new Map();');
    expect(render(<Constructor serverUrl="wss://test.example.com/ws" />)).toContain('this.channelAddresses = new Map();');
  });
});
