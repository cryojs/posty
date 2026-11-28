#!/bin/bash
# Download the Freiburg 2D SLAM benchmark logs and their hand-checked relations
# (Kuemmerle et al. 2009, http://ais.informatik.uni-freiburg.de/slamevaluation/).
set -e
DEST=${1:-$HOME/hotelslam_runs/datasets}
mkdir -p "$DEST" && cd "$DEST"
for name in intel aces mit-csail fr079; do
  for ext in clf relations; do
    [ -f "$name.$ext" ] || curl -sSfO "http://ais.informatik.uni-freiburg.de/slamevaluation/datasets/$name.$ext"
  done
done
ls -lh "$DEST"
