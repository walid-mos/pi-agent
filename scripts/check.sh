#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

sh skills/harness/scripts/check-layout.sh .
npm run type-check
npm test
npm run proof:check
npm run check:email-template
