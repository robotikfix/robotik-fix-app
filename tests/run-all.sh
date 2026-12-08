#!/usr/bin/env bash
# runs every suite against the built app served from the repo root on :8080; exits 1 if any step fails
# SHARD=k SHARDS=n runs only job k of n (CI runs the jobs in parallel); without them every suite runs
cd "$(dirname "$0")"; fail=0; ran=0
if [ -n "$SHARD" ] && [ -n "$SHARDS" ]; then list=$(python3 shard.py "$SHARD" "$SHARDS"); else list=$(ls *.spec.js 2>/dev/null); fi
for f in $list; do ran=$((ran+1)); out=$(timeout ${SUITE_TIMEOUT:-300} node "$f" 2>&1); code=$?; last=$(printf '%s\n' "$out" | grep -v '^[[:space:]]*$' | tail -1); n=$(printf '%s\n' "$out" | grep -c "^✗")
  # a suite passes only if it ran to the end (exit code 0, no timeout), printed exactly "NO ERRORS" last, and no step failed
  if [ "$code" -eq 0 ] && [ "$last" = "NO ERRORS" ] && [ "$n" = "0" ]; then echo "✓ $f"
  else why="exit $code"; [ "$code" -eq 124 ] && why="timed out after ${SUITE_TIMEOUT:-300} s"; echo "::error title=$f::$why — $(printf '%s\n' "$out" | grep '✗\|ERROR\|FAIL' | head -3 | tr '\n' ' ')"; fail=1; echo "✗ $f ($why)"; fi
done
if [ "$ran" -eq 0 ]; then echo "::error title=run-all::no test suites were run"; exit 1; fi
echo "$ran suite(s) run"; exit $fail
