#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

for test_file in extensions/*/*.test.ts; do
  case "$test_file" in
    extensions/look/index.test.ts) continue ;; # Requires the local Pi terminal environment. Run npm run test:terminal.
  esac
  set -- "$@" "$test_file"
done
exec node --test "$@"
