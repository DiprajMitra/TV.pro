#!/usr/bin/env bash
#
# Builds the app, puts it on a connected phone, and shows what it did.
#
# The loading-screen bug could only be diagnosed with the real device's
# log: the app was blocked on the main thread before it drew its first
# frame, and nothing on the desktop said so. This script makes that
# loop one command.
#
# Usage:
#   ./device.sh check        is the phone connected and ready?
#   ./device.sh install      build the debug APK and install it
#   ./device.sh run          install, launch, and follow the log
#   ./device.sh log          the app's log since the last crash
#   ./device.sh crash        the last crash, if there was one
#   ./device.sh uninstall    remove the app
#
# A phone that has never been debugged has to be told to trust this
# computer: a prompt appears on the screen with the computer's RSA
# fingerprint, and it has to be accepted. `./device.sh check` says so
# when it sees an unauthorised device.

set -euo pipefail

cd "$(dirname "$0")"

export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk/jdk-21.0.5+11}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"

ADB="$ANDROID_HOME/platform-tools/adb"
PACKAGE="tv.pro.player"
DEBUG_PACKAGE="tv.pro.player.debug"
ACTIVITY="$PACKAGE/.MainActivity"

if [ ! -x "$ADB" ]; then
  echo "No adb at $ADB. Install the Android platform-tools." >&2
  exit 1
fi

# adb is called by path everywhere below, so it does not have to be on the
# PATH — which it is not, by default, on a machine where the SDK was
# unpacked rather than installed.
adb() {
  "$ADB" "$@"
}

# The device the commands go to.
#
# `ANDROID_SERIAL` is honoured if it is set, so a phone can be picked out
# when more than one is plugged in. Otherwise the only device wins.
device_args() {
  if [ -n "${ANDROID_SERIAL:-}" ]; then
    echo "-s $ANDROID_SERIAL"
  fi
}

# The first device adb can see.
#
# An unauthorised phone is reported separately: it is a common enough
# state that "no device" is a confusing thing to be told when the phone
# is plugged in and its screen says "Allow USB debugging?".
first_device() {
  local devices unauthorised
  devices="$(adb devices | awk 'NR>1 && $2=="device" {print $1}')"
  if [ -n "$devices" ]; then
    echo "$devices" | head -1
    return 0
  fi

  unauthorised="$(adb devices | awk 'NR>1 && $2=="unauthorized" {print $1}')"
  if [ -n "$unauthorised" ]; then
    echo "UNAUTHORISED:$unauthorised" >&2
    return 1
  fi

  return 1
}

require_device() {
  local device
  if ! device="$(first_device)"; then
    if [ -n "${ANDROID_SERIAL:-}" ]; then
      echo "The device $ANDROID_SERIAL is not connected." >&2
    else
      echo "No phone is connected." >&2
    fi
    echo >&2
    echo "To connect a phone:" >&2
    echo "  1. Turn on Developer options: Settings > About phone >" >&2
    echo "     tap Build number seven times." >&2
    echo "  2. Settings > Developer options > USB debugging: on." >&2
    echo "  3. Plug the phone into this computer with a data cable." >&2
    echo "  4. Accept the 'Allow USB debugging?' prompt on the phone." >&2
    echo >&2
    exit 1
  fi
  echo "$device"
}

case "${1:-check}" in
  check)
    echo "=== adb ==="
    adb version | head -2
    echo
    echo "=== devices ==="
    adb devices -l
    echo
    if device="$(first_device)"; then
      echo "Ready: $device"
    else
      echo "Not ready. See the instructions above."
    fi
    ;;

  install)
    device="$(require_device)"
    echo "=== building the debug APK ==="
    ./build.sh assembleDebug
    echo
    echo "=== installing on $device ==="
    adb $device install -r app/build/outputs/apk/debug/app-debug.apk
    ;;

  run)
    device="$(require_device)"
    ./build.sh assembleDebug
    adb $device install -r app/build/outputs/apk/debug/app-debug.apk

    # The log is cleared first, so what follows is this run and not the
    # last one — an old crash in the buffer is the single most confusing
    # thing to look at when hunting for a fresh bug.
    adb $device logcat -c
    adb $device shell am force-stop "$DEBUG_PACKAGE"
    adb $device shell monkey -p "$DEBUG_PACKAGE" -c android.intent.category.LAUNCHER 1 >/dev/null

    echo
    echo "=== the app's log ==="
    echo "(Ctrl-C to stop following)"
    sleep 2
    adb $device logcat \
      --pid="$(adb $device shell pidof -s "$DEBUG_PACKAGE" | tr -d '\r')" \
      '*:V' 2>/dev/null || adb $device logcat -v brief '*:V'
    ;;

  log)
    device="$(require_device)"
    adb $device logcat -d -v brief | grep -iE "tv\.pro\.player|AndroidRuntime|FATAL" || true
    ;;

  crash)
    device="$(require_device)"
    adb $device logcat -d -v brief 'AndroidRuntime:E' '*:S' || true
    ;;

  uninstall)
    device="$(require_device)"
    adb $device uninstall "$DEBUG_PACKAGE" || true
    ;;

  *)
    echo "Usage: ./device.sh {check|install|run|log|crash|uninstall}" >&2
    exit 1
    ;;
esac
