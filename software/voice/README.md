# Talk to Posty: the VoiceOS integration

Drive the delivery robot by voice through [VoiceOS](https://www.voiceos.com). Say
"Posty, take this to room B" and Posty drives there, the same as clicking room B in
the control room. Or point at a room on the control-room map and say "Posty, go
there": the control room tells the voice side what your mouse is on.

| You say | Tool | What happens |
|---|---|---|
| "Posty, take this to room B" | `deliver_to` | Nav2 drives Posty to room B |
| "Posty, go there" (pointing at the map) | `send_posty_there` | Drives to the room (or spot) under your mouse |
| "Send it" / "go ahead" (after clicking a room) | `send_posty_there` `target=picked` | Sends the trip you picked on the map |
| "What am I pointing at?" | `what_am_i_pointing_at` | The room under your mouse, and any picked trip |
| "Where's Posty?" / "Is my delivery there yet?" | `where_is_posty` | Nearest room, where it's heading, metres left, motors on or off |
| "Posty, stop!" | `stop_posty` | Cancels the trip and turns the motors off |
| "Posty, go home" | `send_posty_home` | Back to the dock in the north lobby |
| "Where can Posty go?" | `list_destinations` | The named places from `software/map/destinations.json` |

Voice never turns the motors on. A person does that in the control room, the same
safety rule as everywhere else on the robot. Asking for a delivery while they're off
gets "Posty's motors are off…" read back.

## How it works

```
 you ──speech──► VoiceOS ──MCP (stdio)──► posty_voice.py ──rosbridge (WebSocket)──► robot / fake robot
                 picks a tool from        this folder          same topics and Nav2 action
                 the descriptions                              as the control room
```

VoiceOS starts `posty_voice.py` and talks to it with MCP: one JSON message per line.
Each tool's description tells VoiceOS's agent when to use it. The tools talk to the
robot over rosbridge, exactly like the control room. Destinations are in floor-plan
coordinates and are converted with the robot's `/web/alignment`.

Every command, and what Posty said back, is also published on `/web/voice`
(`std_msgs/String`, JSON) so the control room can show it. Judges watching the screen
see a "Posty heard: take this to Room B" banner over the map, a **voice** tab with the
recent commands, and microphone entries in the logbook:

```json
{"tool": "deliver_to", "said": "room b", "ok": true, "place": "Room B",
 "reply": "On my way to Room B, about 14 m away.", "stamp": 1764300000.1}
```

Refusals show too (`"ok": false`, e.g. "motors are off").

## Pointing: what's on screen

VoiceOS hears your words but can't see your screen, and its tools get no screen
context. So the control room sends its own: about once a second (and right after
the mouse moves) it publishes `/web/context` (`std_msgs/String`, JSON, floor-plan
meters):

```json
{"page": "control", "panel": "deliver", "floor": 0, "sent_s": 1764300000.0,
 "cursor": {"x": 19.2, "y": 21.0, "place": "Room B", "idle_s": 1.4},
 "picked": {"x": 19.0, "y": 21.1, "label": "Room B"}}
```

`context.py` reads it. "There" is the mouse if it moved in the last 45 s, else the
trip you picked; a spot within 2.5 m of a named room counts as that room. A corner
of the map shows what "go there" and "send it" mean right now. Two ways it reaches
VoiceOS:

- **Tools.** `send_posty_there` and `what_am_i_pointing_at` read it, and `deliver_to`
  with "there", "here", "this room"... does too.
- **The transcript hook.** Before VoiceOS's agent picks a tool, VoiceOS calls our
  `voiceos_hook_transcript` (hooks are MCP tools with reserved `voiceos_hook_*`
  names; manifest `hooks.transcript` + the `transcript` permission). For anything
  about Posty it returns `additionalContext`: "The mouse is pointing at Room B on the
  map…". It answers from what's already received (the 500 ms budget), and if
  anything goes wrong VoiceOS carries on without it.

## Result cards and the VoiceOS dot

Each tool's result carries a small card for the VoiceOS notch under
`_voiceos_glance` (VoiceOS draws it and hides it from its agent): the trip's
distance and time, where Posty is, the list of places (`glance.py`). While VoiceOS
runs `posty_voice.py`, it says so on `/web/voiceos` every 3 s, and the control
room's voice tab shows a green **VoiceOS** dot.

## Talk to Posty in the control room

The voice tab is a conversation with Posty, on the simulator and the live robot:
click the mic or **hold V** (the browser's speech recognition: Chrome, Edge or
Safari), or type. It runs the same tools as VoiceOS from the browser
(`software/frontend/src/robot/voice.ts`), including "go there", and reads the reply
out loud (the speaker icon turns that off). Commands said to VoiceOS show in the
same thread.

Only the Python standard library is used, so there's nothing to install.

| File | What it does |
|---|---|
| `posty_voice.py` | Entry point: the tools and their descriptions, the transcript hook, plus `try` mode |
| `posty.py` | The robot commands: deliver, go there, where, stop, home; the `/web/voiceos` heartbeat |
| `context.py` | What's on the control-room screen (`/web/context`): what "there" means |
| `glance.py` | Result cards for the VoiceOS notch |
| `places.py` | Place names: "room bee" → `room_b`, and floor plan ⇄ robot map coordinates |
| `rosbridge.py` | A small rosbridge client (topics, services, Nav2 goals) |
| `ws_client.py` | A tiny WebSocket client |
| `mcp_stdio.py` | A minimal MCP server over stdin/stdout |
| `test_posty_voice.py` | Tests, including end to end against the fake robot |
| `fix_voiceos_windows.py` | Fixes the launch command VoiceOS for Windows gives the app (see below) |
| `voiceos.integration.json` | The app as a VoiceOS manifest: tools, phrases, vocabulary, confirmation cards, the hook |

## Test it (Windows, no robot needed)

You need Python 3 and `pip install websockets` for the fake robot. Run each step in its
own terminal, from the repo root.

1. **The fake robot.**
   ```powershell
   py -3 software\frontend\tools\fake_rosbridge.py
   ```
2. **The control room**, to watch Posty move.
   ```powershell
   cd software\frontend; npm run dev
   ```
   Open http://localhost:5173/control?robot=ws://localhost:9090 and **turn the motors on**.
3. **Try the voice commands without VoiceOS:**
   ```powershell
   cd software\voice
   py -3 posty_voice.py try list_destinations
   py -3 posty_voice.py try deliver_to "room b"     # follows the trip until it arrives
   py -3 posty_voice.py try what_am_i_pointing_at   # hover over a room in the control room first
   py -3 posty_voice.py try send_posty_there        # goes to what your mouse is on
   py -3 posty_voice.py try where_is_posty
   py -3 posty_voice.py try stop_posty
   ```
   Each one pops up a "Posty heard…" banner over the map in the control room you
   opened in step 2, and shows in its **voice** tab.
   ```
4. **With VoiceOS:** see [Set up VoiceOS on Windows](#set-up-voiceos-on-windows) below.
5. **Automated tests:**
   ```powershell
   cd software\voice; py -3 -m unittest -v
   ```

**On the real robot,** replace `ws://localhost:9090` with `ws://<pi>:9090` (rosbridge
from `robot.launch.py`).

## Set up VoiceOS on a Mac

1. In VoiceOS: **Settings → Agent Mode → Integrations → Install from folder**, and pick
   this `software/voice` folder. The consent sheet lists Posty's tools and the
   transcript permission (for the pointing hook).
2. **Configure** → Robot address: `ws://localhost:9090` for the fake robot, or
   `ws://<pi>:9090`.
3. Open the control room, turn the motors on, hold VoiceOS's Agent Mode key and say
   "Posty, take this to room B", or point at a room and say "Posty, go there".

After editing anything here, press **Reload** on the Posty integration. It runs
with `python3` (macOS has it once the Xcode command-line tools are installed).

## Set up VoiceOS on Windows

Tested with VoiceOS 0.1.43 for Windows. The website only links the Mac download; the
Windows installer, signed by VoiceOS's company WakoAI Inc., is at
https://api.voiceos.com/delivery/releases/primary/VoiceOS-Installer.exe.

The Windows app has no "add my own server" button, so it takes three steps:

1. **Have VoiceOS make the app.** In **Apps → Custom → Create**, paste:
   > Make an app called Posty that uses my existing local MCP server. Don't write new
   > tools. Run `C:\…\software\voice\posty_voice.py --robot ws://localhost:9090` with
   > Python. It has 7 tools: deliver_to, send_posty_there, what_am_i_pointing_at,
   > where_is_posty, stop_posty, send_posty_home, list_destinations.

   It builds a Posty app with the seven actions and confirmation cards. It then
   says the connection timed out, because it launches the app with
   `/bin/zsh run.sh`, a Mac shell.
2. **Fix the launch command.** Quit VoiceOS from its tray icon (closing the window
   isn't enough), then run `py -3 fix_voiceos_windows.py`. Add `--robot ws://<pi>:9090`
   for the real robot. It backs up VoiceOS's settings first, and also copies this
   folder's `voiceos.integration.json` into the app (all seven tools, the phrases,
   confirmation cards and the pointing hook). `--keep-manifest` skips that.
3. **Start VoiceOS again.** Posty shows as connected. Turn the motors on in the control
   room, hold **Left Ctrl + Left Alt** (Agent Mode) and say "Posty, take this to room B".

If you rebuild Posty with Create, VoiceOS writes the Mac launcher again; repeat step 2.
`voiceos.integration.json` here is the same app as a hand-written manifest, for VoiceOS
builds that offer "Install from folder" (this Windows build didn't show it).

## Status

- **Works in VoiceOS on Windows.** Spoken "deliver to", "where's Posty" and "stop"
  reached the robot (the fake one) through VoiceOS's Agent Mode.
- **Pointing ("go there") and the transcript hook** are tested against the fake robot.
  The hook follows the VoiceOS docs (reserved `voiceos_hook_*` MCP tool), which don't
  spell out its exact wire format for non-SDK servers; if VoiceOS doesn't call it, the
  tools still read `/web/context` themselves.
- **Not yet on the real robot.** Only tested against `tools/fake_rosbridge.py`. It
  drives in straight lines through walls; Nav2 on the robot plans around them.
- **Microphone.** If VoiceOS says the mic has "no usable signal", check Windows
  Settings → Privacy & security → Microphone, and VoiceOS's mic choice.
