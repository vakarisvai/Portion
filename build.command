#!/bin/sh
set -eu
cd "$(dirname "$0")"
bundle=Portion.app
mkdir -p "$bundle/Contents/MacOS"
swiftc -O Source/Portion.swift Source/HouseholdJournal.swift -o "$bundle/Contents/MacOS/Portion"
revision=${PORTION_BUILD_REVISION:-}
if [ -z "$revision" ] && [ -e .git ]; then revision=$(git rev-parse --verify HEAD); fi
if [ -n "$revision" ]; then
    printf '%s\n' "$revision" > "$bundle/Contents/Resources/build-revision"
else
    rm -f "$bundle/Contents/Resources/build-revision"
fi
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
echo "Built Portion.app. Double-click it in Finder."
