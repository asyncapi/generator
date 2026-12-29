import { Text, render } from '@asyncapi/generator-react-sdk';
import { OnOpen } from './OnOpen';
import { OnMessage } from './OnMessage';
import { OnError } from './OnError';
import { OnClose } from './OnClose';
import { unsupportedLanguage } from '../utils/ErrorHandling';

/**
 * @typedef {'python' | 'javascript' | 'dart'} Language
 * Supported programming languages for WebSocket connection method generation.
 */

/**
 * Mapping of supported programming languages to their WebSocket connection method implementations.
 * 
 * @type {Object.<Language, Function>}
 */
const websocketConnectMethod = {
  javascript: (onOpenMethod, onMessageMethod, onErrorMethod, onCloseMethod) => {
    return {
      connectMethod: `/**
 * Gets the URL of a channel: the URL of the client, then the address of the channel.
 * A channel at / has the URL of the client itself.
 * A query string in the URL of the client stays after the address of the channel.
 *
 * @param {string} [channel] - The name of the channel in the AsyncAPI document. Without it the URL of the client is returned.
 * @param {Object} [parameters] - The value of every parameter in the address of the channel, by parameter name.
 * @returns {string} The URL to connect to.
 * @throws {Error} If the client has no such channel, or a parameter in the address has no value.
 */
getChannelUrl(channel, parameters = {}) {
    if (channel === undefined) {
        return this.url;
    }
    const endpoint = this.channels.get(channel);
    if (endpoint === undefined) {
        throw new Error(\`Channel "\${channel}" not found. Available channels: \${Array.from(this.channels.keys()).join(', ')}\`);
    }
    const { address } = endpoint;
    const template = address.startsWith('/') ? address : \`/\${address}\`;
    // A value is percent-encoded, so a character such as / or ? stays part of the value.
    const path = template.replace(/\\{([^{}]+)\\}/g, (placeholder, name) => {
        if (parameters[name] === undefined) {
            throw new Error(\`Channel "\${channel}" needs a value for the parameter "\${name}" of its address \${address}\`);
        }
        return encodeURIComponent(parameters[name]);
    });
    if (path === '/') {
        return this.url;
    }
    const url = new URL(this.url);
    const query = url.search;
    url.search = '';
    return \`\${url.toString().replace(/\\/+$/, '')}\${path}\${query}\`;
}

/**
 * Method to establish a WebSocket connection.
 * connect() connects to the URL of the client. connect(channel, parameters) connects to the address of a channel:
 * connect('rooms', { roomId: 'lobby' }) connects to /rooms/lobby when the channel rooms is at /rooms/{roomId}.
 * A client has one connection: close it before you connect to another channel.
 *
 * @param {string} [channel] - The name of the channel in the AsyncAPI document.
 * @param {Object} [parameters] - The value of every parameter in the address of the channel, by parameter name.
 * @returns {Promise<void>} Resolves when the connection is open. Rejects when the connection can't be opened,
 *   the client has no such channel, a parameter has no value, or the client is connected to another URL.
 */
connect(channel, parameters = {}) {
    let url;
    try {
        url = this.getChannelUrl(channel, parameters);
    } catch (error) {
        return Promise.reject(error);
    }
    const isOpen = this.websocket && this.websocket.readyState === WebSocket.OPEN;
    const isConnecting = this.websocket && this.websocket.readyState === WebSocket.CONNECTING;
    if ((isOpen || isConnecting) && url !== this._connectionUrl) {
        return Promise.reject(new Error(\`The client is already connected to \${this._connectionUrl}. Close the connection before you connect to \${url}.\`));
    }
    // Set for a reused connection too: the requested channel can differ and still have the same URL
    if (channel === undefined) {
        this._endpoint = undefined;
    } else {
        this._endpoint = this.channels.get(channel);
    }
    if (isOpen) {
        return Promise.resolve();
    }
    if (isConnecting) {
        return this._connectionPromise;
    }
    this._connectionUrl = url;
    this._connectionPromise = new Promise((resolve, reject) => {
        const socket = this.websocket = new WebSocket(url);
        const onCloseBeforeOpen = () => {
            socket.removeListener('open', onOpen);
            reject(new Error('WebSocket connection closed before it opened.'));
        };
        const onOpen = () => socket.removeListener('close', onCloseBeforeOpen);
        socket.once('close', onCloseBeforeOpen);
        socket.once('open', onOpen);
        ${onOpenMethod}
        ${onMessageMethod}
        ${onErrorMethod}
        ${onCloseMethod}
    });
    return this._connectionPromise;
}`
    };
  },
  python: (onOpenMethod, onMessageMethod, onErrorMethod, onCloseMethod) => {
    const onConnectMethod = `def connect(self):
    """Establish the connection and start the run_forever loop in a background thread."""
    # Stop any previous worker before replacing the shared state. Each
    # connection gets its own stop event and app, captured by its worker
    # thread below, so a worker from an earlier connection keeps its own
    # (set) event and exits instead of running against this connection.
    # Only close the previous app when its socket is actually connected:
    # closing mid-handshake severs the app's socket reference while the
    # handshake still completes, orphaning the connection. A worker
    # retired mid-handshake is shut down by the on_open guard below.
    self._stop_event.set()
    if self.ws_app:
        previous_sock = getattr(self.ws_app, "sock", None)
        if previous_sock is not None and previous_sock.connected:
            self.ws_app.close()
    stop_event = threading.Event()
    self._stop_event = stop_event
    ssl_opts = {"ca_certs": certifi.where()}

    # Guard the callbacks with this connection's stop event. A worker
    # can be retired after its final stop check but before run_forever
    # opens the socket; run_forever would then connect anyway, leaving
    # an orphaned connection that close() can no longer reach (it
    # targets the replacement app). Clearing keep_running in on_open
    # makes the read loop return at once, so run_forever's teardown
    # closes the socket cleanly; the other guards keep a retiring
    # connection from delivering messages, errors, or close events
    # to the user's handlers meanwhile.
    def on_open(ws):
        if stop_event.is_set():
            ws.keep_running = False
            return
        self.on_open(ws)

    def on_message(ws, message):
        if stop_event.is_set():
            return
        self.on_message(ws, message)

    def on_error(ws, error):
        if stop_event.is_set():
            return
        self.on_error(ws, error)

    def on_close(ws, close_status_code, close_msg):
        if stop_event.is_set():
            return
        self.on_close(ws, close_status_code, close_msg)

    ws_app = websocket.WebSocketApp(
        self.url,
        on_open=on_open,
        on_message=on_message,
        on_error=on_error,
        on_close=on_close
    )
    self.ws_app = ws_app
    # Run the WebSocketApp's run_forever in a separate thread with multithreading enabled.
    def run():

        retry = 0
        max_retries = 5
        
        while not stop_event.is_set() and retry < max_retries:
            try:
                retry += 1
                print("Starting WebSocket thread...")
                if stop_event.is_set():
                    break
                ws_app.run_forever(sslopt=ssl_opts)
            except Exception as e:
                print(f"Exception in WebSocket thread: {e}")  # Print full error details

    thread = threading.Thread(target=run, daemon=True)
    thread.start()`;
    return {
      connectMethod: `${onOpenMethod}
${onMessageMethod}
${onErrorMethod}
${onCloseMethod}
${onConnectMethod}`
    };
  },
  dart: (onMessageMethod, onErrorMethod, onCloseMethod, title) => {
    return {
      connectMethod: `/// Method to establish a WebSocket connection
Future<void> connect() async {
    if (_channel != null) {
        print('Already connected to ${title} server');
        return;
    }
    try {
        final wsUrl = Uri.parse(_url);
        _channel = WebSocketChannel.connect(wsUrl);
        print('Connected to ${title} server');
        /// Listen to the incoming message stream
        _channel?.stream.listen(
        ${onMessageMethod}
        ${onErrorMethod}
        ${onCloseMethod}
    );   
  } catch (error) {
    print('Connection failed: $error');
    rethrow;
  }
}`
    };
  }
};

/**
 * Renders a WebSocket connection method for the specified programming language.
 * For JavaScript, `connect(channel, parameters)` can connect to one channel: it adds the address of the channel,
 * which it reads from the `channels` map of the client class, to the URL of the client. The component also renders
 * `getChannelUrl(channel, parameters)`, which builds that URL. Without arguments, `connect()` connects to the URL of the client,
 * also in a client class that has no `channels` map.
 * 
 * @param {Object} props - Component props.
 * @param {Language} props.language - The programming language for which to generate connection code.
 * @param {string} props.title - The title of the WebSocket server.
 * @return {JSX.Element} A Text component containing the generated WebSocket connection code for the specified language.
 * @throws When the specified language is not supported.
 * 
 * @example
 * import { Connect } from "@asyncapi/generator-components";
 * const language = "python";
 * const title = "HoppscotchEchoWebSocketClient";
 * 
 * function renderConnect() {
 *   return(
 *    <Connect 
 *        language={language} 
 *        title={title} 
 *    />
 *   )
 * }
 * 
 * renderConnect();
 */
export function Connect({ language, title }) {
  const supportedLanguages = Object.keys(websocketConnectMethod);
  const generateConnectCode = websocketConnectMethod[language];

  if (!generateConnectCode) {
    throw unsupportedLanguage(language, supportedLanguages);
  }
  
  const onOpenMethod = language === 'dart'   ? ''  : render(<OnOpen language={language} title={title} />);
  const onMessageMethod = render(<OnMessage language={language} />);
  const onErrorMethod = render(<OnError language={language} />);
  const onCloseMethod = render(<OnClose language={language} title={title} />);

  let connectMethod;
  
  if (language === 'dart') {
    const result = generateConnectCode(onMessageMethod, onErrorMethod, onCloseMethod, title);
    connectMethod = result.connectMethod;
  } else {
    const result = generateConnectCode(onOpenMethod, onMessageMethod, onErrorMethod, onCloseMethod);
    connectMethod = result.connectMethod;
  }

  return (
    <Text newLines={2} indent={2}>
      {connectMethod}
    </Text>
  );
}