import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { MessageHandlers } from '../../components/MessageHandlers';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/integration-test/__fixtures__/asyncapi-trading-server.yml');

describe('MessageHandlers component', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    channels = parseResult.document.channels();
  });

  test('renders one message handler for every receive operation of the channel', () => {
    const operations = channels.get('orderEntry').operations().filterByReceive();
    const result = render(<MessageHandlers operations={operations} />);

    expect(result).toMatchSnapshot();
  });

  test('writes an operation id that is not a valid identifier in brackets, and keeps the end of a comment out of the summary', () => {
    const operations = channels.get('sandboxAccount').operations().filterByReceive();
    const result = render(<MessageHandlers operations={operations} />);

    expect(result).toMatchSnapshot();
  });

  test('renders nothing when the channel has no receive operation', () => {
    const result = render(<MessageHandlers operations={[]} />);

    expect(result).toMatchSnapshot();
  });
});
