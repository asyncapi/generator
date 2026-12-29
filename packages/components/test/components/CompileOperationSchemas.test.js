import { render } from '@asyncapi/generator-react-sdk';
import { CompileOperationSchemas } from '../../src/index';

const yamlDocument = 'asyncapi: 3.0.0\ninfo:\n  title: Chat\n  version: 1.0.0\n';
const jsonDocument = '{"asyncapi":"3.0.0","info":{"title":"Chat","version":"1.0.0"}}';

describe('Testing of CompileOperationSchemas function', () => {
  test('render javascript module that reads asyncapi.yaml next to it for a YAML document', () => {
    const result = render(
      <CompileOperationSchemas language="javascript" originalAsyncAPI={yamlDocument} />
    );
    expect(result.trim()).toMatchSnapshot();
  });

  test('render javascript module that reads asyncapi.json for a JSON document', () => {
    const result = render(
      <CompileOperationSchemas language="javascript" originalAsyncAPI={jsonDocument} />
    );
    expect(result).toContain('path.resolve(__dirname, \'./asyncapi.json\')');
    expect(result.trim()).toMatchSnapshot();
  });

  test('render javascript module that reads the AsyncAPI file from asyncapiFileDir', () => {
    const result = render(
      <CompileOperationSchemas language="javascript" originalAsyncAPI={yamlDocument} asyncapiFileDir="../../docs" />
    );
    expect(result).toContain('path.resolve(__dirname, \'../../docs/asyncapi.yaml\')');
    expect(result.trim()).toMatchSnapshot();
  });

  test('escapes a quote and a backslash in asyncapiFileDir', () => {
    const result = render(
      <CompileOperationSchemas language="javascript" originalAsyncAPI={yamlDocument} asyncapiFileDir={'it\'s\\here'} />
    );
    expect(result).toContain('path.resolve(__dirname, \'it\\\'s\\\\here/asyncapi.yaml\')');
  });

  test('render javascript module without undefined when only the required props are passed', () => {
    const result = render(
      <CompileOperationSchemas language="javascript" originalAsyncAPI={yamlDocument} />
    );
    expect(result).not.toContain('undefined/');
    expect(result).toContain('path.resolve(__dirname, \'./asyncapi.yaml\')');
  });

  test('throws for unsupported language', () => {
    expect(() => render(<CompileOperationSchemas language="python" originalAsyncAPI={yamlDocument} />))
      .toThrow(/Unsupported language "python"\. Supported languages: javascript/);
  });

  test('throws for a language name inherited from Object.prototype', () => {
    expect(() => render(<CompileOperationSchemas language="constructor" originalAsyncAPI={yamlDocument} />))
      .toThrow(/Unsupported language "constructor"\. Supported languages:/);
  });

  test('throws when language is missing', () => {
    expect(() => render(<CompileOperationSchemas originalAsyncAPI={yamlDocument} />))
      .toThrow(/Language is required\. Supported languages:/);
  });
});
