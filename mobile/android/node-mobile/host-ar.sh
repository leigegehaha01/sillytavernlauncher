#!/bin/bash
set -eu
action="${1//T/}"
shift
exec "$TC/bin/llvm-ar" --format=darwin "$action" "$@"
