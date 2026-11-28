"""A minimal MCP server over stdio, using only the standard library.

VoiceOS starts this program and talks to it with MCP: JSON-RPC 2.0 messages,
one per line, on stdin/stdout. Only four requests matter for a tools-only
server: initialize, tools/list, tools/call and ping. (The official `mcp`
package does the same with a dozen dependencies; this keeps "nothing to
install" for everyone on the team.) Spec: https://modelcontextprotocol.io/specification

Everything we print to stdout must be protocol messages, so logs go to stderr.
"""

import json
import sys
import traceback

PROTOCOL_VERSION = '2025-06-18'
EXPECTED = (ValueError, RuntimeError, ConnectionError, TimeoutError)  # problems worth saying out loud


class Tool:
    def __init__(self, name, description, handler, params=None, read_only=False):
        self.name, self.description, self.handler = name, description, handler
        # name -> description (a required string), or a JSON Schema dict ("optional": True to leave it out)
        self.params = params or {}
        self.read_only = read_only

    def schema(self):
        props, required = {}, []
        for p, d in self.params.items():
            spec = {'type': 'string', 'description': d} if isinstance(d, str) else dict(d)
            if not spec.pop('optional', False):
                required.append(p)
            props[p] = spec
        return {
            'name': self.name,
            'description': self.description,
            'inputSchema': {'type': 'object', 'properties': props, 'required': required},
            'annotations': {'readOnlyHint': self.read_only, 'destructiveHint': False},
        }


class Server:
    def __init__(self, name, version, tools, on_call=None):
        self.info = {'name': name, 'version': version}
        self.tools = {t.name: t for t in tools}
        self.on_call = on_call  # called with (tool name, arguments, reply text, failed) after every call

    def handle(self, request):
        """One JSON-RPC request -> its response (None for notifications)."""
        method, params, rid = request.get('method'), request.get('params') or {}, request.get('id')
        if rid is None:
            return None  # a notification, e.g. notifications/initialized
        if method == 'initialize':
            result = {'protocolVersion': params.get('protocolVersion', PROTOCOL_VERSION),
                      'capabilities': {'tools': {}}, 'serverInfo': self.info}
        elif method == 'ping':
            result = {}
        elif method == 'tools/list':
            result = {'tools': [t.schema() for t in self.tools.values()]}
        elif method == 'tools/call':
            result = self.call(params.get('name'), params.get('arguments') or {})
        else:
            return {'jsonrpc': '2.0', 'id': rid, 'error': {'code': -32601, 'message': f'unknown method {method}'}}
        return {'jsonrpc': '2.0', 'id': rid, 'result': result}

    def call(self, name, arguments):
        tool = self.tools.get(name)
        try:
            if not tool:
                raise ValueError(f'unknown tool {name}')
            text, failed = json.dumps(tool.handler(**arguments)), False
        except EXPECTED as e:  # e.g. "the motors are off": read back to the user as is
            print(f'{name}: {e}', file=sys.stderr)
            text, failed = str(e), True
        except Exception as e:  # a bug: keep the details in the log, still tell the user something true
            print(traceback.format_exc(), file=sys.stderr)
            text, failed = f'Something went wrong in the Posty integration: {e!r}', True
        if self.on_call:
            try:
                self.on_call(name, arguments, text, failed)
            except Exception:  # reporting a call must never break the call itself
                print(traceback.format_exc(), file=sys.stderr)
        return {'content': [{'type': 'text', 'text': text}], 'isError': failed}

    def run(self, stdin=sys.stdin, stdout=sys.stdout):
        for line in stdin:
            if not line.strip():
                continue
            try:
                response = self.handle(json.loads(line))
            except ValueError:
                response = {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32700, 'message': 'parse error'}}
            if response is not None:
                stdout.write(json.dumps(response) + '\n')
                stdout.flush()
