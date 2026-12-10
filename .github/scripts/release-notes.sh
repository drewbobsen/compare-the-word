#!/usr/bin/env bash
# Prints Markdown release notes for the commits in <previous-tag>..<target>.
# With no previous tag (first release), lists every commit up to <target>.
#
# Usage: release-notes.sh [previous-tag] [target]   (target defaults to HEAD)
set -euo pipefail

prev="${1:-}"
target="${2:-HEAD}"
range="${prev:+$prev..}$target"

# Issue references GitHub treats as closing keywords, e.g. "Fixes #12".
closing_refs() {
  grep -oiE '\b(fix(e[sd])?|close[sd]?|resolve[sd]?) #[0-9]+' | grep -oE '#[0-9]+' | sort -t'#' -k2 -n -u || true
}

fixed_issues=$(git log --no-merges --format=%B "$range" | closing_refs)

if [ -n "$fixed_issues" ]; then
  echo "## Fixed issues"
  echo
  while read -r issue; do echo "- $issue"; done <<< "$fixed_issues"
  echo
fi

echo "## Commits"
echo
for sha in $(git rev-list --no-merges "$range"); do
  subject=$(git log -1 --format=%s "$sha")
  refs=$(git log -1 --format=%B "$sha" | closing_refs | paste -sd' ' - | sed 's/ /, /g')
  echo "- ${subject} (${sha:0:7})${refs:+ — fixes $refs}"
done
