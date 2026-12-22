# Build a Sediment integration

Sediment keeps a shelf of HTML pages on a Mac. An integration lets a person
reach that shelf from an agent app: find a page, pick it, and hand it to the
conversation. This guide is for you if you want to build one. You don't need
to know Sediment's code, and you don't need Sediment installed to check your
work.

## The contract

Your integration talks to Sediment through one command, `sediment`, and its
JSON. That command and its JSON are the integration contract. Read
[contract/README.md](contract/README.md) first. It says what each command
prints, what each key means, and how failures look.

The contract only grows. A newer Sediment may add keys and commands. It never
removes a key, renames one or changes its type. So ignore keys you don't know,
and your integration keeps working.

Sediment publishes `contract/` into this repository with each release. Don't
edit it. If something in it is wrong or unclear, open an issue.

## Levels

A level says what the person gets in their app, not how you build it.

| Level | The person gets |
|---|---|
| 1 · Files | Their agent can file pages to the shelf and find them. |
| 2 · Reads | Their agent can read the shelf when they ask in words. |
| 3 · Picks | They choose a page themselves, and the page reaches the conversation: its text, or its link alone where the app or its agent opens the link itself. |
| 4 · Browses | A live view beside the chat: search, an excerpt, tags. |

A picker, level 3, does four things. It searches with
`sediment search <words> --json --no-launch`. It shows the rows. It reads the
pick with `sediment read <link> --json --no-launch`. It puts the page's text
in the conversation, after a lead-in that says what follows (below). Before
any of that, it runs the capability check, `sediment --version --json`, to see
that this Sediment has the commands it needs.

Level 3 means the page itself reaches the conversation, so inserting its text
is the default. A link alone is enough only in two cases:

- the app attaches the content itself when it sees the link, as Claude Code's
  `@` menu does, or
- the app's agent can read the link on its own, every time: a tool of its
  own, not a command its shell may or may not find.

A link the agent may not be able to open is a page that didn't arrive.

## The rules

Every integration keeps these. The kit checks them, and a failure names the
rule in these words.

- **Pass --no-launch unless the person asked to open Sediment.** Without it,
  a command starts Sediment when it isn't running. A person who asked for a
  page didn't ask for an app to open.
- **Show the Shelf first, the Archive only when the person asks, never the Trash.** `search --shelf-first` puts the Archive's matches apart, in `archived_rows`. Offer them behind one row, never mixed in with the Shelf's. From Sediment 0.59.0, `read` opens an archived page. Without `--shelf-first`, rows can carry `archived: true`: a picker drops them.
- **Reach the shelf only through the sediment command, never the shelf folder
  or Sediment's files.** They change between releases. The command doesn't.
- **Call only the contract's commands: --version, search, find and read, with
  --json.** Other commands, and text without `--json`, can change. (`read`
  without `--json` prints text the contract describes, so that one is fine.)
  `search` may also take `--shelf-first`, as above.
- **Handle "Sediment's command isn't installed" with a plain line, never a
  crash.** Tell the person to install Sediment and link its command (Sediment's
  Settings ▸ Terminal).
- **Handle "Sediment isn't running" with a plain line, never a crash.** Tell
  the person to open Sediment.
- **Handle "this Sediment is older than the contract I need" with a plain
  line, never a crash.** Tell the person to update Sediment.

## Framing a page for an agent

When the page's text goes in the conversation, put a lead-in before it: the
title, the link, and one line that says plainly what follows. Without that
line, the agent may take the text for a quote the person pasted. One did: it
answered from the page, then said it "couldn't open the sediment:// link" and
was going on "the text you quoted".

```
A page from my Sediment shelf: “Quarterly report”
Link: sediment://a/7647gzhgvc95d97z0c4hx3wvjz
The page as I see it follows, with what's ticked, typed or chosen in it.

Quarterly numbers by region: the north is up and the south is flat. Region [North]

What the page saved on 2026-12-01 at 09:00 UTC:
{"region":"\"north\""}
```

Where `features` has `read_shown`, hand over `read`'s `shown`: the page as the
person sees it, with what they ticked, typed or chose. Then add what it `saved`,
if anything, so an agent changing the page's code keeps the names it saves
under. Use `text`, the words in the file, when `shown` isn't there, or when its
`content` is null or blank: the page didn't open in time, or shows no text.

The third line says which one follows ([contract/README.md](contract/README.md)):

| `shown` | The third line | Then |
|---|---|---|
| `content`, `truncated` false | The page as I see it follows, with what's ticked, typed or chosen in it. | `shown`, then what it saved. |
| `content`, `truncated` true | The first part of the page as I see it follows, with what's ticked, typed or chosen in it. It stops at 128 KB; the whole page is the file at `<path>`, without what's ticked, typed or chosen. | `shown`, then what it saved. |
| None to use | As for `text`, below. | |

| `text` | The third line | Then |
|---|---|---|
| `content`, `truncated` false | The page's full text follows. | The text. |
| `content`, `truncated` true | The first part of the page's text follows. It stops at 128 KB; the whole page is the file at `<path>`. | The text. |
| `content` null, `unavailable` `not_downloaded` | The page's text isn't on this Mac: its file hasn't downloaded yet. Only the link is here. | Nothing. |
| `content` null, `unavailable` `missing` | The page's text isn't on this Mac: its file is gone. Only the link is here. | Nothing. |
| `content` null, any other `unavailable` | The page's text isn't on this Mac. Only the link is here. | Nothing. |

When `text` stands in because `shown` has an `unavailable`, end the third line
with this, and tell the person too: “It leaves out what's ticked, typed or
chosen in the page: Sediment couldn't show it as I see it.”

`<path>` is the item's `path`. Running `sediment read <link>` again gives the
same first 128 KB, so the whole page is the file. When the page has no text,
tell the person too, so they know only its link went in.

`pi-shelf/shelf.js` (`leadIn`, `savedText`) and `template/picker.py` (`lead_in`,
`saved_text`) build all of this, word for word.

## Start from the template

[`template/`](template) is the smallest working picker. It is a Python script
that uses nothing but the standard library. Copy the folder, rename it, and
change its last step, `hand_to_conversation`, to how your app puts text in
the conversation. [template/README.md](template/README.md) walks you through
it.

You can write your integration in any language. The template shows the
steps, not the only way.

## The manifest

Your folder holds an `integration.json`. It says what your integration gives a
person in each app, who looks after it, and how to install it. Add a `test`:
the command the kit runs to try your integration.

```json
"test": { "command": "python3 test.py", "cwd": "." }
```

If your install is made of commands, give them in `steps` as well as in
`install`, so a person can copy each one whole. Menu instructions go in
`install` alone.

[docs/manifest.md](docs/manifest.md) lists every key.

### Install lines name the default branch

An `install` line that installs from this repository installs from its
default branch, `main`. `main` takes `dev` after each Sediment release. So a
first-party change that needs a new `sediment` command reaches people after
the Sediment release that brings the command, not when it merges to `dev`.

To try an integration that hasn't reached `main` yet, install from `dev`
where the app's installer takes a branch. In Pi:

```
pi install git:github.com/unfussy-software/sediment-plugin@dev
```

Keep `install` and `steps` on `main`: they're what people run.

### A tested run

`tested_version` and `tested_on` record a run by hand in the real app: you
installed the integration, used it as a person would, and it did what its
level says. `tested_version` is the app's version on that run, `tested_on` its
date. The Sediment side of that run may be the kit's fake or a real Sediment.
The contract's version is already in `contract`.

## Run the kit

The kit tries your integration without Sediment. It puts a fake `sediment`
first on your `PATH`, runs your test once per scenario, and checks every call
your integration made.

```
python3 scripts/check.py
kit/check-integration myapp-shelf
```

The fake answers from `contract/fixtures/`, the replies Sediment's own tests
recorded. Your test is run in six scenarios:

| Scenario | The fake plays |
|---|---|
| `ok` | Sediment running, with a small shelf. |
| `empty` | Sediment running, with nothing on the shelf. |
| `not-installed` | No `sediment` command at all. The kit takes it off `PATH`, a real one included, so running it fails as a missing command does (`ENOENT`, or exit 127 from a shell). |
| `not-running` | Sediment not running. Every call with `--no-launch` fails with `app_unavailable`. |
| `older` | An older Sediment. Its capability check lacks `read`. |
| `different-versions` | A command and an app of different versions. `read` fails with `invalid_argument`. |

The fake sets `SEDIMENT_KIT_SCENARIO` to the scenario's name, so your test can
check what your integration printed in each one. Your test passes when it
exits 0 without crashing. To run one scenario, add `--scenario older`.

In `not-installed`, your integration passes when it tells the person
Sediment's command isn't installed, without crashing. The kit makes no call
to see, so check the line in your test.

### What counts as a crash

The kit fails a scenario when your test exits non-zero, runs past 60 seconds,
or prints any of these, on stdout or stderr, even when it exits 0:

- `Traceback (most recent call last)`, Python's uncaught exception
- a line that starts `panic:`, Go's
- `UnhandledPromiseRejection`, Node's
- a line that starts `Uncaught `
- a stack frame: an indented line `at <name> (<file>:<line>:<column>)`

So a test that prints a stack trace it caught on purpose fails too. Print the
plain line the person would see instead.

### Runtimes

A test may rely on `python3` and `node`, and nothing else. CI sets up both
(Python 3 and Node's LTS), and the kit keeps them on `PATH` in every
scenario. Write the test against their standard libraries: no packages to
install, no build step, no other tool. The integration itself may need more,
in its app; its test can't.

Some calls have more than one fixture: the same read of a page someone
changed, or one that didn't finish opening. The fake gives the plain one,
`read`. To get another, set `SEDIMENT_KIT_FIXTURE` to its name in your test,
such as `read-shown`.

The fake writes each call it answers as one JSON line to the file named in
`SEDIMENT_KIT_LOG`:

```json
{"argv": ["sediment", "search", "quarterly", "--json", "--no-launch"], "scenario": "ok", "exit_code": 0, "fixture": "search"}
```

`fixture` names the fixture that answered, or is null when the fake built the
reply itself.

Your test must call `sediment` by name, from `PATH`, or the kit can't see the
calls.

If you change the kit itself, run its own tests too:
`python3 -m unittest discover kit/tests`.

## Testing an integration that runs inside its app

An extension that runs inside its app can't run on its own, and the kit has
no app. Split it in two, and test both halves without the app:

1. **The contract's steps in a module of their own**: the capability check,
   search, read and the lead-in. They take a function that runs `sediment`,
   and know nothing of the app. Your test drives them with the kit's fake,
   including for replies no search leads to, such as a page with no text.
2. **The app's entry point, with a stand-in for the app.** Load the real
   extension and hand it a small object that plays the app's UI: a list that
   picks a row, an editor that records its text, a place for notices. Run the
   command, then check what the person would have seen.

[`pi-shelf/test.mjs`](pi-shelf/test.mjs) is the worked example. It loads
`index.js` with a stand-in for Pi, runs `/shelf` in each scenario, and drives
`shelf.js`'s `read` and `forPrompt` on their own for the lead-in's other
forms.

The stand-in should behave as the app does where it matters. Pi's `pi.exec`
reports a missing command as exit 1 with `ENOENT` in stderr, so the stand-in
does too.

### Notes for Pi

- `pi install git:` takes a whole repository, not a folder in it. Pi reads the
  root `package.json`, which lists `pi-shelf`'s extension.
- `ctx.ui.select` takes strings only, so rows are numbered to keep two pages
  with the same title apart.
- In Pi's own screen, `setEditorText` clears paste markers. Set the lead-in
  first, then paste the text, so a long page folds into one line. Over RPC a
  paste replaces the editor's text, so set it all at once there.
- `pi.exec` reports a missing command as exit 1, not an error. Look for
  `ENOENT` in stderr to tell "not installed" from a failure.

## Pull requests

Open your pull request against `dev`. CI runs `scripts/check.py` and the kit,
the same checks you ran. `main` is what the apps install, and it takes changes
from `dev` alone.

## Tiers

- **First-party** integrations are Unfussy Software's. We test them at each
  Sediment release, and list them in the marketplace files.
- **Community** integrations are their maintainers'. Yours is one. It
  installs through your app's own way of installing, and is never listed in
  the marketplace files.

A maintainer reviews a community integration's first pull request. We check
that it keeps the rules, that the kit passes, and that `install`, and any
`steps`, work as written. After that, your folder is yours: CI checks each
change.

We mark a community integration `unmaintained` when either of these happens:

- It goes two Sediment minor versions without a tested run (above): its
  `tested_on` is older than both releases.
- Its kit fails, and its maintainer hasn't answered for 30 days.

Anyone can take it on again: fix it, update `tested_on`, and send a pull
request that sets `status` back to `maintained`.
