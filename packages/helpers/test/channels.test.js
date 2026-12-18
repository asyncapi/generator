const path = require('path');
const { Parser, fromFile } = require('@asyncapi/parser');
const { getChannelFileName } = require('@asyncapi/generator-helpers');

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, './__fixtures__/asyncapi-websocket-query.yml');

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
