import { render } from '@asyncapi/generator-react-sdk';
import { Constructor } from '../../components/Constructor';

const sendOperations = [{ id: () => 'sendMessage' }];

function renderConstructor(query) {
  return render(
    <Constructor serverUrl='wss://example.com/ws' sendOperations={sendOperations} query={query} />
  );
}

// Evaluate the generated constructor so the URL-building behaviour of the
// generated client is tested, not only its rendered text.
function instantiate(renderedConstructor, ...args) {
  const Client = new Function(`return class Client { ${renderedConstructor} }`)();
  return new Client(...args);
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
      ['auth_token', '']
    ]);
    const result = await renderConstructor(query);

    expect(result).toContain('constructor(url, throwSendErrors = true, queryParams = {}) {');
    expect(result).toContain('[queryParams.heartbeat]');
    expect(result).toContain('[queryParams.auth_token]');
    // Only the parameter with a binding default is sent by default.
    expect(result).toContain('{"heartbeat":"false"}');
  });

  it('generated client appends binding defaults and caller-provided values', async () => {
    const query = new Map([
      ['heartbeat', 'false'],
      ['auth_token', '']
    ]);
    const result = await renderConstructor(query);

    expect(instantiate(result).url).toBe('wss://example.com/ws?heartbeat=false');
    expect(instantiate(result, undefined, true, { auth_token: 'a b&c' }).url)
      .toBe('wss://example.com/ws?heartbeat=false&auth_token=a+b%26c');
    expect(instantiate(result, undefined, false, { heartbeat: null }).url)
      .toBe('wss://example.com/ws');
    expect(instantiate(result).throwSendErrors).toBe(true);
    expect(instantiate(result, undefined, false).throwSendErrors).toBe(false);
  });

  it('generated client merges with an existing query string and keeps the fragment last', async () => {
    const query = new Map([['auth_token', '']]);
    const result = await renderConstructor(query);

    expect(instantiate(result, 'wss://example.com/ws?existing=1#section', true, { auth_token: 'secret' }).url)
      .toBe('wss://example.com/ws?existing=1&auth_token=secret#section');
  });
});
