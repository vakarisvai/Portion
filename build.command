#!/bin/sh
set -eu
cd "$(dirname "$0")"
bundle=Portion.app
mkdir -p "$bundle/Contents/MacOS"
swiftc -O Source/Portion.swift -o "$bundle/Contents/MacOS/Portion"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
echo "Built Portion.app. Double-click it in Finder."
