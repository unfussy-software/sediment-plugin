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
    "ok": ["1. Quarterly report  2026-11-30  #finance #q3",
           "A page from my Sediment shelf: “Quarterly report”\nLink: sediment://a/7647gzhgvc95d97z0c4hx3wvjz\n"
           "The page's full text follows.\n\nQuarterly numbers by region"],
    "empty": ["Nothing on your shelf matches."],
    "not-installed": ["Sediment's command isn't installed."],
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

# The lead-in's other two forms, for replies no search here leads to.
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from picker import lead_in  # noqa: E402

item = {"title": "Long read", "link": "sediment://a/x", "path": "/Users/me/Documents/Shelf/long.html"}
for text, wanted in (
    ({"content": "…", "truncated": True}, "The first part of the page's text follows. It stops at 128 KB; "
                                          "the whole page is the file at /Users/me/Documents/Shelf/long.html."),
    ({"content": None, "truncated": False, "unavailable": "not_downloaded"},
     "The page's text isn't on this Mac: its file hasn't downloaded yet. Only the link is here."),
):
    got = lead_in(item, text).splitlines()[-1]
    if got != wanted:
        print(f"The lead-in for {text} ended:\n{got}\nIt should have ended:\n{wanted}")
        sys.exit(1)
print(f"{scenario}: {output.strip().splitlines()[-1]}")
