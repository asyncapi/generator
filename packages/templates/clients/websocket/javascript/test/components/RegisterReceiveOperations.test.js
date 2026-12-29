import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { RegisterReceiveOperations } from '../../components/RegisterReceiveOperations';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/__fixtures__/asyncapi-websocket-components.yml');

describe('Testing of RegisterReceiveOperations component', () => {
  let receiveOperations;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    receiveOperations = parseResult.document.operations().filterByReceive();
  });

  test('renders one method that registers a handler for every receive operation', () => {
    const result = render(<RegisterReceiveOperations receiveOperations={receiveOperations} />);

    expect(result).toContain('registerReceiveMessageHandler(handler) {');
    expect(result).toContain('this.receiveOperationHandlers.set(\'receiveMessage\', handler);');
    expect(result).toContain('registerReceiveNotificationHandler(handler) {');
    expect(result).toContain('this.receiveOperationHandlers.set(\'receiveNotification\', handler);');
    expect(result.trim()).toMatchSnapshot();
  });

  // No fixture: the fixture of the WebSocket clients has no operation id that is not a valid identifier,
  // and one more receive operation in it would end up in the snapshots of every client.
  test('names the method of an operation id that is not a valid identifier in camel case', () => {
    const result = render(<RegisterReceiveOperations receiveOperations={[{ id: () => 'reset-funds' }]} />);

    expect(result).toContain('registerResetFundsHandler(handler) {');
    expect(result).toContain('this.receiveOperationHandlers.set(\'reset-funds\', handler);');
  });

  test('renders nothing when receive operations is empty', () => {
    expect(render(<RegisterReceiveOperations receiveOperations={[]} />).trim()).toBe('');
  });

  test('renders nothing when receive operations is null or missing', () => {
    expect(render(<RegisterReceiveOperations receiveOperations={null} />).trim()).toBe('');
    expect(render(<RegisterReceiveOperations />).trim()).toBe('');
  });
});
