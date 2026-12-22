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
  small example shelf. [Fixtures](#fixtures) says how to read one.

## Contents

| Section | What it tells you |
|---|---|
| [The rules](#the-rules) | The three rules every integration keeps. |
| [The capability check](#the-capability-check) | What this Sediment can do, asked once before anything else. |
| [Not starting Sediment](#not-starting-sediment) | How to keep a command from opening Sediment. |
| [The commands](#the-commands) | The six commands: what each takes and gives. |
| [The artifact](#the-artifact) | The one shape every reply gives an artifact in, and its link. |
| [Failures](#failures) | The error codes, the exit codes and the hints. |
| [Fixtures](#fixtures) | How to read the recorded runs in `fixtures/`. |
| [What&nbsp;will&nbsp;never&nbsp;change](#what-will-never-change) | The promise that the contract only adds. |

## The rules

1. **Reach the shelf only through the `sediment` command.** Don’t read the
   shelf folder or Sediment’s own files. They change between
   releases; the command doesn’t.
2. **Pass `--no-launch` unless the person asked to open Sediment.** Without
   it, a command starts Sediment when it isn’t running. With it, the command
   says Sediment isn’t running, and you can tell the person. See
   [Not starting Sediment](#not-starting-sediment).
3. **Show a person the Shelf first; the Archive when they ask.**
   `search --shelf-first` gives the Shelf’s matches and the Archive’s apart:
   show the Shelf’s, and offer the Archive’s. `read` reads either. Nothing
   here lists the Trash. Without `--shelf-first`, `search` and `find` list
   archived artifacts among the rest, with `archived: true`: keep those for
   when the person asks for the Archive.

## The capability check

Run this once, before anything else:

```sh
sediment --version --json
```

```json
{"build":"530","contract":1,"features":["find","search","read","export","versions","collections","search_shelf_first","read_archived","read_shown"],"version":"0.53.0"}
```

| Key | Type | Means |
|---|---|---|
| `version` | string or null | Sediment’s version. null if the command isn’t inside Sediment. |
| `build` | string or null | Sediment’s build number. null in the same case. |
| `contract` | integer | This contract’s version. It’s 1, and it stays 1: the contract only adds. |
| `features` | array of strings | The commands of this contract that this command has, then what they’ve learnt since: `search_shelf_first`, `read_archived` and `read_shown`. |

It works with Sediment quit, because the command answers it alone: it never
starts Sediment and never reaches it. It takes `--no-launch`, which changes
nothing here. **This is how you tell “update Sediment” from a failure**:

| What happens | What it means |
|---|---|
| The command isn’t found | Sediment isn’t installed, or its command isn’t linked. Sediment’s Settings ▸ Terminal ▸ Command Line Tool links it. |
| The command doesn’t print JSON, or `features` lacks the command you need | Ask the person to update Sediment. |
| Anything else that goes wrong later | That command’s own failure, with a code (see [Failures](#failures)). |

Check `features` for the command you need, not `contract` for a number, and
for what you need it to do: `search_shelf_first` before `search
--shelf-first`, `read_archived` before reading an archived artifact,
`read_shown` before reading `shown` and `saved`.

### When the command and the app differ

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

```text
sediment 0.56.0 (560)
```

or `sediment (version unknown)` when the command isn’t inside Sediment. Both
are “not JSON”: ask the person to update Sediment.

| Feature | In `features` since | The command itself since |
|---|---|---|
| `find` | 0.57.0 | 0.11.0; `find --text` since 0.40.0 |
| `search` | 0.57.0 | 0.57.0 |
| `read` | 0.57.0 | 0.57.0 |
| `export` | 0.59.0 | 0.59.0 |
| `versions` | 0.59.0 | 0.59.0 |
| `collections` | 0.60.0 | 0.60.0 |
| `search_shelf_first` | 0.59.0 | 0.59.0 |
| `read_archived` | 0.59.0 | 0.59.0; before it, `read` refused an archived artifact |
| `read_shown` | 0.61.0 | 0.61.0; before it, `read` gave `text` alone |

0.57.0 is the release that added `--version --json`, so every Sediment that
answers the check in JSON has the first three. Check `features` anyway: a
later feature joins it, as `export`, `versions` and `collections` did, and a Sediment from
before that feature answers the check without it, in the shape of fixture
`version` with that name missing. A Sediment without `search_shelf_first`
refuses `--shelf-first` as an unknown option; one without `read_archived`
refuses an archived artifact with `item_not_found`; one without `read_shown`
answers `read` with `text` alone, so read `text` there.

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
`search-sediment-not-running`, `read-sediment-not-running`,
`export-sediment-not-running`, `versions-sediment-not-running` and
`collections-sediment-not-running`.

## The commands

Every command takes `--json`, and prints its reply on stdout as one JSON
object. Without `--json` it prints text for a person, which can change; parse
only `--json`. `--json` and `--no-launch` are read wherever they stand on the
line; the fixtures put `--no-launch` after the command and `--json` last.

| Command | Gives | Looks in |
|---|---|---|
| [`find`](#sediment-find) | Every artifact a query names, newest first, up to 50 | Shelf&nbsp;and&nbsp;Archive |
| [<code>find&nbsp;--text</code>](#sediment-find---text) | Every artifact whose name, description or text holds the words, newest first, up to 50 | Shelf&nbsp;and&nbsp;Archive |
| [`search`](#sediment-search) | What Search… (⌘K) shows for the words, best first, at most 20 | Shelf&nbsp;and&nbsp;Archive |
| [<code>search&nbsp;--shelf&#8209;first</code>](#sediment-search---shelf-first) | The Shelf’s matches and the Archive’s apart, best first, at most 20 each | Shelf,&nbsp;then&nbsp;Archive |
| [`read`](#sediment-read) | One artifact and its text | Shelf&nbsp;and&nbsp;Archive |
| [`export`](#sediment-export) | One artifact as a PDF, written to a file | Shelf&nbsp;and&nbsp;Archive |
| [`versions`](#sediment-versions) | The versions kept of an artifact, newest first; `--save` writes one to a file | Shelf,&nbsp;Archive and&nbsp;Trash |
| [`collections`](#sediment-collections) | The shelf’s saved collections, in the window’s order; `create` saves a new one | The&nbsp;shelf’s collections |

### `sediment find`

```text
sediment find --json [--no-launch] <query>
```

Every artifact the query names, newest first. A query is a word in the title
or file name, an artifact’s link or its id. No matches is a success with an
empty `items`. More than 50 matches is refused: ask for something narrower.

It lists the Shelf and the Archive, never the Trash. An archived artifact
carries `archived: true`; leave it out of anything a person picks from
(rule 3). Fixture `find-with-archived` lists both.

```json
{"items":[{ …an artifact… }],"ok":true,"schema_version":1}
```

#### `sediment find --text`

```text
sediment find --json [--no-launch] --text <words>
```

`--text` matches every word of the query in an artifact’s file name, title,
description or text, as Sediment’s own Search… (⌘K) matches them, and says
where each matched. Still newest first, never best first, and still at most
50. The reply adds:

| Key | Type | Means |
|---|---|---|
| `applied_flags` | array of strings | The flags this Sediment read: `["text"]`. |
| `text_tokens` | array of strings | The words it searched for. |

Each item carries `matched_in` (see [The artifact](#the-artifact)). For a picker that ranks as
the person types, use `search`; `find --text` is for a list.

Schema: `schema/find.json`. Fixtures: `find`, `find-no-matches`,
`find-not-on-this-shelf`, `find-with-archived`, `find-text`,
`find-sediment-not-running`.

### `sediment search`

```text
sediment search --json [--no-launch] [<words>]
```

What Sediment’s own Search… (⌘K) shows for the words: the best matches
first, at most 20. Made to be called on every keystroke.

- No words gives the 20 most recent artifacts, newest first, with
  `recents: true`: `sediment search --json`, fixture `search-recents`.
- Words starting `#` give the shelf’s tags.
- `trashed_matches` counts the matches in the Trash when nothing else
  matches. They’re never listed.
- Archived artifacts are listed, with `archived: true`, as `find` lists
  them; keep them for when the person asks (rule 3), or ask with
  `--shelf-first`, below. Fixture `search-recents` holds one.
- A word starting `--`, but for `--shelf-first`, is refused as an unknown
  option, `invalid_argument`, never searched for. Drop such words from what
  the person typed.

Each row in `rows` has a `kind`: `artifact`, which carries an artifact’s keys,
or `tag`, which carries `name`, `count` and `meaning`. **Skip a row whose
kind you don’t know**: more kinds may come.

```json
{"ok":true,"schema_version":1,
 "search":{"recents":false,"rows":[{"kind":"artifact", …an artifact… }],"trashed_matches":0}}
```

Schema: `schema/search.json`. Fixtures: `search`, `search-recents`,
`search-tags`, `search-no-matches`, `search-sediment-not-running`.

#### `sediment search --shelf-first`

```text
sediment search --json [--no-launch] --shelf-first [<words>]
```

The Shelf first, and the Archive when the person asks: rule 3’s list. Needs
`search_shelf_first` in `features`.

- `rows` holds the Shelf’s matches alone, best first, at most 20.
- `archived_rows` holds the Archive’s matches alone, best first, at most 20,
  each an `artifact` row with `archived: true`. Each list is ranked by
  Search…’s rule on its own, so an archived match never takes a Shelf
  match’s place. Fixture `search-shelf-first`.
- No words gives the Shelf’s 20 most recent, and words starting `#` the
  tags, as without `--shelf-first`; `archived_rows` is then `[]`.
- `trashed_matches` counts the Trash only when neither list matched.
- `archived_rows` is on every reply to `--shelf-first`, `[]` included, and
  on no other. A Sediment app older than the command answers without it,
  and the command refuses that reply as the version mismatch, fixture
  `search-shelf-first-older-sediment`: treat it as “update Sediment”.

The two lists together aren’t what Search… shows: Search… ranks the Shelf
and the Archive as one list.

```json
{"ok":true,"schema_version":1,
 "search":{"archived_rows":[{"kind":"artifact", …an archived artifact… }],
 "recents":false,"rows":[{"kind":"artifact", …an artifact… }],"trashed_matches":0}}
```

### `sediment read`

```text
sediment read --json [--no-launch] <link, id or path>
```

One artifact as the person sees it, with its text, for handing a person’s
pick to an agent. It takes
a link, an id or the path of the artifact’s file; a relative path is read
against your working directory. Each names the same artifact and gives the
same reply: fixtures `read`, `read-by-id` and `read-by-path`. Anything else
is refused: use `search` or `find` to turn words into a link.

```json
{"item":{ …an artifact… },"ok":true,"saved":{"items":null},"schema_version":1,
 "shown":{"content":"Quarterly numbers by region…","truncated":false},
 "text":{"content":"Quarterly numbers by region…","truncated":false}}
```

| Key in `text` | Type | Means |
|---|---|---|
| `content` | string or null | The artifact’s words, without markup, scripts or styles. null when the file isn’t on this Mac. |
| `truncated` | boolean | true when `content` stops short of the artifact’s end, at 128 KB of text. The whole file is at the artifact’s `path`. |
| `unavailable` | string, only with null `content` | Why there’s no text: `not_downloaded`, the sync provider hasn’t downloaded the file yet, or `missing`, the file is gone. Read a value you don’t know as “no text on this Mac“. |

`shown` is the artifact as the person sees it: Sediment opens it out of
sight with what it saved, runs its scripts, and takes the text a reader
sees, in order, with what a form holds written where it stands: a ticked
box `[x]`, an empty one `[ ]`, a field or a choice in brackets, as
`[x] Book the venue` or `Growth [6%]`. What the artifact hides is left out,
but for a folded section, which is in as if open. So `shown` carries what the
person ticked, typed or chose, and the results the artifact works out from
them; `text` is the words in the file, the hidden ones too. Fixture
`read-shown`. A Sediment without `read_shown` in `features` gives neither
`shown` nor `saved`.

| Key in `shown` | Type | Means |
|---|---|---|
| `content` | string or null | The text a reader sees, whitespace collapsed. null when there is none, and `unavailable` says why. |
| `truncated` | boolean | true when `content` stops short, at 128 KB of text, as `text`’s does. |
| `unavailable` | string, only with null `content` | `not_downloaded` and `missing`, as `text` gives them; `saved_unreadable`, what the artifact saved can’t be read on this Mac, so it isn’t opened, fixture `read-shown-saved-unreadable`; `unfinished`, the artifact didn’t finish opening in 5 seconds, or couldn’t be opened, fixture `read-shown-unfinished`. Read a value you don’t know as “no shown text”, and use `text`. |

`saved` is what the artifact saved, key for key, as it saved it: the names an
agent changing the artifact’s code must keep.

| Key in `saved` | Type | Means |
|---|---|---|
| `items` | object of strings, or null | Each key the artifact saved, and its value as a string. null when it saved nothing, when it’s too large to carry, or when it can’t be read. |
| `saved_at` | string, only when it saved something | When it last saved, ISO 8601 in UTC, to the second. |
| `truncated` | true, only when too large | What it saved is over 128 KB, so `items` is null. The artifact was still opened with it. |
| `unavailable` | string, only when unreadable | `unreadable`: what it saved is there and can’t be read on this Mac, not yet downloaded or out of reach. Read a value you don’t know the same way. |

Reading changes nothing: what the artifact saved is never written, and it
doesn’t save anything while Sediment reads it.

It reads the Shelf and the Archive: an archived artifact’s `item` carries
`archived: true`, fixture `read-archived`. A Sediment without `read_archived`
in `features` refuses one with `item_not_found`. An artifact in the Trash is
refused, saying so, fixture `read-trashed`; one still settling is refused
with `retryable: true`. Nothing is downloaded.

Without `--json` it prints the title, `Path:` and `Link:` lines, a blank line
and the text as shown, `text` where there is none, then what the artifact
saved: ready to paste into an agent’s message.

Schema: `schema/read.json`. Fixtures: `read`, `read-another-artifact`,
`read-by-id`, `read-by-path`, `read-not-downloaded`, `read-archived`,
`read-trashed`, `read-not-on-this-shelf`, `read-not-a-reference`,
`read-sediment-not-running`, `read-older-sediment`, `read-shown`,
`read-shown-unfinished`, `read-shown-saved-unreadable`.

### `sediment export`

```text
sediment export --json [--no-launch] <link or id> <path>
```

One artifact as a PDF, written to a new file at `path`: the PDF Sediment’s
Share as PDF… makes, the whole page as one long page at the width of
Sediment’s default window, in light mode. Sediment draws it without opening
a window. A relative path is read against your working directory, as
`read` reads one.

```json
{"item":{ …an artifact… },"ok":true,"schema_version":1,
 "pdf":{"bytes":48213,"leaves_out":[],"path":"/Users/me/Documents/report.pdf"}}
```

| Key in `pdf` | Type | Means |
|---|---|---|
| `path` | string | The PDF’s absolute path, where the command wrote it. |
| `bytes` | integer | The PDF’s size. |
| `leaves_out` | array of strings | What the PDF may leave out of the page, empty when nothing: `masks`, masked icons; `dynamic_viewport`, a last section sized to the window; `content_filter`, filter effects; `svg_stop_opacity`, the fades in drawings. Read a value you don’t know as something left out. The artifact’s file is the exact copy. |

The reply never holds the PDF itself: read the file at `path`. A canvas that
animates, or what the page shows only as you scroll, may come out blank.

Everything about the path is checked before anything is drawn, and refused
with nothing written:

| The path | Code |
|---|---|
| Doesn’t end in `.pdf` | `unsupported_type` |
| Names a file or folder already there: the command never replaces one | `invalid_argument` |
| Is in a folder that doesn’t exist | `file_not_found` |
| Is at or inside the shelf folder | `invalid_argument` |

A PDF over 20 MB is refused (`file_too_large`).

It exports the Shelf and the Archive. An artifact in the Trash is refused,
saying so; one still settling, or whose file isn’t downloaded to this Mac
yet, is refused with `retryable: true`, and nothing is downloaded.

Schema: `schema/export.json`. Fixtures: `export`, `export-leaves-out`,
`export-archived`, `export-trashed`, `export-not-downloaded`,
`export-not-on-this-shelf`, `export-file-exists`, `export-not-a-pdf`,
`export-in-shelf-folder`, `export-sediment-not-running`,
`export-older-sediment`.

### `sediment versions`

```text
sediment versions --json [--no-launch] <link or id> [--save <hash> <path>]
```

The versions Sediment kept of an artifact’s content, newest first: the ones
its History lists. With `--save`, one of them written to a new file at
`path`, a page you can read, or hand to `sediment update --content` to make
it the artifact’s content again. A relative path is read against your
working directory, as `read` reads one.

```json
{"item":{ …an artifact… },"ok":true,"schema_version":1,
 "versions":[{"bytes":48213,"current":true,"downloaded":true,
   "hash":"e718d10b…","kept_at":"2026-11-30T09:30:00Z"}, …]}
```

| Key in each of `versions` | Type | Means |
|---|---|---|
| `hash` | string | SHA-256 of the version’s text, lowercase hex: the artifact’s `content_hash` when it was kept. |
| `kept_at` | string | When it was kept, ISO 8601 in UTC, to the second. |
| `bytes` | integer | Its size. Absent when its file’s size couldn’t be read. |
| `downloaded` | boolean | Whether its bytes are on this Mac. One that isn’t can’t be saved until your sync provider downloads it. |
| `current` | boolean | Whether it’s the artifact’s content now. |

An artifact with no kept versions answers `"versions":[]`. Every place is
listed, the Archive and the Trash included.

`--save` names the version by its `hash`, or by its first 7 characters or
more. The reply is `version` in place of `versions`: the same keys, and
`path`, where the command wrote the page. It never holds the page itself.

```json
{"item":{ …an artifact… },"ok":true,"schema_version":1,
 "version":{"bytes":76,"current":false,"downloaded":true,"hash":"b43a7629…",
   "kept_at":"2026-11-29T10:00:00Z","path":"/Users/me/Documents/report-first-draft.html"}}
```

The path is checked as `export`’s is, before anything is read, and refused
with nothing written:

| Refused when | Code |
|---|---|
| The path doesn’t end in `.html` | `unsupported_type` |
| The path names a file or folder already there | `invalid_argument` |
| The path is in a folder that doesn’t exist | `file_not_found` |
| The path is at or inside the shelf folder | `invalid_argument` |
| The hash is shorter than 7 characters, or not hex | `invalid_argument` |
| The hash starts more than one version | `invalid_argument` |
| The hash starts no version | `item_not_found` |

A version not on this Mac is refused with `retryable: true`, and nothing is
downloaded.

Schema: `schema/versions.json`. Fixtures: `versions`, `versions-none-kept`,
`versions-save`, `versions-save-unknown-hash`, `versions-save-file-exists`,
`versions-save-not-html`, `versions-not-on-this-shelf`,
`versions-sediment-not-running`, `versions-older-sediment`.

### `sediment collections`

```text
sediment collections --json [--no-launch]
sediment collections create --json [--no-launch] <name> --tag <tag> [--tag <tag>]…
```

The shelf’s saved collections, in the order Sediment’s window lists them,
another Mac’s newest included. A
saved collection is a name for a group of tags: in Sediment it gathers every
artifact carrying any of them. Reach the artifacts with `find --tag`.

```json
{"collections":[{"name":"Quarter close","tags":["q3","finance"]}],
 "ok":true,"schema_version":1}
```

| Key in each of `collections` | Type | Means |
|---|---|---|
| `name` | string | The collection’s name, as it was given. Names are unique, compared ignoring case. |
| `tags` | array of strings | Its tags, lowercase, without `#`, in the order it holds them. |

No collections answers `"collections":[]`.

`create` saves a new collection at the end of the list, as New Collection…
does in Sediment, and replies with the list as it stands after: a
collection it made is last, and a repeat leaves the list as it was, so find
the collection by its name, never by its place. **It’s the one
command here that changes the shelf**, so run it only when the person asks
for a collection. A tag no artifact carries yet is accepted. The same name
with the same tags again changes nothing and succeeds, so a retry is safe;
the same name with other tags is refused. Changing, removing or reordering a
collection is done in Sediment.

| Refused when | Code |
|---|---|
| The name is empty | `invalid_argument` |
| There is no `--tag`, or a value isn’t a tag | `invalid_argument` |
| Another collection has the name, with other tags | `invalid_argument` |
| Sediment couldn’t read the saved collections, which your sync provider may still be downloading | `internal_error`, `retryable` |

Schema: `schema/collections.json`. Fixtures: `collections-none`,
`collections-create`, `collections-create-again`, `collections`,
`collections-create-name-taken`, `collections-create-no-name`,
`collections-create-no-tags`, `collections-create-not-a-tag`,
`collections-create-unreadable`, `collections-sediment-not-running`,
`collections-older-sediment`.

## The artifact

Every reply that names an artifact gives it in one shape: `item` in
`read`, `export` and `versions`, each of `items` in `find`, each `artifact` row in `search`. Every key is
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
| `item_not_found` | The artifact isn’t there: not on this shelf, in the Trash, or not yet settled (then `retryable`). From `read` on a Sediment without `read_archived`, in the Archive too. |
| `invalid_argument` | What you asked for isn’t something the command takes. Change the request. Or the command and the app are different versions: see [the capability check](#when-the-command-and-the-app-differ). |
| `internal_error` | Sediment couldn’t answer. Try again if `retryable`. |
| `unsupported_type` | `export`’s path doesn’t end in `.pdf`, or `versions --save`’s in `.html`. Give one that does. |
| `file_not_found` | `export`’s or `versions --save`’s path is in a folder that doesn’t exist. Create it, or give another. |
| `file_too_large` | `export`’s PDF is over 20 MB, or `versions --save`’s version is over the 2 MB Sediment keeps one at. Nothing was written. |
| `file_unreadable` | `export` or `versions --save` couldn’t write the file. Nothing was left behind. |

The others, `content_changed` and `storage_full`, come from `add` and
`update`, which change artifacts, and this contract doesn’t cover them.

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
is the refusal it prints for a reply from an app of another version, as is
`search-shelf-first-older-sediment`, for a split search answered by an app
from before the split. Only the
shelf folder’s path is replaced, with `/Users/me/Documents/Shelf`; the ids,
links, dates, sizes and hashes are the example shelf’s. Fixture `version`’s
`version` and `build` are examples too.

No fixture records an older Sediment’s answer to the capability check. The
older line isn’t JSON, and an older `features` is this one with names
missing, so a fixture of either would be invented, not recorded.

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

- New keys may appear in any reply, and new commands and capabilities may
  join `features`.
  **Ignore keys you don’t know**, and don’t reject a reply for having one.
- No key is ever removed, renamed or given another type. A key that’s always
  there stays always there; a key that may be null stays nullable.
- No error code is removed or given another meaning, and the exit code always
  follows `retryable`.
- A feature in `features` never leaves.

The contract’s version is 1, and stays 1 for as long as these hold, which is
always.
