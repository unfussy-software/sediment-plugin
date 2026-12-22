#!/usr/bin/env python3
"""The smallest Sediment picker: search, show rows, read the pick, hand it on.

    picker.py <words...>            asks which row to read
    picker.py <words...> --pick 2   reads row 2 without asking

It talks to Sediment only through the `sediment` command's JSON, the
integration contract (contract/README.md). Python 3's standard library only.
Every condition a person can meet ends in one plain line and exit code 0.
"""
import json
import re
import subprocess
import sys

NEEDS = {"search", "read"}
SHOWN = "read_shown"  # read also gives the page as the person sees it, and what it saved
MARKS = "what's ticked, typed or chosen"


class Stop(Exception):
    """A condition to tell the person in one plain line."""


class NotInstalled(Stop):
    pass


def sediment(*args):
    """Runs one contract command and returns its JSON reply.

    --no-launch: a picker never starts Sediment; it says Sediment isn't running.
    The capability check needs no flag: the command answers it alone.
    """
    flags = ["--json"] if args == ("--version",) else ["--json", "--no-launch"]
    try:
        done = subprocess.run(["sediment", *args, *flags],
                              capture_output=True, encoding="utf-8")
    except FileNotFoundError:
        raise NotInstalled("Sediment's command isn't installed. Install Sediment, then link the command in "
                   "Sediment's Settings ▸ Terminal.")
    if done.returncode == 0:
        try:
            return json.loads(done.stdout)
        except ValueError:
            raise Stop("Sediment answered in a way this picker doesn't understand. Update Sediment.")
    try:
        err = json.loads(done.stderr)["error"]
    except (ValueError, KeyError, TypeError):
        raise Stop("Sediment couldn't answer. Try again in a moment.")
    if err.get("code") == "app_unavailable":
        raise Stop("Sediment isn't running. Open Sediment, then try again.")
    raise Stop(" ".join(part for part in (err.get("message"), err.get("hint")) if part))


def check_capabilities():
    """The capability check: features, not the contract's number. Returns them."""
    try:
        reply = sediment("--version")
    except NotInstalled:
        raise
    except Stop:
        reply = None
    features = set(reply.get("features") or []) if isinstance(reply, dict) else set()
    if not NEEDS <= features:
        raise Stop("This Sediment is older than this picker needs. Update Sediment, then try again.")
    return features


def rows_for(words):
    reply = sediment("search", *words)
    rows = []
    for row in reply.get("search", {}).get("rows", []):
        # Skip kinds you don't know, and anything not on the Shelf.
        if row.get("kind") == "artifact" and not row.get("archived"):
            rows.append(row)
    return rows


def show(rows):
    for number, row in enumerate(rows, 1):
        date = (row.get("modified_at") or "")[:10]
        tags = " ".join("#" + tag for tag in row.get("tags") or [])
        print("  ".join(part for part in (f"{number}. {row['title']}", date, tags) if part))


def choose(rows, pick):
    if pick is None:
        try:
            pick = input("Read which one? ").strip()
        except EOFError:
            raise Stop("No row chosen.")
    if not str(pick).isdigit() or not 1 <= int(pick) <= len(rows):
        raise Stop(f"Choose a number from 1 to {len(rows)}.")
    return rows[int(pick) - 1]


NO_TEXT = {
    "not_downloaded": "The page's text isn't on this Mac: its file hasn't downloaded yet.",
    "missing": "The page's text isn't on this Mac: its file is gone.",
}


def lead_in(item, text, shown=False, left_out=False):
    """The title, the link, and a line that says plainly what follows, so the
    agent reads the page as the page, not as a quote (CONTRIBUTING.md)."""
    if text.get("content") is None:
        says = NO_TEXT.get(text.get("unavailable"), "The page's text isn't on this Mac.") + " Only the link is here."
    elif shown and text.get("truncated"):
        says = (f"The first part of the page as I see it follows, with {MARKS} in it. It stops at 128 KB; "
                f"the whole page is the file at {item['path']}, without {MARKS}.")
    elif shown:
        says = f"The page as I see it follows, with {MARKS} in it."
    elif text.get("truncated"):
        says = ("The first part of the page's text follows. It stops at 128 KB; "
                f"the whole page is the file at {item['path']}.")
    else:
        says = "The page's full text follows."
    if left_out:
        says += f" It leaves out {MARKS} in the page: Sediment couldn't show it as I see it."
    return f"A page from my Sediment shelf: “{item['title']}”\nLink: {item['link']}\n{says}"


def saved_text(saved):
    """What the page saved: when, then the items as JSON. "" when it saved nothing.
    The page wrote them, so a control character JSON lets through is escaped too."""
    at = saved.get("saved_at")
    if not at:
        return ""
    when = f"What the page saved on {at[:10]} at {at[11:16]} UTC"
    if not saved.get("items"):
        return f"{when} is over 128 KB, too large to show here." if saved.get("truncated") else ""
    items = json.dumps(saved["items"], ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return f"{when}:\n" + re.sub(r"[\x7f-\x9f]", lambda found: f"\\u00{ord(found[0]):x}", items)


def page(reply, shows):
    """The picked page, ready for the conversation: the lead-in, its text if it
    has any, then what it saved. `shows`: this Sediment has read_shown."""
    item, text = reply["item"], reply.get("text") or {}
    # The page as the person sees it, where Sediment could show it; else the
    # file's text. A page drawn on a canvas shows no text, so the file's stands.
    as_shown = (reply.get("shown") or {}) if shows else {}
    shown = bool((as_shown.get("content") or "").strip())
    if shown:
        text = as_shown
    if text.get("content") is None:
        return lead_in(item, text)
    left_out = not shown and bool(as_shown.get("unavailable"))
    saved = saved_text(reply.get("saved") or {}) if shows else ""
    return "\n\n".join(part for part in (lead_in(item, text, shown, left_out), text["content"], saved) if part)


def hand_to_conversation(text):
    """The last step. Change this to how your app puts text in the conversation."""
    print(text)


def main(argv):
    pick = None
    if "--pick" in argv:
        at = argv.index("--pick")
        pick = argv[at + 1] if at + 1 < len(argv) else ""
        argv = argv[:at] + argv[at + 2:]
    try:
        features = check_capabilities()
        rows = rows_for(argv)
        if not rows:
            raise Stop("Nothing on your shelf matches. Try other words.")
        show(rows)
        reply = sediment("read", choose(rows, pick)["link"])
        hand_to_conversation(page(reply, SHOWN in features))
    except Stop as stop:
        print(stop)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
