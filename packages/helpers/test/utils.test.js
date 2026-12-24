const path = require('path');
const { Parser, fromFile } = require('@asyncapi/parser');
const { getClientName, getInfo, getTitle, toSnakeCase, toCamelCase, lowerFirst, upperFirst, toKebabCase, getChannelFileName, toSingleLine, toJSStringLiteral, toJSPropertyAccess, escapeCommentEnd } = require('@asyncapi/generator-helpers');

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

describe('toKebabCase', () => {
  it('should join the words of a title with dashes, in lower case', () => {
    expect(toKebabCase('WebSockets echo server')).toBe('web-sockets-echo-server');
  });

  it('should split camelCase and drop characters that are not letters or digits', () => {
    expect(toKebabCase('/chatRoom')).toBe('chat-room');
  });

  it('should convert snake_case with surrounding underscores', () => {
    expect(toKebabCase('__FOO_BAR__')).toBe('foo-bar');
  });

  it('should keep an acronym as one word', () => {
    expect(toKebabCase('Market Data Websocket API')).toBe('market-data-websocket-api');
  });

  it('should return empty string when input is empty', () => {
    expect(toKebabCase('')).toBe('');
  });
});

describe('getChannelFileName integration test with AsyncAPI', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    channels = parseResult.document.channels();
  });

  it('should return the id of the channel in kebab-case', () => {
    expect(getChannelFileName(channels.get('wsBindingNoQuery'))).toBe('ws-binding-no-query');
  });

  it('should keep a digit with the word before it', () => {
    expect(getChannelFileName(channels.get('marketDataV1'))).toBe('market-data-v1');
  });
});

describe('toSingleLine', () => {
  it('should replace every line feed with a space', () => {
    const actualResult = toSingleLine('first line\nsecond line\nthird line');
    const expectedResult = 'first line second line third line';
    expect(actualResult).toBe(expectedResult);
  });

  it('should replace CRLF and lone carriage return line breaks with a space', () => {
    const actualResult = toSingleLine('first line\r\nsecond line\rthird line');
    const expectedResult = 'first line second line third line';
    expect(actualResult).toBe(expectedResult);
  });

  it('should leave a string without line feeds unchanged', () => {
    const actualResult = toSingleLine('single line');
    const expectedResult = 'single line';
    expect(actualResult).toBe(expectedResult);
  });

  it('should return a missing or empty value unchanged', () => {
    expect(toSingleLine(undefined)).toBeUndefined();
    expect(toSingleLine(null)).toBeNull();
    expect(toSingleLine('')).toBe('');
  });
});

describe('toJSStringLiteral', () => {
  it('should put a plain text between single quotes', () => {
    expect(toJSStringLiteral('./services/chat-room')).toBe('\'./services/chat-room\'');
  });

  it('should keep double quotes and escape single quotes', () => {
    expect(toJSStringLiteral('it\'s {"a":1}')).toBe('\'it\\\'s {"a":1}\'');
  });

  it('should escape backslashes and line breaks', () => {
    expect(toJSStringLiteral('a\\b\nc')).toBe('\'a\\\\b\\nc\'');
  });
});

describe('toJSPropertyAccess', () => {
  it('should write a valid identifier after a dot', () => {
    expect(toJSPropertyAccess('placeOrder')).toBe('.placeOrder');
    expect(toJSPropertyAccess('_private$1')).toBe('._private$1');
  });

  it('should write a name that is not a valid identifier in brackets', () => {
    expect(toJSPropertyAccess('place-order')).toBe('[\'place-order\']');
    expect(toJSPropertyAccess('1st')).toBe('[\'1st\']');
    expect(toJSPropertyAccess('it\'s')).toBe('[\'it\\\'s\']');
  });
});

describe('escapeCommentEnd', () => {
  it('should put a backslash inside every end of a block comment', () => {
    expect(escapeCommentEnd('**/*.json and src/*/index.js')).toBe('**\\/*.json and src/*\\/index.js');
  });

  it('should leave a text without the end of a block comment unchanged', () => {
    expect(escapeCommentEnd('a / b * c /* d')).toBe('a / b * c /* d');
  });

  it('should write a value that is not a string as text', () => {
    expect(escapeCommentEnd(1)).toBe('1');
    expect(escapeCommentEnd(false)).toBe('false');
  });
});