#!/usr/bin/env bash
# runs every suite against the built app served from the repo root on :8080; exits 1 if any step fails
# SHARD=k SHARDS=n runs only job k of n (CI runs the jobs in parallel); without them every suite runs
cd "$(dirname "$0")"; fail=0
if [ -n "$SHARD" ] && [ -n "$SHARDS" ]; then list=$(python3 shard.py "$SHARD" "$SHARDS"); else list=$(ls *.spec.js); fi
for f in $list; do out=$(timeout 300 node "$f" 2>&1); r=$(echo "$out" | tail -1); n=$(echo "$out" | grep -c "^✗")
  if [ "$n" != "0" ] || ! echo "$r" | grep -q "NO ERRORS\|ALL\|passed\|OK"; then echo "::error title=$f::$(echo "$out" | grep '✗\|ERROR' | head -3 | tr '\n' ' ')"; fail=1; echo "✗ $f"; else echo "✓ $f"; fi
done; exit $fail
