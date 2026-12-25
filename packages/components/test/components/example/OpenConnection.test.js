import { render } from '@asyncapi/generator-react-sdk';
import { OpenConnection } from '../../../src/index';

describe('Testing of OpenConnection function', () => {
  const languages = ['javascript', 'python', 'dart'];

  it.each(languages)('render %s example connect line', (language) => {
    const result = render(
      <OpenConnection language={language} instanceName="echoClient" />
    );
    const actual = result.trim();
    expect(actual).toMatchSnapshot();
  });

  test('javascript connects to a channel by its name', () => {
    const result = render(
      <OpenConnection language="javascript" instanceName="echoClient" channel="testChannel" />
    );

    expect(result.trim()).toBe('await echoClient.connect(\'testChannel\');');
  });

  test('javascript connects to a channel with the values of the parameters in its address', () => {
    const result = render(
      <OpenConnection language="javascript" instanceName="echoClient" channel="user's room" parameters={{ symbol: 'btcusd', 'room-id': 'it\'s' }} />
    );

    expect(result.trim()).toBe(String.raw`await echoClient.connect('user\'s room', { symbol: 'btcusd', 'room-id': 'it\'s' });`);
  });

  test('javascript connects without arguments when the parameters have no channel', () => {
    const result = render(
      <OpenConnection language="javascript" instanceName="echoClient" parameters={{ symbol: 'btcusd' }} />
    );

    expect(result.trim()).toBe('await echoClient.connect();');
  });

  it.each(['python', 'dart'])('%s connect line takes no channel', (language) => {
    const withChannel = render(
      <OpenConnection language={language} instanceName="echoClient" channel="testChannel" parameters={{ symbol: 'btcusd' }} />
    );
    const withoutChannel = render(
      <OpenConnection language={language} instanceName="echoClient" />
    );

    expect(withChannel).toBe(withoutChannel);
  });

  test('throws when language is unsupported', () => {
    expect(() => render(
      <OpenConnection language="java" instanceName="echoClient" />
    )).toThrow(/Unsupported language "java"\. Supported languages:/);
  });

  test('throws when language is missing', () => {
    expect(() => render(
      <OpenConnection instanceName="echoClient" />
    )).toThrow(/Language is required\. Supported languages:/);
  });
});
