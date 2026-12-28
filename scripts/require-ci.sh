#!/usr/bin/env bash
# A release is built only from a commit whose checks already passed; they are not run again.
#   require-ci.sh <commit> <workflow file>...
set -euo pipefail
sha=$1
shift
for workflow in "$@"; do
  for attempt in $(seq 1 90); do
    state=$(gh run list --workflow "$workflow" --commit "$sha" --limit 20 --json status,conclusion \
      --jq 'if any(.[]; .conclusion == "success") then "success" elif any(.[]; .status != "completed") then "running" elif length == 0 then "missing" else "failed" end')
    [[ $state == running || ($state == missing && $attempt -lt 5) ]] || break
    sleep 30
  done
  if [[ $state != success ]]; then
    echo "$workflow for $sha: $state. Run it on this commit (gh workflow run $workflow --ref <branch or tag>), then re-run this job." >&2
    exit 1
  fi
  echo "$workflow: success"
done
