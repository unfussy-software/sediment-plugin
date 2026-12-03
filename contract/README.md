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
  small example shelf.

## The rules

1. **Reach the shelf only through the `sediment` command.** Don’t read the
   shelf folder or Sediment’s own files. They change between
   releases; the command doesn’t.
2. **Pass `--no-launch` unless the person asked to open Sediment.** Without
   it, a command starts Sediment when it isn’t running. With it, the command
   says Sediment isn’t running, and you can tell the person.
3. **Show a person the Shelf only.** `search` and `read` already leave out
   the Archive and the Trash. `find` returns archived artifacts too, with
   `archived: true`: leave those out of anything a person picks from.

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
| `features` | array of strings | The commands of this contract that this Sediment has. |

It works with Sediment quit, because the command answers it alone. **This is
how you tell “update Sediment” from a failure**:

- The command isn’t found: Sediment isn’t installed, or its command isn’t
  linked. Sediment’s Settings ▸ Terminal links it.
- The command doesn’t print JSON, or `features` lacks the command you need:
  ask the person to update Sediment.
- Anything else that goes wrong later is that command’s own failure, with a
  code (see Failures).

Check `features` for the command you need, not `contract` for a number.

## The commands

Every command takes `--json`, and prints its reply on stdout as one JSON
object. Without `--json` it prints text for a person, which can change; parse
only `--json`.

### `sediment find --json <query>`

Every artifact the query names, newest first. A query is a word in the title
or file name, an artifact’s link or its id. No matches is a success with an
empty `items`. More than 50 matches is refused: ask for something narrower.

```json
{"items":[{ …an artifact… }],"ok":true,"schema_version":1}
```

Schema: `schema/find.json`. Fixtures: `find`, `find-no-matches`,
`find-not-on-this-shelf`.

### `sediment search --json <words>`

What Sediment’s own Search… (⌘K) shows for the words: the best matches
first, at most 20. Made to be called on every keystroke.

- No words gives the 20 most recent artifacts, with `recents: true`.
- Words starting `#` give the shelf’s tags.
- `trashed_matches` counts the matches in the Trash when nothing else
  matches. They’re never listed.

Each row in `rows` has a `kind`: `artifact`, which carries an artifact’s keys,
or `tag`, which carries `name`, `count` and `meaning`. **Skip a row whose
kind you don’t know**: more kinds may come.

```json
{"ok":true,"schema_version":1,
 "search":{"recents":false,"rows":[{"kind":"artifact", …an artifact… }],"trashed_matches":0}}
```

Schema: `schema/search.json`. Fixtures: `search`, `search-tags`,
`search-no-matches`.

### `sediment read --json <link>`

One artifact and its text, for handing a person’s pick to an agent. It takes
a link, an id or the path of the artifact’s file. Anything else is refused:
use `search` or `find` to turn words into a link.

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

Schema: `schema/read.json`. Fixtures: `read`, `read-not-downloaded`,
`read-archived`, `read-trashed`, `read-not-on-this-shelf`,
`read-not-a-reference`, `read-sediment-not-running`, `read-older-sediment`.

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
| `invalid_argument` | What you asked for isn’t something the command takes. Change the request. |
| `internal_error` | Sediment couldn’t answer. Try again if `retryable`. |

The others, `file_not_found`, `file_unreadable`, `file_too_large`,
`unsupported_type`, `content_changed` and `storage_full`, come from commands
that write, which this contract doesn’t cover.

**An older Sediment** that doesn’t know a command answers with
`invalid_argument` and the message “The sediment command and the Sediment
app are different versions.” Run the capability check to be sure; fixture
`read-older-sediment` shows it.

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
