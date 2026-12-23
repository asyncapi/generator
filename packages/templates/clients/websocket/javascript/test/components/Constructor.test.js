import { render } from '@asyncapi/generator-react-sdk';
import { Constructor } from '../../components/Constructor';

const sendOperations = [{ id: () => 'sendMessage' }];
const defaultUrl = 'wss://example.com/ws';
const defaultUrlWithHeartbeat = `${defaultUrl}?heartbeat=false`;
const otherEndpointUrl = 'wss://other.example.com/ws';
const heartbeatQuery = new Map([['heartbeat', 'false']]);

function renderConstructor(query) {
  return render(
    <Constructor serverUrl={defaultUrl} sendOperations={sendOperations} query={query} />
  );
}

// Evaluate the generated constructor so the URL-building behaviour of the
// generated client is tested, not only its rendered text.
function instantiate(renderedConstructor, ...args) {
  const Client = new Function(`return class Client { ${renderedConstructor} }`)();
  return new Client(...args);
}

function instantiateNamed(renderedConstructor, className, ...args) {
  const NamedClient = new Function(`return class ${className} { ${renderedConstructor} }`)();
  return new NamedClient(...args);
}

describe('Constructor component', () => {
  it('renders the previous signature when the document has no query parameters', async () => {
    const result = await renderConstructor(null);

    expect(result).toContain('constructor(url, throwSendErrors = true) {');
    expect(result).toContain('this.url = url || "wss://example.com/ws";');
    expect(result).not.toContain('queryParams');
  });

  it('accepts query parameters declared in the channel ws binding', async () => {
    const query = new Map([
      ['heartbeat', 'false'],
      ['auth_token', undefined]
    ]);
    const result = await renderConstructor(query);

    expect(result).toContain('constructor(url, throwSendErrors = true, queryParams = {}) {');
    expect(result).toContain('[queryParams.heartbeat]');
    expect(result).toContain('[queryParams.auth_token]');
    // Only the parameter with a binding default is sent by default, serialized
    // as entries so names like `__proto__` survive generation.
    expect(result).toContain('[["heartbeat","false"]]');
  });

  it('generated client appends binding defaults and caller-provided values', async () => {
    const query = new Map([
      ['heartbeat', 'false'],
      ['auth_token', undefined]
    ]);
    const result = await renderConstructor(query);

    expect(instantiate(result).url).toBe(defaultUrlWithHeartbeat);
    expect(instantiate(result, undefined, true, { auth_token: 'a b&c' }).url)
      .toBe('wss://example.com/ws?heartbeat=false&auth_token=a+b%26c');
    expect(instantiate(result, undefined, false, { heartbeat: null }).url)
      .toBe(defaultUrl);
    expect(instantiate(result).throwSendErrors).toBe(true);
    expect(instantiate(result, undefined, false).throwSendErrors).toBe(false);
  });

  it('generated client merges with an existing query string and keeps the fragment last', async () => {
    const query = new Map([['auth_token', undefined]]);
    const result = await renderConstructor(query);

    expect(instantiate(result, 'wss://example.com/ws?existing=1#section', true, { auth_token: 'secret' }).url)
      .toBe('wss://example.com/ws?existing=1&auth_token=secret#section');
  });

  it('keeps an explicit empty-string default and a __proto__ parameter name', async () => {
    const query = new Map([
      ['mode', ''],
      ['__proto__', 'value'],
      ['token', undefined]
    ]);
    const result = await renderConstructor(query);

    // `mode=` is sent because the binding declared an empty default, the
    // __proto__ default is preserved as data, and `token` (no default) is omitted.
    expect(instantiate(result).url).toBe('wss://example.com/ws?mode=&__proto__=value');
    const callerParams = Object.fromEntries([['__proto__', 'caller'], ['token', 'abc']]);
    expect(instantiate(result, undefined, true, callerParams).url)
      .toBe('wss://example.com/ws?mode=&__proto__=caller&token=abc');
  });

  it('treats an explicit null queryParams as an empty object', async () => {
    const query = heartbeatQuery;
    const result = await renderConstructor(query);

    expect(instantiate(result, undefined, true, null).url)
      .toBe(defaultUrlWithHeartbeat);
  });

  it('does not forward binding defaults to an overridden endpoint without opt-in', async () => {
    const query = new Map([
      ['heartbeat', 'false'],
      ['auth_token', undefined]
    ]);
    const result = await renderConstructor(query);

    // A different endpoint receives no document-owned defaults...
    expect(instantiate(result, otherEndpointUrl).url)
      .toBe(otherEndpointUrl);
    // ...unless the caller explicitly opts in per parameter.
    expect(instantiate(result, otherEndpointUrl, true, { heartbeat: 'false' }).url)
      .toBe(`${otherEndpointUrl}?heartbeat=false`);
    // Passing the document default URL explicitly still gets the defaults.
    expect(instantiate(result, defaultUrl).url)
      .toBe(defaultUrlWithHeartbeat);
  });

  it('recognizes the default endpoint after URL normalization', async () => {
    const query = heartbeatQuery;
    const result = await renderConstructor(query);

    // Host case and an explicit default port still reach the document
    // default endpoint, so binding defaults apply; the caller's original
    // URL spelling is preserved for transmission.
    expect(instantiate(result, 'WSS://EXAMPLE.COM/ws').url)
      .toBe('WSS://EXAMPLE.COM/ws?heartbeat=false');
    expect(instantiate(result, 'wss://example.com:443/ws').url)
      .toBe('wss://example.com:443/ws?heartbeat=false');
    // A distinct path is a different endpoint and receives no defaults.
    expect(instantiate(result, 'wss://example.com/ws/').url)
      .toBe('wss://example.com/ws/');
  });

  it('resolves query key collisions to a single caller-selected value', async () => {
    const query = new Map([
      ['heartbeat', 'false'],
      ['mode', 'auto']
    ]);
    const result = await renderConstructor(query);

    // Caller value wins over the same key in the URL and over the default;
    // the URL value wins over the default; unrelated repeated pairs survive.
    expect(instantiate(result, 'wss://example.com/ws?heartbeat=true&tag=a&tag=b', true, { heartbeat: 'caller' }).url)
      .toBe('wss://example.com/ws?tag=a&tag=b&heartbeat=caller&mode=auto');
    expect(instantiate(result, 'wss://example.com/ws?mode=manual').url)
      .toBe('wss://example.com/ws?heartbeat=false&mode=manual');
    // A null caller value suppresses the key everywhere.
    expect(instantiate(result, 'wss://example.com/ws?mode=manual', true, { mode: null }).url)
      .toBe(defaultUrlWithHeartbeat);
  });

  it('keeps a leading question mark in the first existing parameter name', async () => {
    const query = new Map([['mode', 'auto']]);
    const result = await renderConstructor(query);

    // '?mode' is an unrelated key, not 'mode': the raw pair survives verbatim
    // and the binding default still applies.
    expect(instantiate(result, 'wss://example.com/ws??mode=manual').url)
      .toBe('wss://example.com/ws??mode=manual&mode=auto');
  });

  it('removes an existing key whose name decodes forgivingly to the suppressed key', async () => {
    const query = new Map([['\uFFFD', undefined]]);
    const result = await renderConstructor(query);

    // '%FF' form-decodes to U+FFFD, so suppressing that key removes the pair
    // instead of leaving it behind.
    const callerParams = Object.fromEntries([['\uFFFD', null]]);
    expect(instantiate(result, 'wss://example.com/ws?%FF=old&tag=a', true, callerParams).url)
      .toBe('wss://example.com/ws?tag=a');
  });

  it('initializes when the generated client class is named URL', async () => {
    const query = heartbeatQuery;
    const result = await renderConstructor(query);

    // customClientName: URL must not shadow the platform URL parser used
    // for endpoint normalization inside the generated constructor.
    expect(instantiateNamed(result, 'URL').url).toBe(defaultUrlWithHeartbeat);
    expect(instantiateNamed(result, 'URL', 'WSS://EXAMPLE.COM/ws').url)
      .toBe('WSS://EXAMPLE.COM/ws?heartbeat=false');
  });

  it('initializes when the generated client class is named Object or Set', async () => {
    const query = heartbeatQuery;
    const result = await renderConstructor(query);

    // customClientName: Object / Set must not shadow the platform helpers
    // used for query merging inside the generated constructor. The caller
    // value exercises every Object.entries / Object.fromEntries reference.
    for (const className of ['Object', 'Set']) {
      expect(instantiateNamed(result, className).url).toBe(defaultUrlWithHeartbeat);
      expect(instantiateNamed(result, className, undefined, true, { heartbeat: 'caller' }).url)
        .toBe('wss://example.com/ws?heartbeat=caller');
      expect(instantiateNamed(result, className, 'wss://example.com/ws?heartbeat=url&tag=a').url)
        .toBe('wss://example.com/ws?tag=a&heartbeat=url');
    }
  });

  it('removes parser-ignored boundary whitespace before appending defaults', async () => {
    const query = heartbeatQuery;
    const result = await renderConstructor(query);

    // The WHATWG parser ignores leading/trailing whitespace, so these
    // still reach the default endpoint; the transmitted URL must not
    // keep the space in its path ('/ws ?heartbeat=false' would parse
    // as '/ws%20').
    expect(instantiate(result, `${defaultUrl} `).url)
      .toBe(defaultUrlWithHeartbeat);
    expect(instantiate(result, ` ${defaultUrl}`).url)
      .toBe(defaultUrlWithHeartbeat);
  });

  it('falls back to the default endpoint for a whitespace-only url', async () => {
    const query = new Map([
      ['heartbeat', 'false'],
      ['token', undefined]
    ]);
    const result = await renderConstructor(query);

    // A whitespace-only string is truthy, so stripping must happen before
    // the fallback check; otherwise it trims to '' and the generated
    // client connects to '' (or '?token=...') instead of the default.
    expect(instantiate(result, ' ').url).toBe(defaultUrlWithHeartbeat);
    expect(instantiate(result, ' \t\n', true, { token: 'abc' }).url)
      .toBe('wss://example.com/ws?heartbeat=false&token=abc');
  });
});
