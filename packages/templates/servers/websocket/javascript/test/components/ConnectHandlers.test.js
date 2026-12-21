import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { ConnectHandlers } from '../../components/ConnectHandlers';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/integration-test/__fixtures__/asyncapi-trading-server.yml');

describe('ConnectHandlers component', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    channels = parseResult.document.channels();
  });

  test('renders one connect handler for every send operation of the channel, which sends the example message of the operation', () => {
    const operations = channels.get('marketData').operations().filterBySend();
    const result = render(<ConnectHandlers operations={operations} />);

    expect(result).toMatchSnapshot();
  });

  test('writes an operation id that is not a valid identifier in brackets, keeps the end of a comment out of the summary, and sends nothing without an example', () => {
    const operations = channels.get('sandboxAccount').operations().filterBySend();
    const result = render(<ConnectHandlers operations={operations} />);

    expect(result).toMatchSnapshot();
  });

  test('renders nothing when the channel has no send operation', () => {
    const result = render(<ConnectHandlers operations={[]} />);

    expect(result).toMatchSnapshot();
  });
});
