"""Point VoiceOS (Windows) at posty_voice.py after its "Create" builder made a Posty app.

VoiceOS for Windows has no "add my own server" button. Its Create builder makes
a Posty app fine, but always launches it with `/bin/zsh run.sh`, a Mac shell,
so on Windows it dies at once ("connection timed out"). This rewrites that
launch command in VoiceOS's settings to run posty_voice.py with this Python.

Quit VoiceOS first (tray icon -> Quit; closing the window is not enough), then:
    py -3 fix_voiceos_windows.py [--robot ws://<pi>:9090]
and start VoiceOS again. A backup of the settings is written next to them.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

CONFIG = Path(os.environ.get('APPDATA', '')) / 'VoiceOS' / 'config.json'
SCRIPT = Path(__file__).resolve().parent / 'posty_voice.py'


def voiceos_running():
    out = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq VoiceOS.exe'], capture_output=True, text=True).stdout
    return 'VoiceOS.exe' in out


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--robot', default='ws://localhost:9090', help='rosbridge on the robot')
    args = parser.parse_args()
    if not CONFIG.exists():
        sys.exit(f'No VoiceOS settings at {CONFIG}. Is VoiceOS installed and opened once?')
    if voiceos_running():
        sys.exit('VoiceOS is still running and would overwrite the change. Quit it from the tray icon first.')

    settings = json.loads(CONFIG.read_text(encoding='utf-8'))
    posty = [s for s in settings.get('customMcpServers', []) if s.get('name') == 'Posty']
    if not posty:
        sys.exit('No Posty app in VoiceOS yet. Make one with Apps -> Custom -> Create first (see README).')

    backup = CONFIG.with_name(f'config.json.before-posty-fix-{time.strftime("%Y%m%d-%H%M%S")}')
    shutil.copy2(CONFIG, backup)
    launch = {'command': sys.executable, 'args': [str(SCRIPT), '--robot', args.robot]}
    keep = posty[-1]  # the newest; older duplicates are switched off so the agent sees one Posty
    for server in posty:
        if server is keep:
            server.update(launch, enabled=True)
        else:
            server['enabled'] = False
    for app in settings.get('installedIntegrations', []):
        if app.get('serverId') == keep['id']:
            app['manifest']['runtime'] = {'kind': 'local-mcp', **launch}
            app['enabled'] = True
    CONFIG.write_text(json.dumps(settings, indent=2), encoding='utf-8')
    print(f'Posty now starts with: {sys.executable} {SCRIPT} --robot {args.robot}')
    print(f'Backup of the old settings: {backup}')
    print('Start VoiceOS again; Apps -> Custom should show Posty connected.')


if __name__ == '__main__':
    main()
