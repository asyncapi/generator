const path = require('path');
const { Parser, fromFile } = require('@asyncapi/parser');
const { getClientName, validateVariableLang, getInfo, getTitle, toSnakeCase, toCamelCase, lowerFirst, upperFirst } = require('@asyncapi/generator-helpers');

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, './__fixtures__/asyncapi-websocket-query.yml');

describe('getClientName integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should generate correct client name for the provided AsyncAPI info object without appendClientSuffix', () => {
    const appendClientSuffix = false;
    const customClientName = '';

    const clientName = getClientName(parsedAsyncAPIDocument, appendClientSuffix, customClientName);

    // Example assertion: Check if the name is formatted correctly
    expect(clientName).toBe('GeminiMarketDataWebsocketAPI');
  });

  it('should generate correct client name for the provided AsyncAPI info object with appendClientSuffix', () => {
    const appendClientSuffix = true;
    const customClientName = '';

    const clientName = getClientName(parsedAsyncAPIDocument, appendClientSuffix, customClientName);

    // Example assertion: Check if the name is formatted correctly
    expect(clientName).toBe('GeminiMarketDataWebsocketAPIClient');
  });

  it('should return customClientName', () => {
    const appendClientSuffix = false;
    const customClientName = 'GeminiClient';

    const clientName = getClientName(parsedAsyncAPIDocument, appendClientSuffix, customClientName);

    // Example assertion: Check if the name is formatted correctly
    expect(clientName).toBe(customClientName);
  });
});

describe('getInfo integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should return the exact info object when exists', () => {
    const expectedInfo = parsedAsyncAPIDocument.info();
    const actualInfo = getInfo(parsedAsyncAPIDocument);
    expect(actualInfo).toStrictEqual(expectedInfo);
  });

  it('should throw error when info method returns empty value', () => {
    const invalidAsyncAPIDocument = { info: () => {} };
    expect(() => getInfo(invalidAsyncAPIDocument)).toThrowError(
      'AsyncAPI document info object cannot be empty.'
    );
  });

  it('should throw error when info method is missing', () => {
    const invalidAsyncAPIDocument = {};
    expect(() => getInfo(invalidAsyncAPIDocument)).toThrowError(
      'Provided AsyncAPI document doesn\'t contain Info object.'
    );
  });

  it('should throw error when AsyncAPI document is missing', () => {
    expect(() => {
      getInfo(null);
    }).toThrow('Make sure you pass AsyncAPI document as an argument.');
  });
});

describe('getTitle integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should return the exact title parameter when exists', () => {
    const info = parsedAsyncAPIDocument.info();
    const expectedTitle = info.title();
    const actualTitle = getTitle(parsedAsyncAPIDocument);
    expect(actualTitle).toStrictEqual(expectedTitle);
  });

  it('should throw error when title function does not exist', () => {
    const asyncAPIDocWithoutTitle = {
      info: () => ({
        // info object without title method
      })
    };
    expect(() => {
      getTitle(asyncAPIDocWithoutTitle);
    }).toThrow('Provided AsyncAPI document info field doesn\'t contain title.');
  });

  it('should throw error when title is an empty string', () => {
    const asyncAPIDocWithEmptyTitle = {
      info: () => ({
        title: () => ''
      })
    };

    expect(() => {
      getTitle(asyncAPIDocWithEmptyTitle);
    }).toThrow('AsyncAPI document title cannot be an empty string.');
  });
});

describe('toSnakeCase integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument, operations;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
    operations = parsedAsyncAPIDocument.operations();
  });

  it('should convert PascalCase operation names to snake_case format', () => {
    const operation = operations.get('PascalCaseOperation');
    const actualOperationId = toSnakeCase(operation.id());
    const expectedOperationId = 'pascal_case_operation';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should leave already snake_case operation names unchanged', () => {
    const operation = operations.get('operation_with_snake_case');
    const actualOperationId = toSnakeCase(operation.id());
    const expectedOperationId = 'operation_with_snake_case';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should convert camelCase operation names to snake_case format', () => {
    const operation = operations.get('noSummaryNoDescriptionOperations');
    const actualOperationId = toSnakeCase(operation.id());
    const expectedOperationId = 'no_summary_no_description_operations';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should return empty string', () => {
    const actualOperationId = toSnakeCase('');
    const expectedOperationId = '';
    expect(actualOperationId).toBe(expectedOperationId);
  });
});

describe('toCamelCase integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument, ops;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
    ops = parsedAsyncAPIDocument.operations();
  });

  it('should convert snake_case operation names to camelCase format', () => {
    const operation = ops.get('operation_with_snake_case');
    const actualOperationId = toCamelCase(operation.id());
    const expectedOperationId = 'operationWithSnakeCase';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should leave already camelCase operation names unchanged', () => {
    const operation = ops.get('noSummaryNoDescriptionOperations');
    const actualOperationId = toCamelCase(operation.id());
    const expectedOperationId = 'noSummaryNoDescriptionOperations';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should convert PascalCase operation names to camelCase format', () => {
    const operation = ops.get('PascalCaseOperation');
    const actualOperationId = toCamelCase(operation.id());
    const expectedOperationId = 'pascalCaseOperation';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should return empty string when operation ID is empty', () => {
    const actualOperationId = toCamelCase('');
    const expectedOperationId = '';
    expect(actualOperationId).toBe(expectedOperationId);
  });
});

describe('lowerFirst', () => {
  let parsedAsyncAPIDocument, operations;

  beforeAll(async () => {
    const parseRes = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseRes.document;
    operations = parsedAsyncAPIDocument.operations();
  });

  it('should convert PascalCase operation names to lowerFirst format', () => {
    const operation = operations.get('PascalCaseOperation');
    const actualOperationId = lowerFirst(operation.id());
    const expectedOperationId = 'pascalCaseOperation';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should convert first letter to lowercase for PascalCase strings', () => {
    const actualResult = lowerFirst('HelloWorld');
    const expectedResult = 'helloWorld';
    expect(actualResult).toBe(expectedResult);
  });

  it('should return empty string when input is empty', () => {
    const actualResult = lowerFirst('A');
    const expectedResult = 'a';
    expect(actualResult).toBe(expectedResult);
  });
});

describe('upperFirst', () => {
  let parsedAsyncAPIDocument, operations;

  beforeAll(async () => {
    const parsedResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parsedResult.document;
    operations = parsedAsyncAPIDocument.operations();
  });

  it('should convert camelCase operation names to PascalCase format', () => {
    const operation = operations.get('noSummaryNoDescriptionOperations');
    const actualOperationId = upperFirst(operation.id());
    const expectedOperationId = 'NoSummaryNoDescriptionOperations';
    expect(actualOperationId).toBe(expectedOperationId);
  });

  it('should convert first letter to uppercase for camelCase strings', () => {
    const actualResult = upperFirst('helloWorld');
    const expectedResult = 'HelloWorld';
    expect(actualResult).toBe(expectedResult);
  });

  it('should handle single character strings', () => {
    const actualResult = upperFirst('a');
    const expectedResult = 'A';
    expect(actualResult).toBe(expectedResult);
  });
});

describe('validateVariableLang', () => {
  it.each([
    ['MyClient', 'javascript', true],
    ['$Client_1', 'javascript', true],
    ['MyClient', 'typescript', true],
    ['my_client_1', 'python', true],
    ['print', 'python', true],
    ['a\u00B7b', 'python', true],
    ['MyClient', 'java', true],
    ['$MyClient', 'java', true],
    ['MyClient', 'dart', true],
    ['$MyClient', 'dart', true],
  ])('should return true for valid identifier %s in %s', (name, lang, expected) => {
    expect(validateVariableLang(name, lang)).toBe(expected);
  });

  it.each([
    ['123Service', 'javascript'],
    ['my-service-api', 'javascript'],
    ['my.service', 'javascript'],
    ['class', 'javascript'],
    ['let', 'javascript'],
    ['interface', 'typescript'],
    ['yield', 'javascript'],
    ['eval', 'javascript'],
    ['arguments', 'typescript'],
    ['await', 'typescript'],
    ['123Service', 'python'],
    ['$Client', 'python'],
    ['def', 'python'],
    ['None', 'python'],
    ['a\u037Ab', 'python'],
    ['123Service', 'java'],
    ['Foo/*x*/', 'java'],
    ['_', 'java'],
    ['implements', 'java'],
    ['123Service', 'dart'],
    ['rethrow', 'dart'],
    ['', 'javascript'],
    [null, 'javascript'],
  ])('should return false for invalid or reserved identifier %s in %s', (name, lang) => {
    expect(validateVariableLang(name, lang)).toBe(false);
  });

  it('should throw an error for unsupported language', () => {
    expect(() => validateVariableLang('MyClient', 'rust')).toThrow('Unsupported language: rust');
  });
});

describe('getClientName identifier sanitization across languages', () => {
  const parseDocWithTitle = async (title) => {
    const spec = `asyncapi: 3.0.0\ninfo:\n  title: ${JSON.stringify(title)}\n  version: 1.0.0\n`;
    const { document } = await parser.parse(spec);
    return document;
  };

  it.each([
    ['my-service-api', false, 'javascript', 'MyServiceApi'],
    ['my.dot.service', true, 'java', 'MyDotServiceClient'],
    ['123 Service', false, 'dart', 'Client123Service'],
    ['123 Service', true, 'python', 'Client123ServiceClient'],
    ['class', false, 'javascript', 'Class'],
    ['---', false, 'javascript', 'Client'],
    ['my$service', false, 'python', 'MyService'],
    ['my$service', false, 'javascript', 'My$service'],
    ['_leadingUnderscore', false, 'dart', 'Client_leadingUnderscore'],
    ['_', false, 'java', 'Client_'],
    ['a\u037Ab', false, 'python', 'AB'],
  ])('should sanitize title %s (suffix=%s, lang=%s) to %s', async (title, appendSuffix, lang, expected) => {
    const doc = await parseDocWithTitle(title);
    expect(getClientName(doc, appendSuffix, '', lang)).toBe(expected);
  });

  it('should sanitize invalid customClientName', async () => {
    const doc = await parseDocWithTitle('Valid Title');
    expect(getClientName(doc, false, '123-custom-client', 'java')).toBe('Client123CustomClient');
  });

  it('should preserve exact casing when customClientName is already valid', async () => {
    const doc = await parseDocWithTitle('Valid Title');
    expect(getClientName(doc, false, 'myCustomClient', 'javascript')).toBe('myCustomClient');
  });

  it('should preserve non-ASCII Unicode letters and strip non-decimal numbers in toSnakeCase', () => {
    expect(toSnakeCase('Αβγ')).toBe('αβγ');
    expect(toSnakeCase('Café')).toBe('café');
    expect(toSnakeCase('send²')).toBe('send_');
  });
});
