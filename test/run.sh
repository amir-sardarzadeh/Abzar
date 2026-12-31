#!/bin/bash
# test/run.sh <file.mjs> [parts]   Every part gets its own Electron and its own folder; they run at the same time.
# The camera and the microphone are pretended ones, so nobody is filmed. ABZAR_ARGS= (empty) uses the real ones
W=${ABZAR_WORK:-$HOME/AndroidDev/build/abzar}; here=$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd); n=${2:-1}; name=${ABZAR_NAME:-$(basename "$1" .mjs)}; wn=$(cygpath -m "$W" 2>/dev/null || echo "$W")
export ABZAR_RES=${ABZAR_RES:-$wn/res} ABZAR_IN=$wn/test/in ABZAR_WORK=$wn
for k in $(seq 0 $((n-1))); do mkdir -p "$W/test/$name/$k"; ABZAR_PART=$k/$n ABZAR_TEST=$wn/test/$name/$k ABZAR_TEST_FILE="$here/$1" "$W/run/win/electron.exe" ${ABZAR_ARGS---use-fake-device-for-media-stream} "$wn/out" > "$W/test/$name/$k/log.txt" 2>&1 & done; wait
for k in $(seq 0 $((n-1))); do grep -av -e 'cache' -e 'DevTools' -e '^$' "$W/test/$name/$k/log.txt"; done
