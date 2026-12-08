#!/usr/bin/env python3
# Prints the spec files for one CI job: suites are spread over the jobs by their last measured time
# (tests/timings.json, seconds; a new suite counts as 40 s). Usage: shard.py <job 1..N> <N>
import glob, json, os, sys
here = os.path.dirname(os.path.abspath(__file__)); job, jobs = int(sys.argv[1]), int(sys.argv[2])
try: t = json.load(open(os.path.join(here, 'timings.json')))
except Exception: t = {}
files = sorted(os.path.basename(f) for f in glob.glob(os.path.join(here, '*.spec.js')))
load, pick = [0] * jobs, [[] for _ in range(jobs)]
for f in sorted(files, key=lambda f: (-t.get(f, 40), f)):
    i = load.index(min(load)); load[i] += t.get(f, 40); pick[i].append(f)
print(' '.join(sorted(pick[job - 1])))
