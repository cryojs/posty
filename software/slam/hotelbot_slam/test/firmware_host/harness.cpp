// Runs the drive ESP32's real protocol code (hardware/firmware/pi-drive-controller/src
// protocol.cpp and wire.cpp) on the PC, with simulated wheels, so the Pi bridge can be
// tested against the firmware itself. Mirrors receive() and updateController() in main.cpp.
//
// Usage: harness [--uncalibrated] [--boot <id>]
// stdin, one command per line:   R <ms> <json frame>   a frame arrives from the Pi
//                                T <ms>                 one control step
//                                D                      USB unplugged
// stdout: the ESP32's output lines, then "END <armed> <left target> <right target> <fault bits>".
#include <cmath>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <string>

#include "protocol.h"

using namespace hotelbot;

namespace {
constexpr unsigned kTransitions = 90;
constexpr float kMaxDegPerSecond = 1200.f;
constexpr float kLagSeconds = 0.15f;

Protocol protocol({kTransitions, kTransitions, kMaxDegPerSecond, false});
char outgoing[640];
const char* bootId = "hostboot1";
uint16_t wheelFaults = 0;
double speed[2] = {0, 0};
double position[2] = {0, 0};
uint64_t lastStepAt = 0;
uint64_t lastStateAt = 0;
bool stateSent = false;

Feedback feedback() {
  Feedback f;
  f.left = {static_cast<int64_t>(std::llround(position[0] * kTransitions / 360.0)), static_cast<float>(speed[0])};
  f.right = {static_cast<int64_t>(std::llround(position[1] * kTransitions / 360.0)), static_cast<float>(speed[1])};
  f.faults = wheelFaults;
  return f;
}

void send(int length) {
  if (length > 0) std::fwrite(outgoing, 1, length, stdout);
}

void receive(uint64_t now, const char* line) {
  Frame frame;
  if (!parseFrame(line, frame)) return;
  const Reply reply = protocol.accept(frame, now, feedback());
  if (reply.type != Reply::Type::State) {
    send(formatReply(outgoing, sizeof(outgoing), reply, frame, bootId, false, kMaxDegPerSecond));
  }
}

void step(uint64_t now) {
  const double dt = lastStepAt ? (now - lastStepAt) / 1000.0 : 0;
  lastStepAt = now;
  protocol.tick(now, feedback());
  const Targets target = protocol.targets();
  const double k = dt ? 1 - std::exp(-dt / kLagSeconds) : 0;
  const double targets[2] = {target.left, target.right};
  for (int i = 0; i < 2; ++i) {
    speed[i] += (targets[i] - speed[i]) * k;
    position[i] += speed[i] * dt;
  }
  if (protocol.hasSession() && (!stateSent || now - lastStateAt >= kStatePeriodMs)) {
    stateSent = true;
    lastStateAt = now;
    send(formatState(outgoing, sizeof(outgoing), protocol, feedback(), bootId, now));
  }
}
}  // namespace

int main(int argc, char** argv) {
  // harness [--uncalibrated] [--boot <id>]
  for (int i = 1; i < argc; ++i) {
    if (!std::strcmp(argv[i], "--uncalibrated")) wheelFaults = Uncalibrated;
    else if (!std::strcmp(argv[i], "--boot") && i + 1 < argc) bootId = argv[++i];
  }
  std::string line;
  while (std::getline(std::cin, line)) {
    unsigned long long ms = 0;
    int offset = 0;
    if (line[0] == 'R' && std::sscanf(line.c_str(), "R %llu %n", &ms, &offset) == 1) {
      receive(ms, line.c_str() + offset);
    } else if (line[0] == 'T' && std::sscanf(line.c_str(), "T %llu", &ms) == 1) {
      step(ms);
    } else if (line[0] == 'D') {
      protocol.disconnect();
    }
    const Targets t = protocol.targets();
    std::printf("END %d %.2f %.2f %u\n", protocol.armed(), t.left, t.right, protocol.faults());
    std::fflush(stdout);
  }
}
