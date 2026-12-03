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
| 3 · Picks | They choose a page themselves, and it reaches the conversation. |
| 4 · Browses | A live view beside the chat: search, an excerpt, tags. |

A picker, level 3, does four things. It searches with
`sediment search <words> --json --no-launch`. It shows the rows. It reads the
pick with `sediment read <link> --json --no-launch`. It puts the text in the
conversation. Before any of that, it runs the capability check,
`sediment --version --json`, to see that this Sediment has the commands it
needs.

## The rules

Every integration keeps these. The kit checks them, and a failure names the
rule in these words.

- **Pass --no-launch unless the person asked to open Sediment.** Without it,
  a command starts Sediment when it isn't running. A person who asked for a
  page didn't ask for an app to open.
- **Show a person the Shelf only, never the Archive or the Trash.** `search`
  and `read` already leave them out. `find` doesn't: skip the rows where
  `archived` is true.
- **Reach the shelf only through the sediment command, never the shelf folder
  or Sediment's files.** They change between releases. The command doesn't.
- **Call only the contract's commands: --version, search, find and read, with
  --json.** Other commands, and text without `--json`, can change. (`read`
  without `--json` prints text the contract describes, so that one is fine.)
- **Handle "Sediment isn't running" with a plain line, never a crash.** Tell
  the person to open Sediment.
- **Handle "this Sediment is older than the contract I need" with a plain
  line, never a crash.** Tell the person to update Sediment.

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

[docs/manifest.md](docs/manifest.md) lists every key.

## Run the kit

The kit tries your integration without Sediment. It puts a fake `sediment`
first on your `PATH`, runs your test once per scenario, and checks every call
your integration made.

```
python3 scripts/check.py
kit/check-integration myapp-shelf
```

The fake answers from `contract/fixtures/`, the replies Sediment's own tests
recorded. Your test is run in five scenarios:

| Scenario | The fake plays |
|---|---|
| `ok` | Sediment running, with a small shelf. |
| `empty` | Sediment running, with nothing on the shelf. |
| `not-running` | Sediment not running. Every call with `--no-launch` fails with `app_unavailable`. |
| `older` | An older Sediment. Its capability check lacks `read`. |
| `different-versions` | A command and an app of different versions. `read` fails with `invalid_argument`. |

The fake sets `SEDIMENT_KIT_SCENARIO` to the scenario's name, so your test can
check what your integration printed in each one. Your test passes when it
exits 0. To run one scenario, add `--scenario older`.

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
that it keeps the rules, that the kit passes, and that `install` works as
written. After that, your folder is yours: CI checks each change.

We mark a community integration `unmaintained` when either of these happens:

- It goes two Sediment minor versions without a tested run: its `tested_on`
  is older than both releases.
- Its kit fails, and its maintainer hasn't answered for 30 days.

Anyone can take it on again: fix it, update `tested_on`, and send a pull
request that sets `status` back to `maintained`.
