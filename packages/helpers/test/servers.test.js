const path = require('path');
const { Parser, fromFile } = require('@asyncapi/parser');
const { getServerUrl, getServer, getServerHost, getServerPathname, getServerProtocol, getServerPort, getRoutePath, getServerChannels, getServerEndpoints, getParameterExampleValue } = require('@asyncapi/generator-helpers');

const parser = new Parser();
const asyncapi_v3_path = path.resolve(__dirname, './__fixtures__/asyncapi-websocket-query.yml');
const sharedAddressFilePath = path.resolve(__dirname, './__fixtures__/asyncapi-websocket-shared-address.yml');
const GEMINI_HOST = 'api.gemini.com';

describe('getServerUrl integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should generate correct server URL when protocol is missing from the host', () => {
    const server = parsedAsyncAPIDocument.servers().get('withoutPathName');

    const serverUrl = getServerUrl(server);

    // Example assertion: Ensure protocol is added correctly
    expect(serverUrl).toBe('wss://api.gemini.com');
  });

  it('should not add protocol if it is already included in the host field', () => {
    const server = parsedAsyncAPIDocument.servers().get('withHostDuplicatingProtocol');

    const serverUrl = getServerUrl(server);

    // Example assertion: Ensure no protocol is added if already present
    expect(serverUrl).toBe('wss://api.gemini.com');
  });

  it('should correctly append pathname to server URL', () => {
    const server = parsedAsyncAPIDocument.servers().get('withPathname');

    const serverUrl = getServerUrl(server);

    // Example assertion: Ensure the pathname is appended to the URL
    expect(serverUrl).toBe('wss://api.gemini.com/v1/marketdata');
  });

  it('should replace server variables in the URL with their default values', () => {
    const server = parsedAsyncAPIDocument.servers().get('withVariables');

    const serverUrl = getServerUrl(server);

    expect(serverUrl).toBe('wss://api.gemini.com/v1/marketdata/btcusd');
  });

  it('should replace a server variable in the host with its default value', () => {
    const server = parsedAsyncAPIDocument.servers().get('withHostVariable');

    const serverUrl = getServerUrl(server);

    expect(serverUrl).toBe('wss://us-east.api.gemini.com/v1/marketdata');
  });

  it('should replace variables in both the host and pathname', () => {
    const server = parsedAsyncAPIDocument.servers().get('withMultipleVariables');

    const serverUrl = getServerUrl(server);

    expect(serverUrl).toBe('wss://us-east.api.gemini.com/v1/marketdata/btcusd');
  });

  it('should not cascade substitutions through a default containing a placeholder', () => {
    const server = parsedAsyncAPIDocument.servers().get('withNestedDefault');

    const serverUrl = getServerUrl(server);

    expect(serverUrl).toBe('wss://api.gemini.com/v1/marketdata/{second}');
  });

  it('should preserve quote characters from a server variable default', () => {
    const server = parsedAsyncAPIDocument.servers().get('withQuotedDefault');

    const serverUrl = getServerUrl(server);

    expect(serverUrl).toBe('wss://api.gemini.com/v1/marketdata/btc"usd');
  });

  it('should keep the placeholder when a server variable has no default value', () => {
    const server = parsedAsyncAPIDocument.servers().get('withVariableWithoutDefault');

    const serverUrl = getServerUrl(server);

    expect(serverUrl).toBe('wss://api.gemini.com/v1/marketdata/{symbol}');
  });

  it('should keep the placeholder when a server variable default is null', () => {
    // Why: the Parser rejects a `null` default because the spec requires a
    // string, so a hand-built stand-in is the only way to cover this branch.
    const mockServer = {
      host: () => GEMINI_HOST,
      protocol: () => 'wss',
      hasPathname: () => true,
      pathname: () => '/v1/marketdata/{symbol}',
      variables: () => ({
        entries: () => [
          [0, { id: () => 'symbol', defaultValue: () => null }]
        ]
      })
    };

    expect(getServerUrl(mockServer)).toBe('wss://api.gemini.com/v1/marketdata/{symbol}');
  });
});

describe('getServerPathname integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should return the pathname when it contains no variables', () => {
    const server = parsedAsyncAPIDocument.servers().get('withPathname');

    expect(getServerPathname(server)).toBe('/v1/marketdata');
  });

  it('should replace a server variable in the pathname with its default value', () => {
    const server = parsedAsyncAPIDocument.servers().get('withVariables');

    expect(getServerPathname(server)).toBe('/v1/marketdata/btcusd');
  });

  it('should return a quoted default unescaped so templates can escape it for their target language', () => {
    const server = parsedAsyncAPIDocument.servers().get('withQuotedDefault');

    expect(getServerPathname(server)).toBe('/v1/marketdata/btc"usd');
  });

  it('should replace variables in the pathname when the host also has variables', () => {
    const server = parsedAsyncAPIDocument.servers().get('withMultipleVariables');

    expect(getServerPathname(server)).toBe('/v1/marketdata/btcusd');
  });

  it('should keep the placeholder when a pathname variable has no default value', () => {
    const server = parsedAsyncAPIDocument.servers().get('withVariableWithoutDefault');

    expect(getServerPathname(server)).toBe('/v1/marketdata/{symbol}');
  });

  it('should return undefined when the server has no pathname', () => {
    const server = parsedAsyncAPIDocument.servers().get('withoutPathName');

    expect(getServerPathname(server)).toBeUndefined();
  });
});

describe('getServer integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should return the exact server object when server exists', () => {
    const servers = parsedAsyncAPIDocument.servers();

    const serverName = 'withoutPathName';

    const expectedServer = servers.get(serverName);

    const actualServer = getServer(servers, serverName);

    expect(actualServer).toBe(expectedServer);
  });

  it('should throw error when server does not exist in the document', () => {
    const servers = parsedAsyncAPIDocument.servers();

    const serverName = 'nonExistentServer';

    expect(() => {
      getServer(servers, serverName);
    }).toThrow(`Server "${serverName}" not found in AsyncAPI document. Available servers: ${Array.from(servers.keys()).join(', ')}`);
  });

  it('should throw error when server name is not provided', () => {
    const servers = parsedAsyncAPIDocument.servers();
    
    const serverName = '';

    expect(() => {
      getServer(servers, serverName);
    }).toThrow('Server name must be provided.');
  });
});

describe('getServerHost integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should return correct server host when host is provided', () => {
    const server = parsedAsyncAPIDocument.servers().get('withPathname');
    
    const serverHost = getServerHost(server);
    const expectedHost = server.host();

    expect(serverHost).toBe(expectedHost);
  });

  it('should replace a server variable in the host with its default value', () => {
    const server = parsedAsyncAPIDocument.servers().get('withHostVariable');

    const serverHost = getServerHost(server);

    expect(serverHost).toBe('us-east.api.gemini.com');
  });

  it('should handle server with duplicate protocol in host', () => {
    const server = parsedAsyncAPIDocument.servers().get('withHostDuplicatingProtocol');    
    const serverHost = getServerHost(server);

    // Should strip the duplicate protocol prefix
    expect(serverHost).toBe(GEMINI_HOST);
  });

  it('should throw error when server has no host', () => {
    // Mock a server without host
    const mockServer = {
      host: () => null,
      protocol: () => 'wss'
    };
    
    expect(() => getServerHost(mockServer)).toThrow('Host not found in the server configuration.');
  });

  it('should throw error when server has empty host', () => {
    // Mock a server without host
    const mockServer = {
      host: () => '',
      protocol: () => 'wss'
    };
  
    expect(() => getServerHost(mockServer)).toThrow('Host not found in the server configuration.');
  });
});

describe('getServerProtocol integration test with AsyncAPI', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('should return correct server protocol when protocol is provided', () => {
    const server = parsedAsyncAPIDocument.servers().get('withPathname');
    
    const serverProtocol = getServerProtocol(server);
    const expectedProtocol = server.protocol();

    expect(serverProtocol).toBe(expectedProtocol);
  });

  it('should handle different protocol types', () => {
    const server = parsedAsyncAPIDocument.servers().get('withHostDuplicatingProtocol');    
    const serverProtocol = getServerProtocol(server);
    const expectedProtocol = server.protocol();

    expect(serverProtocol).toBe(expectedProtocol);
  });

  it('should throw error when server has no protocol', () => {
    const mockServer = {
      host: () => GEMINI_HOST,
      protocol: () => null
    };
    
    expect(() => getServerProtocol(mockServer)).toThrow('Protocol is not defined in server configuration.');
  });

  it('should throw error when server has empty protocol', () => {
    const mockServer = {
      host: () => GEMINI_HOST,
      protocol: () => ''
    };
  
    expect(() => getServerProtocol(mockServer)).toThrow('Protocol is not defined in server configuration.');
  });

  it('should return valid protocols like ws, wss, http, https, etc.', () => {
    const protocols = ['ws', 'wss', 'http', 'https', 'mqtt', 'amqp'];
    
    protocols.forEach(protocolValue => {
      const mockServer = {
        host: () => GEMINI_HOST,
        protocol: () => protocolValue
      };
      
      const result = getServerProtocol(mockServer);
      expect(result).toBe(protocolValue);
    });
  });
});

describe('getServerPort integration test with AsyncAPI', () => {
  let servers;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    servers = parseResult.document.servers();
  });

  it('should return the port as a number when the host has a port', () => {
    const server = servers.get('withPort');

    const serverPort = getServerPort(server);

    expect(serverPort).toBe(443);
  });

  it('should return undefined when the host has no port', () => {
    const server = servers.get('withoutPathName');

    const serverPort = getServerPort(server);

    expect(serverPort).toBeUndefined();
  });

  it('should return the default value of a server variable that stands for the port', () => {
    const server = servers.get('withPortVariable');

    const serverPort = getServerPort(server);

    expect(serverPort).toBe(8443);
  });

  it('should return undefined when the server variable that stands for the port has no default value', () => {
    const server = servers.get('withPortVariableWithoutDefault');

    const serverPort = getServerPort(server);

    expect(serverPort).toBeUndefined();
  });
});

describe('getRoutePath integration test with AsyncAPI', () => {
  let servers;
  let channels;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    servers = parseResult.document.servers();
    channels = parseResult.document.channels();
  });

  it('should return the address when the server has no pathname', () => {
    const routePath = getRoutePath(servers.get('withoutPathName').pathname(), channels.get('wsBindingNoQuery').address());

    expect(routePath).toBe('/no-query');
  });

  it('should put the pathname of the server before the address', () => {
    const routePath = getRoutePath(servers.get('withPathname').pathname(), channels.get('wsBindingNoQuery').address());

    expect(routePath).toBe('/v1/marketdata/no-query');
  });

  it('should add a leading slash to an address that has none', () => {
    const address = channels.get('marketDataV1').address();

    expect(getRoutePath(undefined, address)).toBe(`/${address}`);
    expect(getRoutePath(servers.get('withPathname').pathname(), address)).toBe(`/v1/marketdata/${address}`);
  });

  // The fixture has no pathname with a slash at its end or without one at its start, and the helper takes plain strings,
  // so the cases below pass the strings directly.
  it('should give the same path whether or not the pathname has a slash at its ends', () => {
    expect(getRoutePath('/v1/', '/chat')).toBe('/v1/chat');
    expect(getRoutePath('v1', '/chat')).toBe('/v1/chat');
  });

  it('should treat a pathname of only a slash as no pathname', () => {
    expect(getRoutePath('/', '/chat')).toBe('/chat');
    expect(getRoutePath('/', '/')).toBe('/');
  });

  it('should give the pathname itself for the channel at the root', () => {
    expect(getRoutePath('/v1', '/')).toBe('/v1');
  });

  it('should keep a pathname of several segments', () => {
    expect(getRoutePath('/api/v1', '/chat')).toBe('/api/v1/chat');
  });
});

describe('getServerChannels integration test with AsyncAPI', () => {
  let servers;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapi_v3_path).parse();
    servers = parseResult.document.servers();
  });

  const getChannelIds = (serverName) => getServerChannels(servers.get(serverName)).map((channel) => channel.id());

  it('should return a channel that names the server', () => {
    expect(getChannelIds('withPort')).toContain('onlyOnServerWithPort');
  });

  it('should not return a channel that names only another server', () => {
    expect(getChannelIds('withPathname')).not.toContain('onlyOnServerWithPort');
  });

  it('should return the channels that name no server, in document order', () => {
    expect(getChannelIds('withPathname')).toEqual(['marketDataV1', 'wsBindingNoQuery', 'wsBindingEmptyQuery', 'marketDataV1NoBinding']);
  });

  it('should not return a channel without an address', () => {
    expect(getChannelIds('withPort')).not.toContain('emptyChannel');
  });
});

describe('getServerEndpoints', () => {
  const roomPath = '/v2/rooms/{symbol}/{room}/{side}/{room-id}';
  let endpoints;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, sharedAddressFilePath).parse();
    endpoints = getServerEndpoints(parseResult.document.servers().get('production'));
  });

  const getIds = (items) => items.map((item) => item.id());

  it('groups channels that share an address into one endpoint', () => {
    expect(endpoints.map((endpoint) => endpoint.path)).toEqual(['/v2', '/v2/orders', roomPath]);
    expect(getIds(endpoints[0].channels)).toEqual(['ping', 'heartbeat']);
    expect(getIds(endpoints[0].receiveOperations)).toEqual(['receivePing', 'receiveHeartbeat']);
    expect(endpoints[1].address).toBe('/orders');
  });

  it('collects the send operations of the channels of an endpoint', () => {
    expect(getIds(endpoints[0].sendOperations)).toEqual(['sendPong', 'sendHeartbeatAck']);
    expect(endpoints[1].sendOperations).toEqual([]);
    expect(getIds(endpoints[2].sendOperations)).toEqual(['publishRoomEvent']);
  });

  it('collects the parameters of the channels of an endpoint, one channel after another', () => {
    const parameterIds = ['symbol', 'room', 'side', 'room-id'];

    expect(endpoints[0].parameters).toEqual([]);
    expect(endpoints[1].parameters).toEqual([]);
    expect(getIds(endpoints[2].parameters)).toEqual([...parameterIds, ...parameterIds]);
  });
});

describe('getParameterExampleValue', () => {
  let parameters;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, sharedAddressFilePath).parse();
    parameters = parseResult.document.channels().get('roomEvents').parameters();
  });

  it.each([
    ['the default', 'symbol', 'btcusd'],
    ['the first example when there is no default', 'room', 'lobby'],
    ['the first enum value when there is no default or example', 'side', 'buy'],
    ['the parameter name when there is nothing else', 'room-id', 'room-id']
  ])('returns %s', (_, parameterName, expected) => {
    expect(getParameterExampleValue(parameters.get(parameterName))).toBe(expected);
  });
});
