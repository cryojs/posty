"""Talk to Posty: a VoiceOS integration that drives the delivery robot by voice.

VoiceOS (https://www.voiceos.com) runs this program as a custom integration.
Each tool below becomes something you can say; VoiceOS's agent reads the
descriptions to decide which tool fits what you said. The control room tells
us what's on screen (/web/context), so "Posty, go there" works while you point
at the map.

Install it in VoiceOS (Mac): Settings -> Agent Mode -> Integrations -> Install from
folder, and pick this folder (voiceos.integration.json). Windows: see README.md.

Try a tool without VoiceOS:
    py -3 posty_voice.py try deliver_to "room b"
    py -3 posty_voice.py try send_posty_there        # whatever the mouse is on in the control room
    py -3 posty_voice.py try where_is_posty
"""

import argparse
import json
import os
import sys
import threading
import time

from mcp_stdio import Server, Tool
from posty import Posty

HOOK_TRANSCRIPT = 'voiceos_hook_transcript'


def tools(posty):
    places = ', '.join(posty.places.names())
    return [
        Tool('deliver_to', 'Send Posty, the delivery robot, to deliver something to a named place in the '
             'building. Use when the user says things like "Posty, take this to room B", "deliver this to '
             f'the atrium" or "send Posty to hall C". Places: {places}, plus any landmark saved on the '
             "robot's map in the control room (e.g. 'the whiteboard'; list_destinations names them). "
             'If they say "there", "here" or "this room" instead of a name, use send_posty_there.',
             posty.deliver_to, {'destination': f'where to go, e.g. "room B" or a saved landmark. One of: {places}, or a landmark'}),
        Tool('send_posty_there', 'Send Posty, the delivery robot, to the spot the user is pointing at with '
             'the mouse on the control-room map, or to the trip they picked by clicking the map. Use when '
             'they say "Posty, go there", "take this here", "send it to this room", "go where I\'m '
             'pointing", or "send it" / "go ahead" after picking a room on the map.',
             posty.go_there, {'target': {
                 'type': 'string', 'enum': ['pointer', 'picked'], 'optional': True,
                 'description': '"pointer" (default): where the mouse is. "picked": the trip already '
                                'picked on the map, for "send it" or "go ahead".'}}),
        Tool('what_am_i_pointing_at', 'What the user is looking at in the Posty control room: the room '
             'under the mouse on the map and any trip picked but not sent. Use when they ask "what am I '
             'pointing at?", "what\'s this room?" or "which room is that?".', posty.whats_on_screen,
             read_only=True),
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
        # VoiceOS hook (hooks are MCP tools with reserved voiceos_hook_* names, hidden from its agent):
        # tells the agent what's on the control-room screen before it picks a tool.
        Tool(HOOK_TRANSCRIPT, 'VoiceOS transcript hook: adds what the Posty control room is showing.',
             posty.hook_transcript, {'transcript': {'type': 'string', 'optional': True},
                                     'frontmostApp': {'type': ['string', 'object', 'null'], 'optional': True}},
             read_only=True),
    ]


def main():
    parser = argparse.ArgumentParser(description='Talk to Posty: VoiceOS integration (MCP over stdio).')
    parser.add_argument('--robot', default=os.environ.get('POSTY_ROBOT_URL', 'ws://localhost:9090'),
                        help="rosbridge on the robot (default: $POSTY_ROBOT_URL or ws://localhost:9090)")
    parser.add_argument('command', nargs='*', help='"try <tool> [argument]" runs one tool and prints the result')
    args = parser.parse_args()

    posty = Posty(args.robot)
    server = Server('posty', '1.1', tools(posty), on_call=posty.announce)
    if args.command[:1] == ['try']:
        name, *rest = args.command[1:] or ['list_destinations']
        params = list(server.tools[name].params) if name in server.tools else []
        result = server.call(name, dict(zip(params, rest)))
        if result['isError']:
            print('ERROR: ' + result['content'][0]['text'])
            sys.exit(1)
        print(json.dumps(json.loads(result['content'][0]['text']), indent=2))
        follow_trip(posty)
        return
    names = [t for t in server.tools if not t.startswith('voiceos_hook_')]
    threading.Thread(target=posty.keep_in_touch, args=(names,), daemon=True).start()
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
