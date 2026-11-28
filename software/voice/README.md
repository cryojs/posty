# Talk to Posty: the VoiceOS integration

Drive the delivery robot by voice through [VoiceOS](https://www.voiceos.com). Say
"Posty, take this to room B" and Posty drives there, the same as clicking room B in
the control room.

| You say | Tool | What happens |
|---|---|---|
| "Posty, take this to room B" | `deliver_to` | Nav2 drives Posty to room B |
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

Only the Python standard library is used, so there's nothing to install.

| File | What it does |
|---|---|
| `posty_voice.py` | Entry point: the five tools and their descriptions, plus `try` mode |
| `posty.py` | The robot commands: deliver, where, stop, home |
| `places.py` | Place names: "room bee" → `room_b`, and floor plan ⇄ robot map coordinates |
| `rosbridge.py` | A small rosbridge client (topics, services, Nav2 goals) |
| `ws_client.py` | A tiny WebSocket client |
| `mcp_stdio.py` | A minimal MCP server over stdin/stdout |
| `test_posty_voice.py` | Tests, including end to end against the fake robot |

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
   py -3 posty_voice.py try where_is_posty
   py -3 posty_voice.py try stop_posty
   ```
4. **With VoiceOS:** go to Settings → Integrations → Custom Integrations → Add. Use the name
   `Posty` and this launch command:
   ```
   py -3 C:\Users\<you>\...\tx26-delivery-bot\software\voice\posty_voice.py --robot ws://localhost:9090
   ```
   Then say "Posty, take this to room B". VoiceOS keeps the integration running, and
   its log view shows what `posty_voice.py` prints on stderr.
5. **Automated tests:**
   ```powershell
   cd software\voice; py -3 -m unittest -v
   ```

**On the real robot,** replace `ws://localhost:9090` with `ws://<pi>:9090` (rosbridge
from `robot.launch.py`).

## Not checked yet

- **VoiceOS itself.** The integration follows VoiceOS's documented custom-MCP path
  and the MCP spec, and it's tested with an MCP client that speaks the same
  protocol. It hasn't run inside the VoiceOS app. VoiceOS's docs are Mac-first,
  so confirm custom integrations work on Windows.
- **Confirmation cards.** VoiceOS shows these before "acting" tools only for
  integrations installed with a manifest folder. This one uses the simpler
  custom-integration path.
