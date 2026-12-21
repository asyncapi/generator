const path = require('path');
const { Parser, fromFile } = require('@asyncapi/parser');
const { getOperationMessages, getMessageExamples, getMessageExamplePayloads, getOperationIds } = require('@asyncapi/generator-helpers');

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, './__fixtures__/asyncapi-websocket-query.yml');
const MESSAGE_REQUIRED_ERROR = 'Message object must be provided.';

async function getOperationsFromParsedDoc() {
  const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
  const parsedAsyncAPIDocument = parseResult.document;
  return parsedAsyncAPIDocument.operations();
}

describe('getOperationMessages integration test with AsyncAPI', () => {
  let operations;

  beforeAll(async () => {
    operations = await getOperationsFromParsedDoc();
  });

  it('should return all messages of an operation when operation exists', () => {
    const operation = operations.get('multipleExamples');
    const expectedOperationMessages = operation.messages().all();
    const actualOperationMessages = getOperationMessages(operation);
    expect(actualOperationMessages).toStrictEqual(expectedOperationMessages);
  });

  it('should return null when no messages present in an operations', () => {
    const operation = operations.get('noMessage');
    const actualOperationMessages = getOperationMessages(operation);
    expect(actualOperationMessages).toBeNull();
  });

  it('should throw error when operation is null', () => {
    expect(() => getOperationMessages(null)).toThrow('Operation object must be provided.');
  });

  it('should throw error when operation is undefined', () => {
    expect(() => getOperationMessages(undefined)).toThrow('Operation object must be provided.');
  });
});

describe('getMessageExamples integration test with AsyncAPI', () => {
  let operations;

  beforeAll(async () => {
    operations = await getOperationsFromParsedDoc();
  });
  
  it('Should throw an error when message is null', () => {
    expect(() => getMessageExamples(null)).toThrow(MESSAGE_REQUIRED_ERROR);
  });

  it('Should return all messages examples of an operation when operation exists', () => {
    const operation = operations.get('multipleExamples');
    const messages = operation.messages().all();
    for (const message of messages) {
      const expectedMessageExamples = message.examples();
      const actualMessageExamples = getMessageExamples(message);
      expect(actualMessageExamples).toStrictEqual(expectedMessageExamples);
    }
  }
  );
  it('Should return null when no examples present for a message', () => {
    const operation = operations.get('noMessageExamples');
    const messages = operation.messages().all();
    for (const message of messages) {
      const actualMessageExamples = getMessageExamples(message);
      expect(actualMessageExamples).toBeNull();
    }
  });

  it('should throw error when message is undefined', () => {
    expect(() => getMessageExamples(undefined)).toThrow(MESSAGE_REQUIRED_ERROR);
  });
});

describe('getMessageExamplePayloads integration test with AsyncAPI', () => {
  let document;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    document = parseResult.document;
  });

  it('should return the payload of every example of the message, in document order', () => {
    const message = document.operations().get('multipleExamples').messages().all()[0];
    expect(getMessageExamplePayloads(message)).toStrictEqual(['test', false, 123]);
  });

  it('should return an empty array when the message has no examples', () => {
    const message = document.operations().get('noMessageExamples').messages().all()[0];
    expect(getMessageExamplePayloads(message)).toStrictEqual([]);
  });

  it('should leave out an example that has headers and no payload', () => {
    const message = document.components().messages().get('MessageWithHeadersOnlyExample');
    expect(message.examples().all()).toHaveLength(2);
    expect(getMessageExamplePayloads(message)).toStrictEqual(['test']);
  });

  it('should throw error when message is null', () => {
    expect(() => getMessageExamplePayloads(null)).toThrow(MESSAGE_REQUIRED_ERROR);
  });
});

describe('getOperationIds integration test with AsyncAPI', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    channels = parseResult.document.channels();
  });

  it('should return the ids of every send operation, then the ids of every receive operation', () => {
    // The fixture declares the send and receive operations of this channel in turns: send, receive, send, and so on.
    const sendOperationIds = ['noMessage', 'noSummaryOperations', 'noSummaryNoDescriptionOperations', 'mixedMessageExamples', 'operation_with_snake_case'];
    const receiveOperationIds = ['noMessageExamples', 'oneMessageExample', 'multipleExamples', 'PascalCaseOperation', 'receiveMarketUpdate'];
    const operationIds = getOperationIds(channels.get('marketDataV1'));
    expect(operationIds).toBe([...sendOperationIds, ...receiveOperationIds].join(', '));
  });

  it('should return an empty string when the channel has no operations', () => {
    const operationIds = getOperationIds(channels.get('emptyChannel'));
    expect(operationIds).toBe('');
  });
});

