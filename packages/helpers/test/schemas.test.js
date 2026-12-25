const path = require('path');
const { Parser, fromFile } = require('@asyncapi/parser');
const { getJSDocParam, getJSDocType } = require('@asyncapi/generator-helpers');

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, './__fixtures__/asyncapi-websocket-query.yml');
const HEADERS_SCOPE = 'options.message.headers';
const PAYLOAD_SCOPE = 'options.message.payload';

describe('getJSDocParam integration test with AsyncAPI', () => {
  let headers, payload;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    const message = parseResult.document.components().messages().get('MessageWithDocumentedProperties');
    headers = message.headers().properties();
    payload = message.payload().properties();
  });

  it('should document a property with its type and description', () => {
    const line = getJSDocParam(headers.correlationId, 'correlationId', HEADERS_SCOPE);
    expect(line).toBe(' * @param {string} options.message.headers.correlationId - Identifies the message this one answers.');
  });

  it('should use the property name alone when no scope name is given', () => {
    const line = getJSDocParam(payload.text, 'text');
    expect(line).toBe(' * @param {string} text - The text of the message.');
  });

  it('should put the default value of a string property in quotes', () => {
    const line = getJSDocParam(payload.room, 'room', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {string} [options.message.payload.room=\'general\']');
  });

  it('should print the default value of a property that is not a string as it is, and put the description on one line', () => {
    const line = getJSDocParam(payload.priority, 'priority', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {number} [options.message.payload.priority=1] - How urgent the message is. A higher number is more urgent.');
  });

  it('should keep a default value that is false', () => {
    const line = getJSDocParam(payload.silent, 'silent', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {boolean} [options.message.payload.silent=false]');
  });

  it('should fall back to the string type when the property has no type', () => {
    const line = getJSDocParam(payload.metadata, 'metadata', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {string} options.message.payload.metadata - Free-form data the client attaches.');
  });

  it('should document an object property without its description, followed by one line for each of its properties', () => {
    const lines = getJSDocParam(payload.sender, 'sender', PAYLOAD_SCOPE);
    expect(lines).toBe([
      ' * @param {object} options.message.payload.sender',
      ' * @param {number} options.message.payload.sender.id',
      ' * @param {string} options.message.payload.sender.name - The display name of the user.'
    ].join('\n'));
  });

  it('should end the line of an object property without properties with a line feed', () => {
    const line = getJSDocParam(payload.attachments, 'attachments', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {object} options.message.payload.attachments\n');
  });

  it('should put a backslash inside the end of a block comment in a description', () => {
    const line = getJSDocParam(payload.filter, 'filter', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {string} options.message.payload.filter - The files to attach, as a pattern such as **\\/*.json.');
  });

  it('should document a property that repeats a schema it is inside of without its properties', () => {
    const lines = getJSDocParam(payload.thread, 'thread', PAYLOAD_SCOPE);
    expect(lines).toBe([
      ' * @param {object} options.message.payload.thread',
      ' * @param {string} options.message.payload.thread.title',
      ' * @param {object} options.message.payload.thread.parent'
    ].join('\n'));
  });

  it('should put a default value that is an empty string in quotes', () => {
    const line = getJSDocParam(payload.nickname, 'nickname', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {string} [options.message.payload.nickname=\'\']');
  });

  it('should separate the types of a property that has several with a vertical bar', () => {
    const line = getJSDocParam(payload.replyTo, 'replyTo', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {string|null} options.message.payload.replyTo - The identifier of the message this one answers, or null for a new conversation.');
  });

  it('should put the default value of a property that is a string or another type in quotes', () => {
    const line = getJSDocParam(payload.language, 'language', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {string|null} [options.message.payload.language=\'en\']');
  });

  it('should document the integer type as number when the property has several types', () => {
    const line = getJSDocParam(payload.ttl, 'ttl', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {number|null} options.message.payload.ttl');
  });

  it('should document the properties of a property that is an object or another type', () => {
    const lines = getJSDocParam(payload.location, 'location', PAYLOAD_SCOPE);
    expect(lines).toBe([
      ' * @param {object|null} options.message.payload.location',
      ' * @param {string} options.message.payload.location.city'
    ].join('\n'));
  });

  it('should write a default value that is an array as JSON', () => {
    const line = getJSDocParam(payload.tags, 'tags', PAYLOAD_SCOPE);
    expect(line).toBe(' * @param {array} [options.message.payload.tags=["news","urgent"]]');
  });

  it('should write a default value that is an object as JSON', () => {
    const lines = getJSDocParam(payload.preferences, 'preferences', PAYLOAD_SCOPE);
    expect(lines).toBe([
      ' * @param {object} [options.message.payload.preferences={"pinned":true}]',
      ' * @param {boolean} options.message.payload.preferences.pinned'
    ].join('\n'));
  });
});

describe('getJSDocType integration test with AsyncAPI', () => {
  let payloadSchema, payload;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    const message = parseResult.document.components().messages().get('MessageWithDocumentedProperties');
    payloadSchema = message.payload();
    payload = payloadSchema.properties();
  });

  it('should return the type of the schema', () => {
    expect(getJSDocType(payloadSchema)).toBe('object');
  });

  it('should return number for the integer type', () => {
    expect(getJSDocType(payload.priority)).toBe('number');
  });

  it('should separate several types with a vertical bar', () => {
    expect(getJSDocType(payload.replyTo)).toBe('string|null');
  });

  it('should return a type once when several types of the schema are the same type in JSDoc', () => {
    expect(getJSDocType(payload.size)).toBe('number');
  });

  it('should return the type for any value when the schema has no type', () => {
    expect(getJSDocType(payload.metadata)).toBe('*');
  });

  it('should return the given fallback type when the schema has no type', () => {
    expect(getJSDocType(payload.metadata, 'string')).toBe('string');
  });

  it('should return the fallback type when there is no schema', () => {
    expect(getJSDocType(undefined)).toBe('*');
  });
});
