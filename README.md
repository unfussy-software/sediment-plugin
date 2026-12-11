# Sediment integrations

Plugins and extensions that connect agent apps to
[Sediment](https://unfussy.software/sediment), the Mac app that keeps your
HTML artifacts on one shelf. Your agent files what it makes to the shelf; you
pick a page from the shelf and hand it to the conversation.

Each folder is one integration, installed through its app's own plugin or
extension system.

## Integrations

| Integration | App | What you get | Level |
|---|---|---|---|
| [`sediment`](sediment) | Claude Desktop (Cowork), ChatGPT | Your agent files artifacts to the shelf and finds them. | 1 · Files |
| [`cc-shelf`](cc-shelf) | Claude Code | `/shelf`: a pane to search the shelf, preview a page, and mention it in your prompt. | 4 · Browses |
| [`pi-shelf`](pi-shelf) | Pi | `/shelf`: pick a page, and its text goes into your prompt. | 3 · Picks |
| [`template`](template) | Any | A working picker to start from. | 3 · Picks |

Pickers are named `{app}-shelf`.

| Level | You get |
|---|---|
| 1 · Files | Your agent files pages to the shelf and finds them. |
| 2 · Reads | Your agent reads the shelf when you ask. |
| 3 · Picks | You choose a page, and it reaches the conversation. |
| 4 · Browses | A live view beside the chat: search, preview, tags. |

Terminal agents already file and find through the `sediment` command, with no
integration; see `sediment help`. `sediment connect` lists the agent apps on
your Mac and what each can do with the shelf.

## Requirements

- Sediment, on the same Mac.
- The `sediment` command on your `PATH`, linked from Sediment's **Settings ▸
  Terminal**. Pickers call it; the `sediment` plugin finds it inside the app.

## Install

### Claude Desktop

1. Open **Customize ▸ Plugins** and choose **Add marketplace**.
2. Enter `unfussy-software/sediment-plugin`.
3. Install **sediment**.

### ChatGPT

1. Open **Plugins**, click **Add**, and choose **Add a marketplace**.
2. Enter `unfussy-software/sediment-plugin` as **Source**, leaving **Git ref**
   and **Sparse paths** empty.
3. Under **Personal**, open **Sediment** and click **Install plugin**.

Works in conversations that run on your Mac, not on the web or on mobile.

### Claude Code

1. Add the marketplace:

   ```
   /plugin marketplace add unfussy-software/sediment-plugin
   ```

2. Install `cc-shelf`:

   ```
   /plugin install cc-shelf@sediment
   ```

3. Reload plugins:

   ```
   /reload-plugins
   ```

4. Run `/shelf`. Type to search, ↑ ↓ to choose, ↩ to insert a mention.
5. Choose **Connect…** in the pane (⇥ ↩) once to enable the `@` menu as well,
   then run `/reload-plugins`: `@shelf:` lists your pages.

A mention such as `@shelf:pricing-memo` attaches the page's title, link and
text. Until the `@` menu is enabled, ↩ inserts the page's link, which the
agent reads with `sediment read`.

To use the `@` menu picker alone, without the pane, run this, then `/reload-plugins` in any open session:

```
claude mcp add --scope user shelf -- sediment mcp --picker
```

### Pi

1. Install the extension:

   ```
   pi install git:github.com/unfussy-software/sediment-plugin
   ```

2. Restart Pi, or run `/reload`.
3. Run `/shelf <words>` and pick a page. Its text goes into your prompt.

See [`pi-shelf/README.md`](pi-shelf/README.md).

## Privacy and access

- **Local only.** Integrations reach Sediment through the `sediment` command,
  which talks to the app over a local socket. None opens a network connection.
- **Shelf first.** Pickers show the Shelf. `/shelf` in Claude Code lists the
  Archive's matches only when you ask, behind one row; none shows the Trash.
- **No launching.** A picker never starts Sediment; it reports that Sediment
  isn't running.
- **No deleting.** The `sediment` plugin files and finds; it can't delete.
- **Picked pages join the conversation,** like anything else the agent reads.

The `sediment` plugin ships no program of its own: its one script locates the
`sediment` command inside Sediment.app and runs `sediment mcp`, Sediment's MCP
server, which updates with the app.

## Build an integration

Integrations talk to Sediment only through the `sediment` command's JSON: the
**integration contract**. Each Sediment release publishes it to
[`contract/`](contract), with a JSON Schema per reply and recorded sample
replies. The contract is additive: keys and commands are added, never removed
or retyped.

Sediment needn't be installed. [`kit/`](kit) stands in for it, replaying the
sample replies, and checks the rules: Shelf first, `--no-launch`, contract
commands only, and a clean message instead of a crash on failure.

| Read | For |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Levels, rules, framing a page for an agent, running the kit |
| [contract/README.md](contract/README.md) | Each command's output, keys and failures |
| [template/](template) | A working picker in Python |
| [docs/manifest.md](docs/manifest.md) | The `integration.json` manifest |

**First-party** integrations are maintained by Unfussy Software, tested at
each Sediment release, and the only ones in the marketplace files.
**Community** integrations are maintained by their authors, checked by CI on
every change, and marked unmaintained when they fall behind.

Open pull requests against `dev`. `main` is what the apps install; it takes
`dev` when a maintainer promotes it after a Sediment release. CI runs:

```
python3 scripts/check.py
kit/check-integration --all
```

## Repository layout

| Path | Holds |
|---|---|
| `sediment/`, `cc-shelf/`, `pi-shelf/` | Integrations |
| `template/` | Starter picker |
| `contract/` | The integration contract, published by Sediment; don't edit |
| `kit/` | `fake-sediment`, `check-integration` |
| `docs/` | Manifest reference |
| `.claude-plugin/`, `.agents/plugins/` | Marketplaces for Claude and ChatGPT |
| `package.json` | Pi package entry point |
| `scripts/check.py` | Structure check |

## License

[Apache License 2.0](LICENSE), except the Sediment name and icon; see
[NOTICE](NOTICE).
