"""Pretend ESP32s for the drive bridge tests: the Python mock, and the real firmware protocol code."""

import shutil
import subprocess
from pathlib import Path

import pytest

from hotelbot_slam.drive import protocol_v1 as wire
from hotelbot_slam.drive.mock_esp32 import MockEsp32

HERE = Path(__file__).resolve().parent
FIRMWARE_SRC = HERE.parents[3] / 'hardware' / 'firmware' / 'pi-drive-controller' / 'src'


@pytest.fixture(scope='session')
def firmware_harness(tmp_path_factory):
    """Compile hardware/firmware/pi-drive-controller's protocol code for this PC, or skip."""
    compiler = shutil.which('c++') or shutil.which('g++')
    if not compiler or not FIRMWARE_SRC.is_dir():
        pytest.skip('needs a C++ compiler and hardware/ next to software/')
    flags = subprocess.run(['pkg-config', '--cflags', '--libs', 'libcjson'], capture_output=True, text=True)
    if flags.returncode != 0:
        pytest.skip('needs libcjson-dev (pkg-config libcjson)')
    binary = tmp_path_factory.mktemp('firmware') / 'harness'
    subprocess.run([compiler, '-std=c++17', '-O1', f'-I{FIRMWARE_SRC}', str(HERE / 'firmware_host' / 'harness.cpp'),
                    str(FIRMWARE_SRC / 'protocol.cpp'), str(FIRMWARE_SRC / 'wire.cpp'),
                    *flags.stdout.split(), '-o', str(binary)], check=True)
    return binary


class FirmwareEsp32:
    """The real protocol.cpp/wire.cpp behind the same interface as MockEsp32."""

    FAULT_BITS = {1 << i: name for i, name in enumerate(wire.FAULTS)}

    def __init__(self, binary, boot='hostboot1', calibrated=True):
        args = [str(binary), '--boot', boot] + ([] if calibrated else ['--uncalibrated'])
        self.process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.max = 1200.0
        self.armed, self.targets, self.fault_bits = False, [0.0, 0.0], 0
        self.received = []

    def _run(self, command):
        self.process.stdin.write(command + '\n')
        self.process.stdin.flush()
        out = []
        while True:
            line = self.process.stdout.readline()
            if line.startswith('END '):
                _, armed, left, right, faults = line.split()
                self.armed, self.targets, self.fault_bits = armed == '1', [float(left), float(right)], int(faults)
                return ''.join(out).encode('ascii')
            if not line:
                raise RuntimeError('firmware harness exited')
            out.append(line)

    @staticmethod
    def _ms(now):
        return int(round(now * 1000)) + 1  # the firmware clock never starts at 0

    def receive(self, data, now):
        out = b''
        for line in data.split(b'\n'):
            if line:
                message = wire.decode(line)
                if message is not None:
                    self.received.append(message)
                out += self._run(f'R {self._ms(now)} {line.decode("ascii")}')
        return out

    def tick(self, now):
        return self._run(f'T {self._ms(now)}')

    def advance(self, now):
        self._run(f'T {self._ms(now)}')  # the loop runs, but nothing reaches the Pi

    def faults(self):
        return {name for bit, name in self.FAULT_BITS.items() if self.fault_bits & bit}

    def close(self):
        self.process.stdin.close()
        self.process.wait(timeout=5)


@pytest.fixture(params=['mock', 'firmware'])
def make_esp32(request):
    """make_esp32(boot=..., calibrated=...) -> a pretend ESP32 of the parametrized kind."""
    made = []

    def make(boot='boot1', calibrated=True):
        if request.param == 'mock':
            esp32 = MockEsp32(boot=boot, calibrated=calibrated)
        else:
            esp32 = FirmwareEsp32(request.getfixturevalue('firmware_harness'), boot=boot, calibrated=calibrated)
        made.append(esp32)
        return esp32

    yield make
    for esp32 in made:
        if isinstance(esp32, FirmwareEsp32):
            esp32.close()
