import time
import sys
import os
import contextlib
import pytest
import requests
import threading
from websockets.sync.server import serve

module_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../python/test/temp/snapshotTestResult/client_hoppscotch'))

microcks_test_endpoint = 'http://microcks:8080/api/tests'

# Add this directory to sys.path if it isn’t already there.
if module_path not in sys.path:
    sys.path.insert(0, module_path)

from client import HoppscotchEchoWebSocketClient

def wait_until(predicate, timeout=10):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(0.1)
    return predicate()

class EchoServer:
    """Echo WebSocket server that records the connections it accepts.

    `connections` keeps every accepted connection in order, while
    `active` holds only the ones still open, so tests can tell a
    fresh reconnect apart from a stale worker that never exited.
    """

    def __init__(self):
        self.connections = []
        self.active = []
        self._lock = threading.Lock()

    def handler(self, websocket):
        with self._lock:
            self.connections.append(websocket)
            self.active.append(websocket)
        try:
            for message in websocket:
                websocket.send(message)
        finally:
            with self._lock:
                self.active.remove(websocket)

@contextlib.contextmanager
def running_echo_server(process_request=None):
    """Run an EchoServer on an ephemeral localhost port.

    Yields the server recorder and the bound port. The optional
    `process_request` hook is passed through to `serve()` so a test
    can pause a handshake mid-flight.
    """
    echo = EchoServer()
    serve_kwargs = {}
    if process_request is not None:
        serve_kwargs['process_request'] = process_request
    with serve(echo.handler, "127.0.0.1", 0, **serve_kwargs) as server:
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            yield echo, server.socket.getsockname()[1]
        finally:
            server.shutdown()
            server_thread.join(timeout=5)

def test_hoppscotch_client_receives_message():
    # Instantiate the client using the default URL.
    client = HoppscotchEchoWebSocketClient('ws://microcks-async-minion:8081/api/ws/Hoppscotch+Echo+WebSocket+Server/1.0.0/sendTimeStampMessage')

    received_messages = []
    expected_message = "GMT+0000 (Coordinated Universal Time)"

    def message_handler(message):
        received_messages.append(message)

    client.register_message_handler(message_handler)

    client.connect()

    # Wait up to 10 seconds for a message to be received.
    timeout = 10  # seconds
    start_time = time.time()
    while not received_messages and (time.time() - start_time < timeout):
        time.sleep(0.1)

    # Close the connection.
    client.close()

    assert expected_message in received_messages[0], (
        f"Expected message '{expected_message}' but got '{received_messages[0]}'"
    )

def test_hoppscotch_client_sends_message():
    port = 8083
    expected_outgoing_message = "Sending acceptance test message to Microcks."

    # payload for trigger Microcks test
    payload = {
        "serviceId": "Hoppscotch Echo WebSocket Server:1.0.0",
        "testEndpoint": "ws://websocket-acceptance-tester-py:8083/ws",
        "runnerType": "ASYNC_API_SCHEMA",
        "timeout": 30000,
        "filteredOperations": ["RECEIVE handleEchoMessage"]
    }
    
    server_ready = threading.Event()
    server_instance = None  # Will hold reference to server for shutdown
    
    # Create WebSocket server handler
    def handler(websocket):
        ###############
        #
        # Most important part of test where we test clients send message
        #
        ###############
        HoppscotchEchoWebSocketClient.send_echo_message_static(expected_outgoing_message, websocket)

    def run_server():
        nonlocal server_instance
        with serve(handler, "0.0.0.0", port) as server:
            server_instance = server
            server_ready.set()
            # serve_forever() blocks until shutdown() is called from another thread
            server.serve_forever()

    # Start the WebSocket server in background thread
    server_thread = threading.Thread(target=run_server, daemon=True)
    server_thread.start()
    server_ready.wait(timeout=5)
    time.sleep(1)  # Give server time to start

    try:
        # Start test in Microcks
        response = requests.post(microcks_test_endpoint, json=payload)
        response.raise_for_status()
        response_data = response.json()
        test_id = response_data.get('id')

        # Poll Microcks for result
        success = False
        for _ in range(30):
            result = requests.get(f"{microcks_test_endpoint}/{test_id}").json()
            print("Polling Microcks:", result)
            if result.get("success") is True:
                success = True
                break
            time.sleep(2)
        
        assert success, f"Microcks test {test_id} did not succeed"
    
    finally:
        # Cleanup: shutdown server and wait for thread
        if server_instance:
            server_instance.shutdown()  # This stops serve_forever()
        server_thread.join(timeout=5)

def test_hoppscotch_client_reconnects_after_close():
    # Regression test: close() sets the client's stop event, so a later
    # connect() on the same instance must start from fresh connection
    # state. Reusing the set event makes the new worker thread exit
    # immediately (the client silently never reconnects), and merely
    # clearing the shared event lets a previous worker that has not
    # exited yet run against the new connection's app. Each connection
    # therefore gets its own stop event and app.
    with running_echo_server() as (echo, port):
        client = HoppscotchEchoWebSocketClient(f"ws://127.0.0.1:{port}")
        received_messages = []
        client.register_message_handler(received_messages.append)

        try:
            client.connect()
            assert wait_until(lambda: len(echo.connections) == 1), \
                "Client did not establish the first connection"
            first_stop_event = client._stop_event
            first_ws_app = client.ws_app

            # Two close/connect cycles: reconnecting must work every
            # time, not just once, and must leave exactly one live
            # connection (a stale worker driving the new app would
            # surface as a second connection or a broken echo).
            for cycle in (2, 3):
                client.close()
                assert wait_until(lambda: len(echo.active) == 0), \
                    "Server did not observe the client disconnecting"

                client.connect()
                assert wait_until(lambda: len(echo.connections) == cycle), \
                    "Client did not reconnect after close()"
                assert wait_until(lambda: len(echo.active) == 1), \
                    "Expected exactly one live connection after reconnecting"

                # The reconnected client must run on fresh state: the
                # previous connection's stop event stays set, so its
                # worker can never pick up this connection.
                assert client._stop_event is not first_stop_event, \
                    "Reconnect reused the previous connection's stop event"
                assert first_stop_event.is_set(), \
                    "Previous connection's stop event was cleared on reconnect"
                assert client.ws_app is not first_ws_app, \
                    "Reconnect reused the previous connection's app"
                first_stop_event = client._stop_event
                first_ws_app = client.ws_app

                message = f"reconnect-check-{cycle}"
                client.send_echo_message(message)
                assert wait_until(lambda: message in received_messages), \
                    "Client did not receive the echoed message after reconnecting"
        finally:
            client.close()

def test_hoppscotch_client_rapid_reconnect_leaves_no_orphans():
    # A worker retired while run_forever is still starting up must not
    # open a connection afterwards: close() targets the current app, so
    # a late-starting worker on a retired app would leave an orphaned
    # connection behind. Hammer close()/connect() without waiting for
    # disconnects and verify the server ends up with exactly one live
    # connection, and none after the final close().
    with running_echo_server() as (echo, port):
        client = HoppscotchEchoWebSocketClient(f"ws://127.0.0.1:{port}")
        received_messages = []
        client.register_message_handler(received_messages.append)

        try:
            client.connect()
            assert wait_until(lambda: len(echo.active) == 1), \
                "Client did not establish the first connection"

            for _ in range(10):
                client.close()
                client.connect()

            assert wait_until(lambda: len(echo.active) == 1), \
                "Expected exactly one live connection after rapid reconnects"
            # Give any late-starting retired worker a chance to surface.
            time.sleep(1)
            assert len(echo.active) == 1, \
                f"Orphaned connection(s) left behind: {len(echo.active)} active"

            client.send_echo_message("rapid-reconnect-check")
            assert wait_until(lambda: "rapid-reconnect-check" in received_messages), \
                "Client did not receive the echoed message after rapid reconnects"

            client.close()
            assert wait_until(lambda: len(echo.active) == 0), \
                "Server did not observe the client disconnecting"
            time.sleep(1)
            assert len(echo.active) == 0, \
                "A retired worker reopened a connection after close()"
        finally:
            client.close()

def test_hoppscotch_client_retired_mid_handshake_closes_cleanly():
    # Deterministic version of the rapid-reconnect race: pause the
    # second handshake on the server, retire that connection while its
    # handshake is still in flight, then release the handshake. The
    # retired worker must shut its connection down (not orphan it),
    # and the replacement connection must keep working.
    lock = threading.Lock()
    handshake_count = 0
    handshake_paused = threading.Event()
    release_handshake = threading.Event()
    barrier_expired = threading.Event()

    def process_request(connection, request):
        nonlocal handshake_count
        with lock:
            handshake_count += 1
            count = handshake_count
        if count == 2:
            handshake_paused.set()
            # Bounded wait so failure cleanup can proceed, but record
            # expiry: if the barrier times out, the handshake would be
            # accepted normally and the test could pass without ever
            # exercising mid-handshake retirement.
            if not release_handshake.wait(timeout=30):
                barrier_expired.set()
        return None

    with running_echo_server(process_request=process_request) as (echo, port):
        client = HoppscotchEchoWebSocketClient(f"ws://127.0.0.1:{port}")
        received_messages = []
        client.register_message_handler(received_messages.append)

        try:
            client.connect()
            assert wait_until(lambda: len(echo.active) == 1), \
                "Client did not establish the first connection"

            client.close()
            assert wait_until(lambda: len(echo.active) == 0), \
                "Server did not observe the client disconnecting"

            # Second connect: its handshake pauses inside
            # process_request, so the worker is deterministically
            # mid-handshake when we retire it.
            client.connect()
            assert handshake_paused.wait(timeout=10), \
                "Second handshake did not reach the barrier"

            client.close()
            client.connect()

            release_handshake.set()
            assert not barrier_expired.is_set(), \
                "Handshake barrier expired before retirement; mid-handshake overlap was not exercised"

            # The retired handshake completes and must close itself;
            # only the replacement connection stays live.
            assert wait_until(lambda: len(echo.connections) == 3), \
                "Retired handshake did not complete after release"
            assert wait_until(lambda: len(echo.active) == 1), \
                "Retired mid-handshake connection was not closed"

            client.send_echo_message("mid-handshake-retire-check")
            assert wait_until(lambda: "mid-handshake-retire-check" in received_messages), \
                "Replacement connection did not echo after mid-handshake retire"

            client.close()
            assert wait_until(lambda: len(echo.active) == 0), \
                "Server did not observe the final disconnect"
        finally:
            release_handshake.set()
            client.close()

def test_hoppscotch_client_replaced_connection_callbacks_are_ignored(capsys):
    # A replaced connection's late error/close callbacks must not reach
    # the user's handlers or print "Disconnected" while the new
    # connection is live: on_error/on_close are guarded by the same
    # per-connection stop event as on_open/on_message.
    with running_echo_server() as (echo, port):
        client = HoppscotchEchoWebSocketClient(f"ws://127.0.0.1:{port}")
        errors = []
        client.register_error_handler(errors.append)

        try:
            client.connect()
            assert wait_until(lambda: len(echo.active) == 1), \
                "Client did not establish the first connection"
            retired_app = client.ws_app

            client.close()
            assert wait_until(lambda: len(echo.active) == 0), \
                "Server did not observe the client disconnecting"
            client.connect()
            assert wait_until(lambda: len(echo.active) == 1), \
                "Client did not reconnect after close()"

            # Drain anything the first connection legitimately printed
            # or reported before it was replaced.
            capsys.readouterr()
            errors.clear()

            retired_app.on_error(retired_app, Exception("late error"))
            retired_app.on_close(retired_app, 1006, "late close")

            assert errors == [], \
                f"Replaced connection delivered an error to the user handler: {errors}"
            assert "Disconnected" not in capsys.readouterr().out, \
                "Replaced connection printed Disconnected while the new connection is live"
        finally:
            client.close()
