import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { Main } from '../../components/Main';

const parser = new Parser();
const fixtures = path.resolve(__dirname, '../../../test/__fixtures__');
const connectsToClientUrl = 'await testClient.connect();';

describe('Testing of Main component', () => {
  let channels;
  let rootChannel;

  const renderMain = (channel) => render(
    <Main clientName="TestClient" instanceName="testClient" sendOps={[]} receiveOps={[]} channel={channel} />
  );

  beforeAll(async () => {
    const components = await fromFile(parser, path.join(fixtures, 'asyncapi-websocket-components.yml')).parse();
    channels = components.document.channels();
    const hoppscotch = await fromFile(parser, path.join(fixtures, 'asyncapi-hoppscotch-client.yml')).parse();
    rootChannel = hoppscotch.document.channels().get('echo');
  });

  test('connects to the channel by its name when the channel is not at /', () => {
    expect(renderMain(channels.get('testChannel'))).toContain('await testClient.connect(\'testChannel\');');
  });

  test('connects with a value for every parameter in the address of the channel', () => {
    expect(renderMain(channels.get('tickerChannel'))).toContain('await testClient.connect(\'tickerChannel\', { symbol: \'btcusd\' });');
  });

  // No fixture: the one parameter in the fixture of the WebSocket clients has a default,
  // and a parameter for each of the other cases would add three channels to the fixture every client shares.
  test.each([
    ['its first example', { default: () => undefined, examples: () => ['lobby', 'hall'], enum: () => ['a', 'b'] }, 'lobby'],
    ['its first allowed value', { default: () => undefined, examples: () => undefined, enum: () => ['a', 'b'] }, 'a'],
    ['its own name', { default: () => undefined, examples: () => undefined, enum: () => undefined }, 'room-id'],
  ])('connects with %s as the value of a parameter without a default', (_, schema, value) => {
    const parameter = { id: () => 'room-id', schema: () => schema };
    const channel = { id: () => 'rooms', address: () => '/rooms/{room-id}', parameters: () => ({ all: () => [parameter] }) };

    expect(renderMain(channel)).toContain(`await testClient.connect('rooms', { 'room-id': '${value}' });`);
  });

  test('connects to the URL of the client when the channel is at /', () => {
    expect(renderMain(rootChannel)).toContain(connectsToClientUrl);
  });

  test('connects to the URL of the client when there is no channel', () => {
    expect(renderMain(undefined)).toContain(connectsToClientUrl);
  });

  test('a receive-only example stays connected after connect', () => {
    const result = render(<Main clientName="TestClient" instanceName="testClient" sendOps={[]} receiveOps={[{ id: () => 'receivePing' }]} channel={undefined} />);
    expect(result).toContain(connectsToClientUrl);
    expect(result).not.toMatch(/finally \{\s*await testClient.close\(\);/);
  });

  test('closes the connection after the messages are sent', () => {
    const sendOps = channels.get('testChannel').operations().filterBySend();
    const result = render(<Main clientName="TestClient" instanceName="testClient" sendOps={sendOps} receiveOps={[]} channel={channels.get('testChannel')} />);
    expect(sendOps.length).toBeGreaterThan(0);
    expect(result).toMatch(/finally \{\s*await testClient.close\(\);/);
  });
});
