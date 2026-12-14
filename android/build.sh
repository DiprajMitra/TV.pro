#!/usr/bin/env bash
#
# Builds the Android app.
#
# The toolchain lives outside the repository — the SDK in ~/android-sdk and
# a JDK 21 in ~/.local/jdk — because both are large and machine-specific.
# This script points Gradle at them, so a fresh checkout builds with one
# command instead of a page of environment setup.
#
# Usage:
#   ./build.sh assembleDebug     a debug APK
#   ./build.sh assembleRelease   a release APK (unsigned unless the keystore
#                                environment variables are set)
#   ./build.sh test              the unit tests
#   ./build.sh installDebug      build and install on a connected device

set -euo pipefail

cd "$(dirname "$0")"

export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk/jdk-21.0.5+11}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"

if [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "No JDK at $JAVA_HOME. Set JAVA_HOME to a JDK 17 or newer." >&2
  exit 1
fi

if [ ! -d "$ANDROID_HOME" ]; then
  echo "No Android SDK at $ANDROID_HOME. Set ANDROID_HOME." >&2
  exit 1
fi

# The SDK location is written to a properties file so the build does not
# depend on the environment being set the same way every time.
mkdir -p ~/.gradle
cat > local.properties <<EOF
sdk.dir=$ANDROID_HOME
EOF

exec ./gradlew "$@"
