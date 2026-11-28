"""Talk to Posty: a VoiceOS integration that drives the delivery robot by voice.

VoiceOS (https://www.voiceos.com) runs this program as a custom integration.
Each tool below becomes something you can say; VoiceOS's agent reads the
descriptions to decide which tool fits what you said.

Add it in VoiceOS: Settings -> Integrations -> Custom Integrations -> Add,
name "Posty", launch command:
    py -3 C:\\path\\to\\software\\voice\\posty_voice.py --robot ws://<pi>:9090

Try a tool without VoiceOS:
    py -3 posty_voice.py try deliver_to "room b"
    py -3 posty_voice.py try where_is_posty
"""

import argparse
import json
import os
import sys
import time

from mcp_stdio import Server, Tool
from posty import Posty


def tools(posty):
    places = ', '.join(posty.places.names())
    return [
        Tool('deliver_to', 'Send Posty, the delivery robot, to deliver something to a named place in the '
             'building. Use when the user says things like "Posty, take this to room B", "deliver this to '
             f'the atrium" or "send Posty to hall C". Places: {places}.',
             posty.deliver_to, {'destination': f'where to go, e.g. "room B". One of: {places}'}),
        Tool('where_is_posty', 'Where Posty, the delivery robot, is right now, where it is driving to, how '
             'far it has left, and whether its motors are on. Use when the user asks "where\'s Posty?", '
             '"is my delivery there yet?" or "what is Posty doing?".', posty.where, read_only=True),
        Tool('stop_posty', 'Stop Posty, the delivery robot, immediately: cancels its trip and turns its '
             'motors off. Use when the user says "Posty, stop", "stop the robot" or "cancel the delivery".',
             posty.stop),
        Tool('send_posty_home', 'Send Posty, the delivery robot, back to its dock in the north lobby. Use '
             'when the user says "Posty, go home", "come back" or "return to base".', posty.go_home),
        Tool('list_destinations', 'The places Posty, the delivery robot, can deliver to. Use when the user '
             'asks "where can Posty go?" or "which rooms can it deliver to?".', posty.destinations,
             read_only=True),
    ]


def main():
    parser = argparse.ArgumentParser(description='Talk to Posty: VoiceOS integration (MCP over stdio).')
    parser.add_argument('--robot', default=os.environ.get('POSTY_ROBOT_URL', 'ws://localhost:9090'),
                        help="rosbridge on the robot (default: $POSTY_ROBOT_URL or ws://localhost:9090)")
    parser.add_argument('command', nargs='*', help='"try <tool> [argument]" runs one tool and prints the result')
    args = parser.parse_args()

    posty = Posty(args.robot)
    server = Server('posty', '1.0', tools(posty), on_call=posty.announce)
    if args.command[:1] == ['try']:
        name, *rest = args.command[1:] or ['list_destinations']
        params = list(server.tools[name].params) if name in server.tools else []
        result = server.call(name, dict(zip(params, rest)))
        print(json.dumps(json.loads(result['content'][0]['text']), indent=2)
              if not result['isError'] else 'ERROR: ' + result['content'][0]['text'])
        if result['isError']:
            sys.exit(1)
        follow_trip(posty)
        return
    print(f'Posty voice integration ready; robot at {args.robot}', file=sys.stderr)
    server.run()


def follow_trip(posty):
    """In "try" mode, keep reporting until a delivery we just started ends (Ctrl+C to quit)."""
    try:
        while posty.trip and posty.trip['state'] == 'driving':
            time.sleep(2)
            print(posty.where()['message'])
        if posty.trip:
            print(f"Trip to {posty.trip['place']}: {posty.trip['state']}.")
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
