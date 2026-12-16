#!/bin/sh
set -eu

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

[ "$#" -ge 3 ] || fail 'Usage: launch-agent.sh split|orchestrator|tab NAME PROGRAM [ARG ...]'
placement=$1
name=$2
shift 2
[ -n "$name" ] && [ -n "$1" ] || fail 'Give the agent a name and a program.'
# An orchestrator is a split child the dock pins above the other sub-agents; the label is what tells it apart.
role=
case "$placement" in
  split|tab) ;;
  orchestrator) placement=split role=orchestrator ;;
  *) fail 'Choose split for a sub-agent, orchestrator for a work-together orchestrator or tab for an independent agent.' ;;
esac

caller=${HC_TERMINAL_ID:-}
[ -n "$caller" ] || fail 'Run this from the local Herdr terminal that should own the placement.'
terminal=$(hc get "$caller") || fail 'Cannot read the calling terminal from Herdr Core.'
space=$(printf '%s\n' "$terminal" | jq -er 'select(.state == "live") | .labels["herdr.space"] | strings | select(length > 0)') ||
  fail 'The calling terminal has no Herdr space. Open it in Herdr first.'
tab=$(printf '%s\n' "$terminal" | jq -er '.labels["herdr.tab"] | strings | select(length > 0)') ||
  fail 'The calling terminal has no Herdr tab. Open it in Herdr first.'

layout=$(herdr-app ls) || fail 'Cannot read the local Herdr window.'
printf '%s\n' "$layout" | jq -e --arg space "$space" --arg tab "$tab" --arg caller "$caller" '
  any(.spaces[] | select(.id == $space and .machine == null) | .tabs[] | select(.id == $tab) | .terminals[];
      .terminal == $caller and .pane != null)
' >/dev/null || fail 'The calling terminal has no pane in the local Herdr window. Open its pane first.'

if [ "$placement" = split ]; then
  status=$(herdr-app status) || fail 'Cannot read the active Herdr layout.'
  active_layout=$(printf '%s\n' "$status" | jq -er '.layout | strings | select(length > 0)') ||
    fail 'Herdr did not report an active layout.'
  if [ "$active_layout" = fleet-dock ]; then
    exec hc run --bg --keep --name "$name" --parent "$caller" ${role:+--label herdr.role=$role} -- "$@"
  fi
  exec hc run --bg --name "$name" --parent "$caller" ${role:+--label herdr.role=$role} \
    --label "herdr.space=$space" --label "herdr.tab=$tab" -- "$@"
fi

args=$(jq -cn --arg name "$name" --arg space "$space" --arg folder "$PWD" \
  '{name: $name, space: $space, folder: $folder, focus: false, argv: $ARGS.positional}' --args -- "$@")
exec herdr-app 'do' tab.new "$args"
