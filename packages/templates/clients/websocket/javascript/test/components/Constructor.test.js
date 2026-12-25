import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { getServerEndpoints } from '@asyncapi/generator-helpers';
import { Constructor } from '../../components/Constructor';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/__fixtures__/asyncapi-websocket-components.yml');

describe('Testing of Constructor component', () => {
  let endpoints;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    endpoints = getServerEndpoints(parseResult.document.servers().get('testServer'));
  });

  test('renders the address and the operation ids of every channel of the server, by channel name', () => {
    const result = render(<Constructor serverUrl="wss://test.example.com/ws" endpoints={endpoints} />);

    expect(result).toContain('this.url = url || "wss://test.example.com/ws";');
    expect(result).toContain('this.channels = new Map([');
    expect(result).toContain('address: \'/test\'');
    expect(result).toContain('sendOperationIds:');
    expect(result).toContain('receiveOperationIds:');
    expect(result.trim()).toMatchSnapshot();
  });

  // No fixture: the fixture of the WebSocket clients has no two channels with the same address.
  test('gives channels that share an address the operation ids of all of them', () => {
    const endpoint = {
      address: '/rooms',
      channels: [{ id: () => 'chat' }, { id: () => 'presence' }],
      sendOperations: [{ id: () => 'sendChat' }, { id: () => 'sendPresence' }],
      receiveOperations: [{ id: () => 'receiveChat' }]
    };
    const result = render(<Constructor serverUrl="wss://test.example.com/ws" endpoints={[endpoint]} />);

    for (const channelId of ['chat', 'presence']) {
      expect(result).toContain([
        `['${channelId}', {`,
        '        address: \'/rooms\',',
        '        sendOperationIds: [\'sendChat\', \'sendPresence\'],',
        '        receiveOperationIds: [\'receiveChat\'],',
        '      }],'
      ].join('\n'));
    }
  });

  // No fixture: the fixture of the WebSocket clients has no name or address with a quote in it,
  // and such a channel would end up in the snapshots of every client.
  test('writes a channel name, an address and operation ids with a quote in them as strings', () => {
    const endpoint = {
      address: '/rooms/it\'s',
      channels: [{ id: () => 'user\'s room' }],
      sendOperations: [{ id: () => 'send\'s' }],
      receiveOperations: [{ id: () => 'receive\'s' }]
    };
    const result = render(<Constructor serverUrl="wss://test.example.com/ws" endpoints={[endpoint]} />);

    expect(result).toContain(String.raw`['user\'s room', {`);
    expect(result).toContain(String.raw`address: '/rooms/it\'s',`);
    expect(result).toContain(String.raw`sendOperationIds: ['send\'s'],`);
    expect(result).toContain(String.raw`receiveOperationIds: ['receive\'s'],`);
  });

  test('renders an empty map when the server has no channels', () => {
    expect(render(<Constructor serverUrl="wss://test.example.com/ws" endpoints={[]} />)).toContain('this.channels = new Map();');
    expect(render(<Constructor serverUrl="wss://test.example.com/ws" />)).toContain('this.channels = new Map();');
  });
});
