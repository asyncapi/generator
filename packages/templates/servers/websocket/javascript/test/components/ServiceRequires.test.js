import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { ServiceRequires } from '../../components/ServiceRequires';

const parser = new Parser();
const asyncapiFilePath = path.resolve(__dirname, '../../../test/integration-test/__fixtures__/asyncapi-trading-server.yml');

describe('ServiceRequires component', () => {
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    channels = parseResult.document.channels();
  });

  test('requires the handlers of every operation from the service file of each channel', () => {
    const result = render(<ServiceRequires channels={channels.all()} />);

    expect(result).toMatchSnapshot();
  });

  test('renders nothing without channels', () => {
    const result = render(<ServiceRequires channels={[]} />);

    expect(result).toMatchSnapshot();
  });
});
