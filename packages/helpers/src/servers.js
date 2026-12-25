/**
 * Replace `{variable}` placeholders in a server URL with the default value
 * declared for the matching server variable.
 *
 * @param {string} url - Server URL that may contain variable placeholders.
 * @param {Object} [variables] - Parsed AsyncAPI `ServerVariables` collection returned by
 * `server.variables()`. It is an array-like collection keyed by numeric index, not a
 * plain `Map`, so the variable name must come from `variable.id()`.
 *
 * @returns {string} The URL with every resolvable placeholder replaced.
 */
const replaceServerVariables = (url, variables) => {
  if (!variables || typeof variables.entries !== 'function') {
    return url;
  }

  const defaults = new Map();

  for (const [, variable] of variables.entries()) {
    if (!variable || typeof variable.defaultValue !== 'function') {
      continue;
    }

    const defaultValue = variable.defaultValue();

    // Why: `default` is optional in the AsyncAPI spec. Without one there is
    // nothing to substitute, so keep the placeholder rather than emitting
    // `undefined` or `null` into the generated URL.
    if (defaultValue === undefined || defaultValue === null) {
      continue;
    }

    const variableName = typeof variable.id === 'function' ? variable.id() : undefined;
    if (variableName) {
      defaults.set(variableName, String(defaultValue));
    }
  }

  // Why: substitute against the original URL in a single pass so a default that
  // contains another placeholder is kept literal instead of being resolved by a
  // later iteration.
  return url.replace(/\{([^{}]+)\}/g, (placeholder, variableName) =>
    defaults.has(variableName) ? defaults.get(variableName) : placeholder
  );
};

/**
   * Get server URL from AsyncAPI server object.
   *
   * @param {object} server - The AsyncAPI server object.
   * 
   * return {string} - The server URL.
   */
const getServerUrl = (server) => {
  let url = server.host();

  //might be that somebody by mistake duplicated protocol info inside the host field
  //we need to make sure host do not hold protocol info
  if (server.protocol() && !url.includes(`${server.protocol()}://`)) {
    url = `${server.protocol()}://${url}`;
  }

  if (server.hasPathname()) {
    url = `${url}${server.pathname()}`;
  }

  return replaceServerVariables(url, typeof server.variables === 'function' ? server.variables() : undefined);
};

/**
 * Retrieve a server object from the provided AsyncAPI servers collection.
 *
 * @param {Map<string, object>} servers - A map of server names to AsyncAPI server objects.
 * @param {string} serverName - The name of the server to retrieve.
 * 
 * @throws {Error} If any of the parameter is missing or invalid.
 *
 * @returns {object} The AsyncAPI server object corresponding to the given server name.
 */
const getServer = (servers, serverName) => {
  if (!servers) {
    throw new Error('Provided AsyncAPI document doesn\'t contain Servers object.');
  }
  if (!serverName) {
    throw new Error('Server name must be provided.');
  }
  if (!servers.has(serverName)) {
    throw new Error(`Server "${serverName}" not found in AsyncAPI document. Available servers: ${Array.from(servers.keys()).join(', ')}`);
  }
  return servers.get(serverName);
};

/**
   * Get server Host from AsyncAPI server object.
   *
   * @param {object} server - The AsyncAPI server object.
   * 
   * @returns {string} - The server host with server variables resolved.
   */
const getServerHost = (server) => {
  const serverHost = server.host();
  if (!serverHost) {
    throw new Error('Host not found in the server configuration.');
  }
  // Match common protocols followed by :// (User should not include protocol in host, check with server.protocol() method)
  const protocolRegex = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;
  const hostWithoutProtocol = serverHost.replace(protocolRegex, '');
  return replaceServerVariables(
    hostWithoutProtocol,
    typeof server.variables === 'function' ? server.variables() : undefined
  );
};

/**
 * Get server pathname from AsyncAPI server object with server variables resolved.
 *
 * @param {object} server - The AsyncAPI server object.
 *
 * @returns {string|undefined} - The server pathname with every resolvable
 * placeholder replaced, or `undefined` when the server has no pathname.
 */
const getServerPathname = (server) => {
  const pathname = server.pathname();

  if (!pathname) {
    return pathname;
  }

  return replaceServerVariables(
    pathname,
    typeof server.variables === 'function' ? server.variables() : undefined
  );
};

/**
 * Get server Protocol from AsyncAPI server object.
 *
 * @param {object} server - The AsyncAPI server object.
 * 
 * @returns {string} - The server protocol.
 */
const getServerProtocol = (server) => {
  const serverProtocol = server.protocol();
  
  if (!serverProtocol) {
    throw new Error('Protocol is not defined in server configuration.');
  }
  
  return serverProtocol;
};

/**
 * Get the port written in the host of an AsyncAPI server object, with server variables resolved.
 *
 * @param {object} server - The AsyncAPI server object.
 *
 * @returns {number|undefined} - The port as a number (`3000` for the host `localhost:3000`, or for the host `localhost:{port}`
 * when the default value of the `port` server variable is `3000`), or `undefined` when the host has no port.
 */
const getServerPort = (server) => {
  // Why: an AsyncAPI 3 `host` has no scheme (Server Object, `host`: "The server host name. It MAY include the port."),
  // so `new URL('localhost:3000')` reads `localhost:` as the scheme and reports no port. The digits are read from the text instead.
  // Why: the port can be a server variable (Server Object, `host`: "Variable substitutions will be made when a variable
  // is named in {braces}"), so the digits are read from the host that `getServerHost` returns, with its variables resolved.
  const portMatch = (/:(\d+)$/).exec(getServerHost(server));
  if (!portMatch) {
    return undefined;
  }
  return Number(portMatch[1]);
};

/**
 * Get the path that a client connects to for one channel: the pathname of the server, then the address of the channel.
 *
 * @param {string} [pathname] - The pathname of the server. A server may have none.
 * @param {string} address - The address of the channel.
 *
 * @returns {string} - The path, with a leading slash.
 */
const getRoutePath = (pathname, address) => {
  const channelPath = address.startsWith('/') ? address : `/${address}`;
  // Why: an AsyncAPI 3 server `pathname` is optional (Server Object, `pathname`), and nothing stops it from ending
  // with a slash. Without its slashes at both ends, `/v1`, `/v1/` and `v1` all give the same base path.
  const basePath = (pathname || '').split('/').filter(Boolean).join('/');
  if (!basePath) {
    return channelPath;
  }
  // The channel at `/` is the server pathname itself: `/v1`, not `/v1/`.
  return channelPath === '/' ? `/${basePath}` : `/${basePath}${channelPath}`;
};

/**
 * Get the channels that a client can connect to on a server: the channels available on the server that have an address.
 *
 * @param {object} server - The AsyncAPI server object.
 *
 * @returns {object[]} - The AsyncAPI channel objects, in document order.
 */
const getServerChannels = (server) => {
  // Why: an AsyncAPI 3 channel names the servers it is available on (Channel Object, `servers`), and a channel
  // without the field is available on every server. `server.channels()` of the Parser applies this rule.
  return server.channels().all().filter((channel) => {
    // Why: an AsyncAPI 3 channel can have no address (Channel Object, `address`: `null`, or no field at all).
    // Such a channel has no path a client can connect to.
    const address = channel.address();
    return address !== null && address !== undefined;
  });
};

/**
 * Get the endpoints of a server: one for every path that a client can connect to. Channels that have the same path
 * share one endpoint.
 *
 * @param {object} server - The AsyncAPI server object.
 *
 * @returns {Array<{path: string, address: string, channels: object[], parameters: object[], sendOperations: object[], receiveOperations: object[]}>}
 * The endpoints, in the document order of their first channel. `path` is the pathname of the server, then the channel
 * address, and `address` is the channel address alone, both with a leading slash. `channels` are the channels of the
 * endpoint, and `parameters`, `sendOperations` and `receiveOperations` are those of the channels, one channel after another.
 */
const getServerEndpoints = (server) => {
  const pathname = getServerPathname(server);
  const endpoints = new Map();

  for (const channel of getServerChannels(server)) {
    const path = getRoutePath(pathname, channel.address());

    if (!endpoints.has(path)) {
      endpoints.set(path, {
        path,
        address: getRoutePath(undefined, channel.address()),
        channels: [],
        parameters: [],
        sendOperations: [],
        receiveOperations: []
      });
    }

    const endpoint = endpoints.get(path);
    endpoint.channels.push(channel);
    endpoint.parameters.push(...channel.parameters().all());
    endpoint.sendOperations.push(...channel.operations().filterBySend());
    endpoint.receiveOperations.push(...channel.operations().filterByReceive());
  }

  return Array.from(endpoints.values());
};

/**
 * Get a value for a channel parameter that an example can connect with.
 *
 * @param {object} parameter - The AsyncAPI channel parameter object.
 *
 * @returns {string} - The default of the parameter, else its first example, else its first allowed value,
 * else its own name. The value is not percent-encoded.
 */
const getParameterExampleValue = (parameter) => {
  // Why: the Parser gives the `default`, `examples` and `enum` of an AsyncAPI 3 Parameter Object through `schema()`.
  const schema = parameter.schema();
  return String(schema.default() ?? schema.examples()?.[0] ?? schema.enum()?.[0] ?? parameter.id());
};

module.exports = {
  getServerUrl,
  getServer,
  getServerHost,
  getServerPathname,
  getServerProtocol,
  getServerPort,
  getRoutePath,
  getServerChannels,
  getServerEndpoints,
  getParameterExampleValue
};

//TODO: this separate file for helpers for servers represents approach to keep all helpers in separate files related to extractions of data from specific high level AsyncAPI objects. Here we will have more helpers for example related to variables extraction from servers, security, etc.