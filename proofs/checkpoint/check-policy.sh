#!/bin/sh
# Check the laws and verify that Pi imports the JavaScript emitted from the proven source.
set -eu
cd "$(dirname "$0")"
export BEND_NO_TELEMETRY=1

# policy.mjs carries the compiler's JavaScript runtime, which changes between Bend releases, so it is the output of
# this release only. Moving to another release is a commit of its own: change this line, run
# bend policy.bend -o policy.mjs in this directory and review the diff.
BEND_VERSION=2.0.41

installed=$(bend version)
if [ "$installed" != "bend $BEND_VERSION" ]; then
	echo "The checkpoint policy is compiled with Bend $BEND_VERSION, but bend on PATH is '$installed'. Install Bend $BEND_VERSION (https://github.com/bendlang/bend/releases/tag/v$BEND_VERSION) and run this check again." >&2
	exit 1
fi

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
