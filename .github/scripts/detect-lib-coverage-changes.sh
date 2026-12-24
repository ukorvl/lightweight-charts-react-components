#!/usr/bin/env bash

# Decides whether a pull request can affect lib unit test coverage, so that the coverage report is skipped when it cannot.
# Inputs: optional base and head revisions. The defaults fit the merge commit that GitHub checks out for pull requests, where the first parent is the base branch. That parent must be fetched (`fetch-depth: 2`).
# Outputs: appends `changed=true` or `changed=false` to the file in GITHUB_OUTPUT.
# Important details: a workflow-level `paths` filter would not work here, because the job is a required status check and would stay pending when skipped. Any git error fails the script instead of silently skipping the report.

set -euo pipefail

BASE_REV="${1:-HEAD^1}"
HEAD_REV="${2:-HEAD}"
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"

COVERAGE_PATHS=(
  # measured code, its tests, and the test setup
  "lib/src"
  "lib/tests/setupMatchMedia.ts"
  "lib/vitest.config.ts"
  "lib/tsconfig.json"
  # lib npm scripts and all dependencies; root package.json is left out because its dependency changes also change the lockfile
  "lib/package.json"
  "package-lock.json"
  # coverage tooling
  "scripts/check-coverage-regression.mts"
  "scripts/common.mts"
  ".github/actions/test-lib"
  ".github/scripts/detect-lib-coverage-changes.sh"
  ".github/scripts/prepare-base-lib-coverage.sh"
)

cd "$(git rev-parse --show-toplevel)"

status=0
git diff --quiet "$BASE_REV" "$HEAD_REV" -- "${COVERAGE_PATHS[@]}" || status=$?

case "$status" in
  0) changed=false ;;
  1) changed=true ;;
  *) exit "$status" ;;
esac

echo "Changes affecting lib coverage: $changed"
echo "changed=$changed" >> "$GITHUB_OUTPUT"
