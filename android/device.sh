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

# The app's packages and its one activity.
#
# The debug build has a `.debug` suffix on its application id, so the two
# builds install side by side — which is useful, because the release can be
# compared against the debug without either replacing the other.
#
# The activity class is the same in both: the suffix applies to the
# application id, not to the class.
DEBUG_PACKAGE="tv.pro.player.debug"
RELEASE_PACKAGE="tv.pro.player"
ACTIVITY_CLASS="tv.pro.player.MainActivity"

# The package the commands act on. `PACKAGE=release ./device.sh …` picks
# the release build.
PACKAGE="${PACKAGE:-debug}"
case "$PACKAGE" in
  debug) PACKAGE="$DEBUG_PACKAGE" ;;
  release) PACKAGE="$RELEASE_PACKAGE" ;;
  *)
    echo "PACKAGE must be 'debug' or 'release', not '$PACKAGE'." >&2
    exit 1
    ;;
esac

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
#
# adb needs `-s <serial>` to say which device a command is for — the serial
# on its own is not a command, and passing it bare gets you
# "adb: unknown command R58N61B4TVM".
DEVICE_SERIAL=""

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

# adb, aimed at the device.
#
# Every command goes through here, so there is one place that decides
# which device is being talked to.
d() {
  if [ -n "$DEVICE_SERIAL" ]; then
    "$ADB" -s "$DEVICE_SERIAL" "$@"
  else
    "$ADB" "$@"
  fi
}

require_device() {
  if ! DEVICE_SERIAL="$(first_device)"; then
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
    require_device
    echo "=== building the $PACKAGE APK ==="
    if [ "$PACKAGE" = "$DEBUG_PACKAGE" ]; then
      ./build.sh assembleDebug
      apk="app/build/outputs/apk/debug/app-debug.apk"
    else
      ./build.sh assembleRelease
      apk="app/build/outputs/apk/release/app-release.apk"
    fi
    echo
    echo "=== installing on $DEVICE_SERIAL ==="
    d install -r "$apk"
    ;;

  run)
    require_device
    if [ "$PACKAGE" = "$DEBUG_PACKAGE" ]; then
      ./build.sh assembleDebug
      apk="app/build/outputs/apk/debug/app-debug.apk"
    else
      ./build.sh assembleRelease
      apk="app/build/outputs/apk/release/app-release.apk"
    fi
    d install -r "$apk"

    # The log is cleared first, so what follows is this run and not the
    # last one — an old crash in the buffer is the single most confusing
    # thing to look at when hunting for a fresh bug.
    d logcat -c
    d shell am force-stop "$PACKAGE"

    echo
    echo "=== launching ==="
    # `-W` waits for the first frame and reports how long it took. That
    # number is what the loading-screen bug was measured by.
    d shell am start -W -n "$PACKAGE/$ACTIVITY_CLASS" 2>&1 | grep -E "TotalTime|Status|Error" || true

    echo
    echo "=== the app's log ==="
    echo "(Ctrl-C to stop following)"
    sleep 2
    pid="$(d shell pidof -s "$PACKAGE" | tr -d '\r')"
    if [ -n "$pid" ]; then
      d logcat --pid="$pid" '*:V'
    else
      echo "The app is not running — it may have crashed. The log:"
      d logcat -d -v brief 'AndroidRuntime:E' '*:S'
    fi
    ;;

  log)
    require_device
    d logcat -d -v brief | grep -iE "tv\.pro\.player|AndroidRuntime|FATAL" || true
    ;;

  crash)
    require_device
    d logcat -d -v brief 'AndroidRuntime:E' '*:S' || true
    ;;

  uninstall)
    require_device
    d uninstall "$PACKAGE" || true
    ;;

  *)
    echo "Usage: ./device.sh {check|install|run|log|crash|uninstall}" >&2
    exit 1
    ;;
esac
