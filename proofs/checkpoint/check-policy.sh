#!/bin/sh
# Check the laws and verify that Pi imports the JavaScript emitted from the proven source.
set -eu
cd "$(dirname "$0")"

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
if ! bend proof.bend --verdict > "$scratch/verdict" || ! grep -Fx 'ALL PROOFS CHECK' "$scratch/verdict"; then
	cat "$scratch/verdict" >&2
	exit 1
fi
bend policy.bend -o "$scratch/policy.mjs"
if ! cmp "$scratch/policy.mjs" policy.mjs; then
	echo 'The checkpoint policy differs from the compiler output. Run bend policy.bend -o policy.mjs in this directory and review the diff.' >&2
	exit 1
fi
