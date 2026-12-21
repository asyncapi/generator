import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { SendOperationFunctions } from '../../src/index';

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, '../__fixtures__/asyncapi-v3.yml');

describe('Testing of SendOperationFunctions function', () => {
  let sendOperations;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    sendOperations = parseResult.document.operations().filterBySend();
  });

  test('render javascript module with one function for every send operation', () => {
    const result = render(
      <SendOperationFunctions language="javascript" sendOperations={sendOperations} />
    );
    for (const operation of sendOperations) {
      expect(result).toContain(`sendOperations.${operation.id()} = (message, socket, schemas) => validateAndSend('${operation.id()}', message, socket, schemas);`);
    }
    expect(result.trim()).toMatchSnapshot();
  });

  test('render javascript module that exports an empty object without send operations', () => {
    const result = render(<SendOperationFunctions language="javascript" sendOperations={[]} />);
    expect(result).not.toContain('sendOperations.');
    expect(result.trim()).toMatchSnapshot();
  });

  test('render the same javascript module when sendOperations is null or missing', () => {
    const empty = render(<SendOperationFunctions language="javascript" sendOperations={[]} />);
    expect(render(<SendOperationFunctions language="javascript" sendOperations={null} />)).toBe(empty);
    expect(render(<SendOperationFunctions language="javascript" />)).toBe(empty);
  });

  // No fixture: an operation id that is not a valid identifier in the shared fixture would end up in every other snapshot of this package.
  test('writes an operation id that is not a valid identifier in brackets and as a string', () => {
    const result = render(
      <SendOperationFunctions language="javascript" sendOperations={[{ id: () => 'send-balance' }]} />
    );
    expect(result).toContain('sendOperations[\'send-balance\'] = (message, socket, schemas) => validateAndSend(\'send-balance\', message, socket, schemas);');
  });

  test('throws for an operation without an id', () => {
    expect(() => render(<SendOperationFunctions language="javascript" sendOperations={[{ id: () => '' }]} />))
      .toThrow(/Invalid AsyncAPI operation/);
  });

  test('throws for unsupported language', () => {
    expect(() => render(<SendOperationFunctions language="python" sendOperations={sendOperations} />))
      .toThrow(/Unsupported language "python"\. Supported languages: javascript/);
  });

  test('throws when language is missing', () => {
    expect(() => render(<SendOperationFunctions sendOperations={sendOperations} />))
      .toThrow(/Language is required\. Supported languages:/);
  });
});
