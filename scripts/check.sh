#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

sh skills/harness/scripts/check-layout.sh .
npm run type-check
npm test
for test_file in tests/*.test.sh; do
  [ -f "$test_file" ] && sh "$test_file"
done
npm run proof:check
npm run check:email-template
