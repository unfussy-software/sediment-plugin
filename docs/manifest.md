# The integration manifest

Each integration lives in a folder of its own at the root of this repository,
and that folder holds an `integration.json`. The manifest says what the
integration gives a person in each app, who looks after it, and how to install
it. `scripts/check.py` checks every manifest against
[`integration.schema.json`](../integration.schema.json) on every pull request.

```json
{
  "$schema": "../integration.schema.json",
  "name": "pi-shelf",
  "title": "Shelf picker for Pi",
  "description": "Pick a page from your Sediment shelf and put it in the conversation.",
  "tier": "community",
  "status": "maintained",
  "maintainer": { "name": "Your Name", "github": "your-login" },
  "contract": 1,
  "harnesses": [
    {
      "harness": "pi",
      "level": 3,
      "tested_version": "1.8.0",
      "tested_on": "2026-12-04",
      "install": "pi install git:github.com/unfussy-software/sediment-plugin"
    }
  ]
}
```

| Key | What it says |
|---|---|
| `name` | The folder's name: lowercase letters, digits and hyphens. |
| `title`, `description` | What a person sees in a list of integrations. The description says what they get, in one sentence. |
| `tier` | `first-party` (Unfussy Software looks after it and tests it at each Sediment release) or `community` (its maintainer does). |
| `status` | `maintained`, or `unmaintained` once it has fallen behind and nobody has taken it on. |
| `maintainer` | A name and a GitHub login. |
| `contract` | The version of Sediment's integration contract it was built against. |
| `harnesses` | One entry for each app it works in. |
| `test` | Optional. The integration's own test, which the kit runs. Below. |

Each harness entry:

| Key | What it says |
|---|---|
| `harness` | The app, lowercase: `claude-code`, `claude-desktop`, `chatgpt`, `codex`, `opencode`, `pi`, or a new one. |
| `level` | What it gives the person in that app, below. |
| `tested_version` | The app's version on the last tested run, or `null` when the app shows none. |
| `tested_on` | The date of the last tested run, `YYYY-MM-DD`. |
| `install` | The exact steps or command that install it, through the app's own way of installing. From this repository, that installs the default branch, `main`. |
| `steps` | Optional. The same install as a list of commands, when it is made of commands. Below. |

### Install steps

When the install is made of commands, give them in `steps` too, each on its
own, so a person can copy each one whole. A reader that knows `steps` shows
them in place of `install`. `install` stays required and says the same thing
in one line, for readers that don't.

```json
"install": "In Claude Code, run /plugin marketplace add unfussy-software/sediment-plugin, then /plugin install cc-shelf@sediment and /reload-plugins.",
"steps": [
  {
    "in": "Claude Code",
    "run": [
      "/plugin marketplace add unfussy-software/sediment-plugin",
      "/plugin install cc-shelf@sediment",
      "/reload-plugins"
    ]
  }
]
```

`steps` lists at least one step, and a step has these two keys and no other:

| Key | What it says |
|---|---|
| `in` | Where the commands are run: the app's name as people know it, such as "Claude Code", or "a terminal". |
| `run` | The commands, in order, each exactly as typed, one per entry. |

Leave `steps` out when the install is menu instructions, such as choosing
items in an app's settings: there is no command to copy, and `install` says
it all.

### A tested run

`tested_version` and `tested_on` record a run by hand in the real app, at
that app's version, on that date: the integration installed, used as a person
would, doing what its level says. The Sediment side of that run may be the
kit's fake or a real Sediment. The contract's version is already in
`contract`, so neither key repeats it. The kit's runs in CI are not tested
runs: they don't touch the app.

### Install lines and branches

An `install` line names the repository's default branch, `main`, by leaving
the branch out. `main` takes `dev` after each Sediment release, so a
first-party change that needs a new `sediment` command reaches people after
that release. To try an integration before it reaches `main`, install from
`dev` where the app's installer takes a branch, such as
`pi install git:github.com/unfussy-software/sediment-plugin@dev`. Don't put
`@dev` in `install`. `steps` follow the same rule: their commands leave the
branch out too.

## The test

`test` says how to run the integration's own test. The kit,
`kit/check-integration`, runs it once per scenario, with a fake `sediment`
first on `PATH`, and checks every call it makes against the rules in
[CONTRIBUTING.md](../CONTRIBUTING.md). CI does the same for every folder that
declares one.

```json
"test": { "command": "python3 test.py", "cwd": "." }
```

| Key | What it says |
|---|---|
| `command` | A shell command. It exits 0 when the integration behaved as it should. |
| `cwd` | Where the command runs, relative to the integration's folder. `.` when left out. |
| `opens_sediment` | `true` only when the integration opens Sediment on purpose, because the person asked it to. Its calls may then leave out `--no-launch`. `false` when left out. |

An integration without `test` is checked by `scripts/check.py` alone, and the
kit says so.

## Levels

A level says what the person gets, never how it is built.

| Level | The person gets |
|---|---|
| 1 · Files | Their agent can file pages to the shelf and find them. |
| 2 · Reads | Their agent can read the shelf when they ask in words. |
| 3 · Picks | They choose a page themselves, and the page reaches the conversation: its text, or its link alone where the app or its agent opens the link itself. |
| 4 · Browses | A live view beside the chat: search, an excerpt, tags. |

At level 3, inserting the page's text, after a lead-in, is the default. A
link alone is enough only when the app attaches the content itself (as Claude
Code's `@` menu does) or the app's agent can read the link on its own.
[CONTRIBUTING.md](../CONTRIBUTING.md) says how to frame the text.

## The two marketplace files

`.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` list
first-party plugins alone, because they publish under Unfussy Software's name
in Claude Desktop, Claude Code, ChatGPT and Codex. A community integration
installs through its own app and is never listed there. Claude Desktop reads
the same file as Claude Code, so a plugin meant for Claude Code alone starts
its description "For Claude Code".
