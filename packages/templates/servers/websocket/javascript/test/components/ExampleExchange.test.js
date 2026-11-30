import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { ExampleExchange } from '../../components/ExampleExchange';

const parser = new Parser();
const fixturesPath = path.resolve(__dirname, '../../../../../clients/websocket/test/__fixtures__');
const asyncapiFilePath = path.join(fixturesPath, 'asyncapi-websocket-components.yml');
const asyncapiWithExamplesFilePath = path.join(fixturesPath, 'asyncapi-hoppscotch-server.yml');

describe('ExampleExchange component', () => {
  let receiveOperations;
  let receiveOperationsWithExamples;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    receiveOperations = parseResult.document.channels().get('testChannel').operations().filterByReceive();

    const parseResultWithExamples = await fromFile(parser, asyncapiWithExamplesFilePath).parse();
    receiveOperationsWithExamples = parseResultWithExamples.document.channels().get('echo').operations().filterByReceive();
  });

  test('sends one message for every receive operation of the channel', () => {
    const result = render(<ExampleExchange address="/test" receiveOperations={receiveOperations} />);

    // The messages of the fixture have no examples, so each message is a placeholder that names its operation.
    expect(result).toBe('  "/test": ["TODO: replace with a message for receiveMessage", "TODO: replace with a message for receiveNotification"],\n');
  });

  test('sends the payload of the first example of the message', () => {
    const result = render(<ExampleExchange address="/test" receiveOperations={receiveOperationsWithExamples} />);

    expect(result).toBe('  "/test": ["test"],\n');
  });

  test('sends a placeholder when the first example has no payload', () => {
    // No websocket fixture has an example with only headers, and the shared fixtures are not extended for
    // this one branch, so the operation is a stand-in with the few Parser methods the component calls.
    const example = { payload: () => undefined };
    const message = { examples: () => ({ isEmpty: () => false, all: () => [example] }) };
    const operation = { id: () => 'receiveHeaders', messages: () => ({ isEmpty: () => false, all: () => [message] }) };

    const result = render(<ExampleExchange address="/test" receiveOperations={[operation]} />);

    expect(result).toBe('  "/test": ["TODO: replace with a message for receiveHeaders"],\n');
  });

  test('sends nothing when the channel has no receive operation', () => {
    const result = render(<ExampleExchange address="/test" receiveOperations={[]} />);

    expect(result).toBe('  "/test": [],\n');
  });

  test('adds a leading slash to an address that has none', () => {
    const result = render(<ExampleExchange address="chatRoom" receiveOperations={[]} />);

    expect(result).toBe('  "/chatRoom": [],\n');
  });

  test('starts the path with the pathname of the server', () => {
    const result = render(<ExampleExchange pathname="/ws" address="/test" receiveOperations={[]} />);

    expect(result).toBe('  "/ws/test": [],\n');
  });

  test('escapes a quote in the address', () => {
    const result = render(<ExampleExchange address={'/it\'s "here"'} receiveOperations={[]} />);

    expect(result).toBe('  "/it\'s \\"here\\"": [],\n');
  });
});
