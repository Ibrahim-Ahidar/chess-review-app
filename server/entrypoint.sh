#!/bin/sh
# Pick the fastest Stockfish build this CPU supports.
if grep -qw avx2 /proc/cpuinfo && grep -qw bmi2 /proc/cpuinfo; then
  export STOCKFISH_PATH=/opt/stockfish/stockfish-avx2
else
  export STOCKFISH_PATH=/opt/stockfish/stockfish-generic
fi
echo "using $STOCKFISH_PATH"
exec "$@"
