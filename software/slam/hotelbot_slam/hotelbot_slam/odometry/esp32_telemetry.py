"""Read wheel speeds from the drive ESP32 over USB serial.

The firmware (hardware/firmware/drive-controller) prints one CSV line every
100 ms after it receives the command `log on`:

    ms,l_target_rpm,l_measured_rpm,l_pwm,r_target_rpm,r_measured_rpm,r_pwm
    123456,30.0,29.4,18,30.0,30.1,19

`ms` is the ESP32's own clock, so we use it for the time step between samples.
The measured RPM is signed by the direction the firmware is driving each wheel.

When the firmware gains the planned signed-Hall-count message, write a parser
for it here that returns the same WheelSample. Nothing else needs to change.
"""

from dataclasses import dataclass

# The header the firmware prints after `log on`. test_hardware_contract.py checks
# it against hardware/firmware/drive-controller/src/main.cpp.
LOG_COLUMNS = ('ms', 'l_target_rpm', 'l_measured_rpm', 'l_pwm',
               'r_target_rpm', 'r_measured_rpm', 'r_pwm')


@dataclass(frozen=True)
class WheelSample:
    esp32_ms: int
    left_rpm: float
    right_rpm: float


def parse_log_line(line):
    """Return a WheelSample for a telemetry CSV line, or None for anything else.

    The serial port also carries the CSV header, status messages and replies to
    commands, so unrecognised lines are expected and simply skipped.
    """
    fields = line.strip().split(',')
    if len(fields) != 7:
        return None
    try:
        return WheelSample(int(fields[0]), float(fields[2]), float(fields[5]))
    except ValueError:  # the header line and partial lines land here
        return None
