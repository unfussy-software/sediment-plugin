#!/usr/bin/env python3
"""The picker's test. kit/check-integration runs it once per scenario.

It picks the first row for "quarterly" and checks what the person would see.
SEDIMENT_KIT_SCENARIO says which Sediment the kit's fake is playing.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EXPECT = {
    "ok": ["1. Quarterly report  2026-11-30  #finance #q3", "Quarterly numbers by region"],
    "empty": ["Nothing on your shelf matches."],
    "not-running": ["Sediment isn't running."],
    "older": ["This Sediment is older than this picker needs."],
    "different-versions": ["different versions"],
}

scenario = os.environ.get("SEDIMENT_KIT_SCENARIO", "ok")
done = subprocess.run([sys.executable, os.path.join(HERE, "picker.py"), "quarterly", "--pick", "1"],
                      capture_output=True, encoding="utf-8")
output = done.stdout + done.stderr
missing = [line for line in EXPECT.get(scenario, []) if line not in output]
if done.returncode != 0 or missing or "Traceback" in output:
    print(f"In {scenario}, the picker printed:\n{output}")
    for line in missing:
        print(f"It should have printed: {line}")
    sys.exit(1)
print(f"{scenario}: {output.strip().splitlines()[-1]}")
