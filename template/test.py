#!/usr/bin/env python3
"""The picker's test. kit/check-integration runs it once per scenario.

It picks the first row for "quarterly" and checks what the person would see.
SEDIMENT_KIT_SCENARIO says which Sediment the kit's fake is playing.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = "A page from my Sediment shelf: “Quarterly report”\nLink: sediment://a/7647gzhgvc95d97z0c4hx3wvjz\n"
SHOWN = "The page as I see it follows, with what's ticked, typed or chosen in it."
NUMBERS = "Quarterly numbers by region: the north is up and the south is flat."
LEFT_OUT = " It leaves out what's ticked, typed or chosen in the page: Sediment couldn't show it as I see it."
EXPECT = {
    "ok": ["1. Quarterly report  2026-11-30  #finance #q3", f"{PAGE}{SHOWN}\n\n{NUMBERS}\n"],
    "empty": ["Nothing on your shelf matches."],
    "not-installed": ["Sediment's command isn't installed."],
    "not-running": ["Sediment isn't running."],
    "older": ["This Sediment is older than this picker needs."],
    "different-versions": ["different versions"],
}


def check(expected, fixture=None):
    """Runs the picker once, and stops the test when it doesn't print what's expected."""
    env = dict(os.environ, **({"SEDIMENT_KIT_FIXTURE": fixture} if fixture else {}))
    done = subprocess.run([sys.executable, os.path.join(HERE, "picker.py"), "quarterly", "--pick", "1"],
                          capture_output=True, encoding="utf-8", env=env)
    output = done.stdout + done.stderr
    missing = [line for line in expected if line not in output]
    if done.returncode != 0 or missing or "Traceback" in output:
        print(f"In {fixture or scenario}, the picker printed:\n{output}")
        for line in missing:
            print(f"It should have printed: {line}")
        sys.exit(1)
    return output


scenario = os.environ.get("SEDIMENT_KIT_SCENARIO", "ok")
output = check(EXPECT.get(scenario, []))
if scenario == "ok":
    # A page the person changed, then two Sediment couldn't show.
    check([f'{PAGE}{SHOWN}\n\n{NUMBERS} Region [North]\n\n'
           'What the page saved on 2026-12-01 at 09:00 UTC:\n{"region":"\\"north\\""}\n'], "read-shown")
    for fixture in ("read-shown-unfinished", "read-shown-saved-unreadable"):
        check([f"{PAGE}The page's full text follows.{LEFT_OUT}\n\n{NUMBERS}\n"], fixture)

# The page's other forms, for replies no search here leads to.
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from picker import page  # noqa: E402

item = {"title": "Long read", "link": "sediment://a/x", "path": "/Users/me/Documents/Shelf/long.html"}
TEXT = {"content": "The file's text", "truncated": False}
CUT = {"content": "…", "truncated": True}
for name, reply, shows, wanted in (
    ("text cut short", {"text": CUT}, False,
     "The first part of the page's text follows. It stops at 128 KB; "
     "the whole page is the file at /Users/me/Documents/Shelf/long.html.\n\n…"),
    ("no text", {"text": {"content": None, "truncated": False, "unavailable": "not_downloaded"}}, False,
     "The page's text isn't on this Mac: its file hasn't downloaded yet. Only the link is here."),
    ("a Sediment without read_shown", {"text": TEXT, "shown": CUT}, False,
     "The page's full text follows.\n\nThe file's text"),
    ("an app older than its command", {"text": TEXT}, True, "The page's full text follows.\n\nThe file's text"),
    ("a page that shows no text", {"text": TEXT, "shown": {"content": " ", "truncated": False}}, True,
     "The page's full text follows.\n\nThe file's text"),
    ("shown and saved cut short",
     {"text": CUT, "shown": CUT, "saved": {"items": None, "saved_at": "2026-12-01T09:00:00Z", "truncated": True}}, True,
     "The first part of the page as I see it follows, with what's ticked, typed or chosen in it. It stops at 128 KB; "
     "the whole page is the file at /Users/me/Documents/Shelf/long.html, without what's ticked, typed or chosen.\n\n…"
     "\n\nWhat the page saved on 2026-12-01 at 09:00 UTC is over 128 KB, too large to show here."),
    ("a control character in what it saved",
     {"text": TEXT, "shown": TEXT, "saved": {"items": {"k": "\u009b2J"}, "saved_at": "2026-12-01T09:00:00Z"}}, True,
     SHOWN + '\n\nThe file\'s text\n\nWhat the page saved on 2026-12-01 at 09:00 UTC:\n{"k":"\\u009b2J"}'),
):
    got = page({"item": item, **reply}, shows).split("\n", 2)[2]
    if got != wanted:
        print(f"With {name}, the page ended:\n{got}\nIt should have ended:\n{wanted}")
        sys.exit(1)
print(f"{scenario}: {output.strip().splitlines()[-1]}")
