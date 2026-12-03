#!/usr/bin/env python3
"""The smallest Sediment picker: search, show rows, read the pick, hand it on.

    picker.py <words...>            asks which row to read
    picker.py <words...> --pick 2   reads row 2 without asking

It talks to Sediment only through the `sediment` command's JSON, the
integration contract (contract/README.md). Python 3's standard library only.
Every condition a person can meet ends in one plain line and exit code 0.
"""
import json
import subprocess
import sys

NEEDS = {"search", "read"}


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
    """The capability check: features, not the contract's number."""
    try:
        reply = sediment("--version")
    except NotInstalled:
        raise
    except Stop:
        reply = None
    if not isinstance(reply, dict) or not NEEDS <= set(reply.get("features") or []):
        raise Stop("This Sediment is older than this picker needs. Update Sediment, then try again.")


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


def read(row):
    reply = sediment("read", row["link"])
    item, text = reply["item"], reply.get("text") or {}
    if text.get("content") is None:
        if text.get("unavailable") == "not_downloaded":
            raise Stop(f"“{item['title']}” isn't downloaded on this Mac yet. Open it in Sediment, then pick it again.")
        raise Stop(f"“{item['title']}” has no text on this Mac.")
    body = text["content"]
    if text.get("truncated"):
        body += f"\n\n(The text stops here. The whole file is at {item['path']}.)"
    return f"{item['title']}\nLink: {item['link']}\n\n{body}"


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
        check_capabilities()
        rows = rows_for(argv)
        if not rows:
            raise Stop("Nothing on your shelf matches. Try other words.")
        show(rows)
        hand_to_conversation(read(choose(rows, pick)))
    except Stop as stop:
        print(stop)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
