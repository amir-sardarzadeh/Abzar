#!/bin/bash
# test/bigrun.sh <name> <program ids with |>   Really starts big programs with a file, on a desktop nobody sees (Windows)
W=${ABZAR_WORK:-$HOME/AndroidDev/build/abzar}; w=$(cygpath -m "$W"); here=$(cygpath -m "$(cd "$(dirname "$0")" && pwd)"); t=$w/test/big-$1; mkdir -p "$t/shots"; rm -f "$t/titles.txt"
export ABZAR_RES=$w/res ABZAR_IN=$w/test/in ABZAR_WORK=$w ABZAR_PROGRAMS=${ABZAR_PROGRAMS:-$w/test/programs-$1} ABZAR_ONLY="^run ($2)\$" ABZAR_TEST=$t ABZAR_TEST_FILE=$here/programs.mjs ELECTRON_ENABLE_LOGGING=file ELECTRON_LOG_FILE=$t/log.txt ABZAR_LOGFILE=$t/result.txt; rm -f "$t/result.txt"
powershell -NoProfile -ExecutionPolicy Bypass -File "$here/unseen.ps1" -Name "abzar-$1" -Titles "$t/titles.txt" -Shots "$t/shots" -Exe "$(cygpath -w "$W/run/win/electron.exe")" -Line "\"$w/out\"" -Seconds ${3:-110}; echo "exit $?"; cat "$t/result.txt"
