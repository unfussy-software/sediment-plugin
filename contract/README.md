# Sediment’s integration contract

Sediment keeps a shelf of HTML artifacts on a Mac. This folder is for you if
you’re building something outside Sediment that shows a person their shelf
or hands one of its artifacts to an agent: a launcher, a picker, an editor
extension, another agent’s harness.

You reach the shelf through one command, `sediment`, which ships inside
Sediment. This document says what it gives you, in which shape, and what will
never change under you.

- `schema/` holds a JSON Schema (draft 2020-12) for each reply.
- `fixtures/` holds what each command prints, success and failure, on a
  small example shelf. The Fixtures section below says how to read one.

## The rules

1. **Reach the shelf only through the `sediment` command.** Don’t read the
   shelf folder or Sediment’s own files. They change between
   releases; the command doesn’t.
2. **Pass `--no-launch` unless the person asked to open Sediment.** Without
   it, a command starts Sediment when it isn’t running. With it, the command
   says Sediment isn’t running, and you can tell the person. See Not starting
   Sediment.
3. **Show a person the Shelf only.** `read` already leaves out the Archive
   and the Trash, and `search` and `find` leave out the Trash. `search` and
   `find` list archived artifacts, with `archived: true`: leave those out of
   anything a person picks from.

## First, the capability check

Run this once, before anything else:

```
sediment --version --json
```

```json
{"build":"530","contract":1,"features":["find","search","read"],"version":"0.53.0"}
```

| Key | Type | Means |
|---|---|---|
| `version` | string or null | Sediment’s version. null if the command isn’t inside Sediment. |
| `build` | string or null | Sediment’s build number. null in the same case. |
| `contract` | integer | This contract’s version. It’s 1, and it stays 1: the contract only adds. |
| `features` | array of strings | The commands of this contract that this command has. |

It works with Sediment quit, because the command answers it alone: it never
starts Sediment and never reaches it. It takes `--no-launch`, which changes
nothing here. **This is how you tell “update Sediment” from a failure**:

- The command isn’t found: Sediment isn’t installed, or its command isn’t
  linked. Sediment’s Settings ▸ Terminal ▸ Command Line Tool links it.
- The command doesn’t print JSON, or `features` lacks the command you need:
  ask the person to update Sediment.
- Anything else that goes wrong later is that command’s own failure, with a
  code (see Failures).

Check `features` for the command you need, not `contract` for a number.

### `features` describes the command, not the running app

The command answers the check from its own build, so `features` says what
the command can ask for. The app that answers is a separate process. The two
come in one bundle and normally agree, but they can differ: the person’s
`sediment` may be a link into another copy of Sediment than the one running,
or Sediment may have been updated while an older copy is still open.

Then the check passes, and the command itself fails, as fixture
`read-older-sediment` shows: `invalid_argument`, not retryable, with the
message “The sediment command and the Sediment app are different versions.”
Treat it as “update Sediment”: tell the person, and show them the hint,
which names the step that brings the two together. Don’t retry it.

You can tell this refusal by its code, without reading the message: `search`
given no word starting `--`, and `read` given a link or an id that Sediment
gave you, refuse with `invalid_argument` for no other reason.

### An older Sediment

`--version` is as old as the command, but its JSON isn’t. A Sediment from
before 0.57.0 ignores `--json` there and prints one line of text on stdout,
exiting 0:

```
sediment 0.56.0 (560)
```

or `sediment (version unknown)` when the command isn’t inside Sediment. Both
are “not JSON”: ask the person to update Sediment.

| Feature | In `features` since | The command itself since |
|---|---|---|
| `find` | 0.57.0 | 0.11.0; `find --text` since 0.40.0 |
| `search` | 0.57.0 | 0.57.0 |
| `read` | 0.57.0 | 0.57.0 |

0.57.0 is the release that added `--version --json`, so every Sediment that
answers the check in JSON has all three today. Check `features` anyway: a
later command joins it, and a Sediment from before that command answers the
check without it, in the shape of fixture `version` with that name missing.

No fixture records either of these older answers. The fixtures are recorded
from this Sediment’s own code, and hold each stream as JSON (see Fixtures):
the older line isn’t JSON, and no Sediment has printed a `features` lacking
one of its three, so a fixture of either would be invented, not recorded.

## Not starting Sediment

Every command that reaches Sediment starts it when it isn’t running, and says
so. Two things stop that, for every command:

- `--no-launch` on the command line.
- `SEDIMENT_NO_LAUNCH` in the command’s environment, set to anything but
  empty or `0`. It’s read as `--no-launch` is, so it keeps rule 2 too. No
  flag turns it off.

Prefer `--no-launch` on each call: it goes with the command you run, where an
environment variable reaches every `sediment` that environment runs.

With either, a command with nothing answering fails with `app_unavailable`,
retryable, exit 2: fixtures `find-sediment-not-running`,
`search-sediment-not-running` and `read-sediment-not-running`.

## The commands

Every command takes `--json`, and prints its reply on stdout as one JSON
object. Without `--json` it prints text for a person, which can change; parse
only `--json`. `--json` and `--no-launch` are read wherever they stand on the
line; the fixtures put `--no-launch` after the command and `--json` last.

### `sediment find --json [--no-launch] <query>`

Every artifact the query names, newest first. A query is a word in the title
or file name, an artifact’s link or its id. No matches is a success with an
empty `items`. More than 50 matches is refused: ask for something narrower.

It lists the Shelf and the Archive, never the Trash. An archived artifact
carries `archived: true`; leave it out of anything a person picks from
(rule 3). Fixture `find-with-archived` lists both.

```json
{"items":[{ …an artifact… }],"ok":true,"schema_version":1}
```

#### `sediment find --json [--no-launch] --text <words>`

`--text` matches every word of the query in an artifact’s file name, title,
description or text, as Sediment’s own Search… (⌘K) matches them, and says
where each matched. Still newest first, never best first, and still at most
50. The reply adds:

| Key | Type | Means |
|---|---|---|
| `applied_flags` | array of strings | The flags this Sediment read: `["text"]`. |
| `text_tokens` | array of strings | The words it searched for. |

Each item carries `matched_in` (see The artifact). For a picker that ranks as
the person types, use `search`; `find --text` is for a list.

Schema: `schema/find.json`. Fixtures: `find`, `find-no-matches`,
`find-not-on-this-shelf`, `find-with-archived`, `find-text`,
`find-sediment-not-running`.

### `sediment search --json [--no-launch] [<words>]`

What Sediment’s own Search… (⌘K) shows for the words: the best matches
first, at most 20. Made to be called on every keystroke.

- No words gives the 20 most recent artifacts, newest first, with
  `recents: true`: `sediment search --json`, fixture `search-recents`.
- Words starting `#` give the shelf’s tags.
- `trashed_matches` counts the matches in the Trash when nothing else
  matches. They’re never listed.
- Archived artifacts are listed, with `archived: true`, as `find` lists
  them; leave them out (rule 3). Fixture `search-recents` holds one.
- A word starting `--` is refused as an unknown option, `invalid_argument`,
  never searched for. Drop such words from what the person typed.

Each row in `rows` has a `kind`: `artifact`, which carries an artifact’s keys,
or `tag`, which carries `name`, `count` and `meaning`. **Skip a row whose
kind you don’t know**: more kinds may come.

```json
{"ok":true,"schema_version":1,
 "search":{"recents":false,"rows":[{"kind":"artifact", …an artifact… }],"trashed_matches":0}}
```

Schema: `schema/search.json`. Fixtures: `search`, `search-recents`,
`search-tags`, `search-no-matches`, `search-sediment-not-running`.

### `sediment read --json [--no-launch] <link, id or path>`

One artifact and its text, for handing a person’s pick to an agent. It takes
a link, an id or the path of the artifact’s file; a relative path is read
against your working directory. Each names the same artifact and gives the
same reply: fixtures `read`, `read-by-id` and `read-by-path`. Anything else
is refused: use `search` or `find` to turn words into a link.

```json
{"item":{ …an artifact… },"ok":true,"schema_version":1,
 "text":{"content":"Quarterly numbers by region…","truncated":false}}
```

| Key in `text` | Type | Means |
|---|---|---|
| `content` | string or null | The artifact’s words, without markup, scripts or styles. null when the file isn’t on this Mac. |
| `truncated` | boolean | true when `content` stops short of the artifact’s end, at 128 KB of text. The whole file is at the artifact’s `path`. |
| `unavailable` | string, only with null `content` | Why there’s no text: `not_downloaded`, the sync provider hasn’t downloaded the file yet, or `missing`, the file is gone. Read a value you don’t know as “no text on this Mac“. |

It reads the Shelf only. An artifact in the Archive or the Trash is refused,
saying where it is; one still settling is refused with `retryable: true`.
Nothing is downloaded.

Without `--json` it prints the title, `Path:` and `Link:` lines, a blank line
and the text: ready to paste into an agent’s message.

Schema: `schema/read.json`. Fixtures: `read`, `read-another-artifact`,
`read-by-id`, `read-by-path`, `read-not-downloaded`, `read-archived`,
`read-trashed`, `read-not-on-this-shelf`, `read-not-a-reference`,
`read-sediment-not-running`, `read-older-sediment`.

## The artifact

Every reply that names an artifact gives it in one shape: `item` in
`read`, each of `items` in `find`, each `artifact` row in `search`. Every key is
always there, null where it has no value, except `matched_in`.

| Key | Type | Means |
|---|---|---|
| `id` | string | The artifact’s id, an uppercase UUID. |
| `title` | string | The artifact’s title, or its file name without `.html` when it has none. |
| `file_name` | string | The file’s name, ending `.html`. |
| `path` | string | The file’s absolute path on this Mac. Read it if you need the whole file; never write to it, and ask again rather than keep it. |
| `link` | string or null | **The reference to keep.** See below. null while the artifact is still settling; ask again in a moment. |
| `description` | string or null | The artifact’s description, its `#tags` included. null when never written. |
| `tags` | array of strings | The tags in the description, lowercase, without `#`. |
| `starred` | boolean | Whether it’s pinned. |
| `archived` | boolean | Whether it’s in the Archive. |
| `size_bytes` | integer | The file’s size. |
| `content_hash` | string | SHA-256 of the file, lowercase hex. |
| `created_at` | string | When it joined the shelf, ISO 8601 in UTC. |
| `modified_at` | string | When its file last changed, ISO 8601 in UTC. |
| `deleted_at` | string or null | When it went to the Trash. Always null from these commands. |
| `matched_in` | string, `search` and `find --text` only | Where the words matched: `name`, `description` or `content`. |

### The link

`link` is how you refer to an artifact: store it, pass it to `read` or
`find`, or open it, which opens the artifact in Sediment.

- **It’s opaque.** Don’t parse it, build one or compare its parts. Pass it on
  whole, as it came.
- **It’s stable.** It names the same artifact for as long as the artifact
  exists, on every Mac that shares the shelf, through renames and edits.
- **`find` resolves it.** `sediment find --json <link>` gives the artifact,
  or says why it can’t: it’s in the Trash, or the link is from another shelf.

## Failures

A command that fails prints nothing on stdout, and this on stderr:

```json
{"error":{"code":"item_not_found","message":"…","hint":"…","retryable":false},
 "ok":false,"schema_version":1}
```

Its exit code is 1 when trying again won’t help, and 2 when it may
(`retryable: true`). Decide on `code` and `retryable`; `message` and `hint`
are for a person, and their wording may change. Schema: `schema/error.json`.

| Code | What you do |
|---|---|
| `app_unavailable` | Sediment isn’t running and you passed `--no-launch`, or it couldn’t be reached. Tell the person, or try again. |
| `item_not_found` | The artifact isn’t there: not on this shelf, in the Archive or the Trash, or not yet settled (then `retryable`). |
| `invalid_argument` | What you asked for isn’t something the command takes. Change the request. Or the command and the app are different versions: see the capability check. |
| `internal_error` | Sediment couldn’t answer. Try again if `retryable`. |

The others, `file_not_found`, `file_unreadable`, `file_too_large`,
`unsupported_type`, `content_changed` and `storage_full`, come from commands
that write, which this contract doesn’t cover.

### Hints

**A hint is for the person, never a step for you.** Show it as it is; don’t
run or parse it. It names what a person can do, and that may be outside this
contract:

- `sediment shelf`, in the not-on-this-shelf refusals, is a command that
  names the shelf folder Sediment has open. It isn’t in `features`, and its
  output isn’t covered here.
- A place in Sediment’s Settings, such as Settings ▸ Terminal ▸ Command
  Line Tool in the version refusal, where the person links the command.
- `--no-launch` and `SEDIMENT_NO_LAUNCH`, in the not-running refusal: what
  you passed, named so the person can see why Sediment didn’t start.

## Fixtures

Each file in `fixtures/` is one run of one command, as JSON:

```json
{"argv":["sediment","read","sediment://a/7647gzhgvc95d97z0c4hx3wvjz","--json"],
 "exit_code":0,"schema":"read.json","stderr":null,"stdout":{ …the reply… }}
```

| Key | Type | Means |
|---|---|---|
| `argv` | array of strings | The command as run, `sediment` first. |
| `exit_code` | integer | 0 for a success, 1 or 2 for a failure, following `retryable`. |
| `schema` | string | The file in `schema/` this command’s stdout meets. A failure names its command’s schema too; its stderr meets `error.json`. |
| `stdout` | object or null | What the command printed on stdout, parsed. null when it printed nothing. |
| `stderr` | object or null | What it printed on stderr, parsed. null when it printed nothing. |

Exactly one of `stdout` and `stderr` is an object. **The streams are stored
parsed, so the exact bytes are unspecified**: the spacing, key order and
escaping of what the command prints may differ from the fixture’s. Parse what
the command prints and compare values, never text.

Every fixture is recorded from this Sediment’s own code, never written by
hand: each request goes through the app’s handler and each reply through the
command’s printer, on the example shelf below. The not-running fixtures are
the command’s own refusal with nothing answering, and `read-older-sediment`
is the refusal it prints for a reply from an app of another version. Only the
shelf folder’s path is replaced, with `/Users/me/Documents/Shelf`; the ids,
links, dates, sizes and hashes are the example shelf’s. Fixture `version`’s
`version` and `build` are examples too.

| Title | File | Where | Description |
|---|---|---|---|
| Quarterly report | `report.html` | Shelf | Numbers by region. #finance #q3 |
| Weekly notes | `notes.html` | Shelf, pinned; its text names the quarterly report | #team |
| Old plan | `plan.html` | Archive | none |
| Field notes | `field-notes.html` | Shelf, its file not downloaded | none |
| Draft | `draft.html` | Trash | none |

The `*-not-on-this-shelf` fixtures pass a link from another shelf.

## What will never change

The contract is **additive, forever**:

- New keys may appear in any reply, and new commands may join `features`.
  **Ignore keys you don’t know**, and don’t reject a reply for having one.
- No key is ever removed, renamed or given another type. A key that’s always
  there stays always there; a key that may be null stays nullable.
- No error code is removed or given another meaning, and the exit code always
  follows `retryable`.
- A feature in `features` never leaves.

The contract’s version is 1, and stays 1 for as long as these hold, which is
always.
