import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { MessageRouter } from '../../src/index';

const parser = new Parser();
const asyncapi_websocket_query = path.resolve(__dirname, '../../../helpers/test/__fixtures__/asyncapi-websocket-query.yml');

describe('Testing of MessageRouter function', () => {
  let receiveOperations;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_websocket_query).parse();
    receiveOperations = parseResult.document.operations().filterByReceive();
  });

  test('render javascript module with the discriminators of every receive operation', () => {
    const result = render(<MessageRouter language="javascript" receiveOperations={receiveOperations} />);
    expect(result.trim()).toMatchSnapshot();
  });

  test('render javascript module without receive operations', () => {
    const result = render(<MessageRouter language="javascript" receiveOperations={[]} />);
    expect(result.trim()).toMatchSnapshot();
  });

  test('render the same javascript module when receiveOperations is null or missing', () => {
    const empty = render(<MessageRouter language="javascript" receiveOperations={[]} />);
    expect(render(<MessageRouter language="javascript" receiveOperations={null} />)).toBe(empty);
    expect(render(<MessageRouter language="javascript" />)).toBe(empty);
  });

  test('throws for an operation without an id', () => {
    expect(() => render(<MessageRouter language="javascript" receiveOperations={[{ id: () => '' }]} />))
      .toThrow(/Invalid AsyncAPI operation/);
  });

  test('throws for unsupported language', () => {
    expect(() => render(<MessageRouter language="python" receiveOperations={receiveOperations} />))
      .toThrow(/Unsupported language "python"\. Supported languages: javascript/);
  });

  test('throws when language is missing', () => {
    expect(() => render(<MessageRouter receiveOperations={receiveOperations} />))
      .toThrow(/Language is required\. Supported languages:/);
  });
});
