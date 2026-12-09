#!/bin/sh
set -eu
package_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
temp_dir=$(mktemp -d)
trap 'rm -rf "$temp_dir"' EXIT HUP INT TERM
swiftc -o "$temp_dir/connection-smoke" "$package_dir/Sources/TailnetViewer/Connection.swift" "$package_dir/Tests/ConnectionSmoke.swift"
"$temp_dir/connection-smoke" "$@"
