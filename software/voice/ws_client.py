"""A tiny WebSocket client (RFC 6455) using only the Python standard library.

rosbridge speaks JSON over a WebSocket. Python has no built-in WebSocket
client, and we want this integration to run with a plain `python` and nothing
to install, so this file implements the small part we need: connect, send a
text message, receive text messages, answer pings, close.
"""

import base64
import os
import socket
import ssl
import struct
import threading
import urllib.parse

TEXT, CLOSE, PING, PONG = 0x1, 0x8, 0x9, 0xA


class WebSocket:
    def __init__(self, url, timeout_s=3.0):
        parts = urllib.parse.urlsplit(url)
        secure = parts.scheme == 'wss'
        port = parts.port or (443 if secure else 80)
        sock = socket.create_connection((parts.hostname, port), timeout_s)
        if secure:
            sock = ssl.create_default_context().wrap_socket(sock, server_hostname=parts.hostname)
        path = (parts.path or '/') + (f'?{parts.query}' if parts.query else '')
        key = base64.b64encode(os.urandom(16)).decode()
        sock.sendall((f'GET {path} HTTP/1.1\r\nHost: {parts.hostname}:{port}\r\n'
                      'Upgrade: websocket\r\nConnection: Upgrade\r\n'
                      f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        self.sock, self.buffer = sock, b''
        head = self._read_until(b'\r\n\r\n')
        if b' 101 ' not in head.split(b'\r\n', 1)[0]:
            sock.close()
            raise ConnectionError(f'{url} did not accept a WebSocket connection')
        sock.settimeout(None)
        self.send_lock = threading.Lock()

    def _read_until(self, marker):
        while marker not in self.buffer:
            self._fill()
        head, self.buffer = self.buffer.split(marker, 1)
        return head

    def _read(self, n):
        while len(self.buffer) < n:
            self._fill()
        data, self.buffer = self.buffer[:n], self.buffer[n:]
        return data

    def _fill(self):
        chunk = self.sock.recv(65536)
        if not chunk:
            raise ConnectionError('the robot closed the connection')
        self.buffer += chunk

    def _send(self, opcode, payload):
        # Clients must mask every frame they send (RFC 6455 section 5.3).
        mask = os.urandom(4)
        n = len(payload)
        if n < 126:
            length = struct.pack('!B', 0x80 | n)
        elif n < 1 << 16:
            length = struct.pack('!BH', 0x80 | 126, n)
        else:
            length = struct.pack('!BQ', 0x80 | 127, n)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        with self.send_lock:
            self.sock.sendall(bytes([0x80 | opcode]) + length + mask + masked)

    def send(self, text):
        self._send(TEXT, text.encode())

    def receive(self):
        """The next text message. Raises ConnectionError when the connection ends."""
        message = b''
        while True:
            first, second = self._read(2)
            opcode, n = first & 0x0F, second & 0x7F
            if n == 126:
                n = struct.unpack('!H', self._read(2))[0]
            elif n == 127:
                n = struct.unpack('!Q', self._read(8))[0]
            mask = self._read(4) if second & 0x80 else None
            payload = self._read(n)
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == CLOSE:
                raise ConnectionError('the robot closed the connection')
            if opcode == PING:
                self._send(PONG, payload)
                continue
            if opcode == PONG:
                continue
            message += payload
            if first & 0x80:  # final fragment
                return message.decode()

    def close(self):
        try:
            self._send(CLOSE, b'')
        except OSError:
            pass
        self.sock.close()
