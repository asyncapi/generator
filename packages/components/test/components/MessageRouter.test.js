import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { MessageRouter } from '../../src/index';
import { loadMessageRouter } from '../utils/loadMessageRouter';

const parser = new Parser();
const asyncapiPath = path.resolve(__dirname, '../__fixtures__/asyncapi-receive-operations.yml');

// An operation id that is not a valid identifier.
const noticeOperation = 'receive-notice';
const pingText = '{"event":"ping"}';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// A compiled schema is a function that takes a message and returns whether the message is valid.
// These stand in for the payload schemas of the fixture, by operation id and in the order of the messages of each operation:
// the package doesn't depend on @asyncapi/keeper, which compiles the real ones.
const schemas = {
  placeOrder: [(message) => isObject(message) && message.event === 'newOrder' && typeof message.symbol === 'string'],
  cancelOrder: [(message) => isObject(message) && Number.isInteger(message.orderId)],
  // Nothing is required, as in the fixture: this schema accepts the messages of the other operations too.
  receivePing: [(message) => isObject(message) && (message.event === undefined || message.event === 'ping')],
  [noticeOperation]: [
    (message) => typeof message === 'string',
    (message) => isObject(message) && (message.level === undefined || message.level === 1)
  ],
  receiveHeartbeat: []
};

describe('Testing of MessageRouter function', () => {
  let receiveOperations;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiPath).parse();
    receiveOperations = parseResult.document.operations().filterByReceive();
  });

  const loadRouter = () => loadMessageRouter(receiveOperations);

  describe('rendering', () => {
    test('render javascript module with the discriminators of every receive operation', () => {
      const result = render(<MessageRouter language="javascript" receiveOperations={receiveOperations} />);
      expect(result).toContain('{ id: \'placeOrder\', discriminators: [{ key: \'event\', value: \'newOrder\' }] },');
      expect(result).toContain('{ id: \'cancelOrder\', discriminators: [null] },');
      expect(result).toContain('{ id: \'receive-notice\', discriminators: [null, { key: \'level\', value: 1 }] },');
      expect(result).toContain('{ id: \'receiveHeartbeat\', discriminators: [] },');
      expect(result.trim()).toMatchSnapshot();
    });

    test('render javascript module without receive operations', () => {
      const result = render(<MessageRouter language="javascript" receiveOperations={[]} />);
      expect(result).toContain('const receiveOperations = [];');
      expect(result.trim()).toMatchSnapshot();
    });

    test('render the same javascript module when receiveOperations is null or missing', () => {
      const empty = render(<MessageRouter language="javascript" receiveOperations={[]} />);
      expect(render(<MessageRouter language="javascript" receiveOperations={null} />)).toBe(empty);
      expect(render(<MessageRouter language="javascript" />)).toBe(empty);
    });

    test('throws for an operation without an id', () => {
      expect(() => render(<MessageRouter language="javascript" receiveOperations={[{ id: () => '' }]} />))
        .toThrow(/Invalid AsyncAPI operation/);
    });

    test('throws for unsupported language', () => {
      expect(() => render(<MessageRouter language="python" receiveOperations={receiveOperations} />))
        .toThrow(/Unsupported language "python"\. Supported languages: javascript/);
    });

    test('throws when language is missing', () => {
      expect(() => render(<MessageRouter receiveOperations={receiveOperations} />))
        .toThrow(/Language is required\. Supported languages:/);
    });
  });

  describe('routeMessage of the rendered javascript module', () => {
    const orderOperations = ['placeOrder', 'cancelOrder', 'receivePing'];

    test('routes a message by its discriminator, also when the schema of another operation accepts it', () => {
      const { routeMessage } = loadRouter();
      const order = { event: 'newOrder', symbol: 'btcusd', orderId: 7 };

      expect(schemas.cancelOrder[0](order)).toBe(true);
      expect(routeMessage(order, schemas, orderOperations)).toEqual({ operationId: 'placeOrder', matches: ['placeOrder'] });
      expect(routeMessage({ event: 'ping' }, schemas, orderOperations)).toEqual({ operationId: 'receivePing', matches: ['receivePing'] });
    });

    test('routes a message by schema when no discriminator matches and the schema of exactly one operation accepts it', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage({ orderId: 1 }, schemas, orderOperations)).toEqual({ operationId: 'cancelOrder', matches: ['cancelOrder'] });
    });

    test('does not route by schema to an operation whose payload has a discriminator', () => {
      const { routeMessage } = loadRouter();
      const message = { reqid: 42 };

      expect(schemas.receivePing[0](message)).toBe(true);
      expect(routeMessage(message, schemas, orderOperations)).toEqual({ operationId: undefined, matches: [] });
    });

    test('routes to no operation when the schemas of several operations accept the message', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage({ orderId: 1 }, schemas, ['cancelOrder', 'receiveHeartbeat']))
        .toEqual({ operationId: undefined, matches: ['cancelOrder', 'receiveHeartbeat'] });
    });

    test('routes any message to an operation whose messages have no payload', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage('anything', schemas, ['receiveHeartbeat'])).toEqual({ operationId: 'receiveHeartbeat', matches: ['receiveHeartbeat'] });
    });

    test('routes a message that is not an object by schema', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage('a note', schemas, [noticeOperation, 'cancelOrder'])).toEqual({ operationId: noticeOperation, matches: [noticeOperation] });
      expect(routeMessage(null, schemas, [noticeOperation, 'cancelOrder'])).toEqual({ operationId: undefined, matches: [] });
    });

    test('checks only the messages without a discriminator when it routes by schema', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage({ level: 1 }, schemas, [noticeOperation])).toEqual({ operationId: noticeOperation, matches: [noticeOperation] });
      // The schema of the alert message accepts an object without a level, but a message reaches it only with its discriminator.
      expect(schemas[noticeOperation][1]({})).toBe(true);
      expect(routeMessage({}, schemas, [noticeOperation])).toEqual({ operationId: undefined, matches: [] });
    });

    test('routes binary data to no operation', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage(Buffer.from(pingText), schemas, ['receiveHeartbeat'])).toEqual({ operationId: undefined, matches: [] });
      expect(routeMessage(new ArrayBuffer(2), schemas, ['receiveHeartbeat'])).toEqual({ operationId: undefined, matches: [] });
    });

    test('looks among all receive operations when no operation ids are given', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage({ event: 'ping' }, schemas)).toEqual({ operationId: 'receivePing', matches: ['receivePing'] });
      // cancelOrder accepts it, and so does receiveHeartbeat, which has no payload to check against.
      expect(routeMessage({ orderId: 1 }, schemas)).toEqual({ operationId: undefined, matches: ['cancelOrder', 'receiveHeartbeat'] });
    });

    test('routes by discriminator without compiled schemas', () => {
      const { routeMessage } = loadRouter();

      expect(routeMessage({ event: 'ping' }, undefined, orderOperations)).toEqual({ operationId: 'receivePing', matches: ['receivePing'] });
      expect(routeMessage({ orderId: 1 }, undefined, orderOperations)).toEqual({ operationId: undefined, matches: [] });
    });
  });

  describe('parseMessage of the rendered javascript module', () => {
    test('reads a JSON text as its value', () => {
      const { parseMessage } = loadRouter();

      expect(parseMessage(pingText)).toEqual({ event: 'ping' });
      expect(parseMessage('null')).toBeNull();
    });

    test('keeps a text that is not JSON as it is', () => {
      const { parseMessage } = loadRouter();

      expect(parseMessage('hello there')).toBe('hello there');
    });

    test('keeps binary data as it is', () => {
      const { parseMessage } = loadRouter();
      const data = Buffer.from(pingText);

      expect(parseMessage(data)).toBe(data);
    });
  });
});
