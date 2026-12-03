# Sediment's plugins and integrations

Connects agent apps to your [Sediment](https://unfussy.software/sediment)
shelf. Each folder here is one integration, built for one or more apps, and
installed through that app's own way of installing.

| Folder | Works in | What you get | Looked after by |
|---|---|---|---|
| [`sediment`](sediment) | Claude Desktop (Cowork), ChatGPT | Your agent files and finds artifacts on your shelf | Unfussy Software |
| [`sediment-shelf`](sediment-shelf) | Claude Code | `/shelf`: search your shelf beside the chat and mention an artifact in your prompt | Unfussy Software |

You need Sediment on the same Mac. An agent in a terminal, such as Claude Code
or Codex CLI, uses the `sediment` command for its own work; `sediment help`
says how.

## Install the sediment plugin

**Claude Desktop.** Open **Customize** and select **Plugins**, then **Add
marketplace**, and enter `unfussy-software/sediment-plugin`. Then install
**sediment**. Or download `sediment.plugin` from this repository's latest
release, and upload it on the same page. Claude Cowork then has Sediment's
tools.

**ChatGPT.** Open **Plugins** in the sidebar, click **Add** and choose **Add a
marketplace**. In **Source**, enter `unfussy-software/sediment-plugin`. Leave
**Git ref** and **Sparse paths** empty, and click **Add marketplace**. Then
choose **Personal**, open **Sediment** and click **Install plugin**. Start a
new conversation, and Sediment's tools are there. The plugin works in
conversations that run on your Mac, not in ChatGPT on the web or on your phone.

### What it runs

The plugin holds no program of its own. Its one script finds the `sediment`
command inside the Sediment app, at `/Applications/Sediment.app` or wherever
Spotlight finds the app, and runs `sediment mcp`. That is Sediment's own MCP
server, which updates with the app. How an artifact is filed is the server's
to say: it hands its steps to the agent when the session starts, so every app
that connects to it follows the same ones.

The server opens no network connection. It answers your agent, and talks to
the app over a connection that stays on this Mac. What it hands your agent
joins the conversation, like anything else your agent reads. Without
Sediment installed, the script says so and stops.

### What it can reach

The server reaches your shelf only through Sediment itself, asks for no folder
of its own, and deletes nothing. The agent saves each artifact to a folder,
and Sediment files it from there. Any folder works except your shelf's, since
an artifact saved there is already on the shelf. Without a folder, the agent
can send an artifact of up to 32 KB straight to Sediment; for a larger one, it
asks you to connect a folder.

## Install /shelf in Claude Code

In Claude Code, add this repository's marketplace, then install the plugin:

```
/plugin marketplace add unfussy-software/sediment-plugin
/plugin install sediment-shelf@sediment
```

Type `/shelf` to open a pane beside the chat. Type to search your shelf, use
↑ and ↓ to choose an artifact, and press ↩ to mention it in your prompt. The
pane needs the `sediment` command, linked from Sediment's Settings ▸ Terminal,
and says so when your Sediment is too old for it.

The mention is the one Claude Code's `@` menu inserts, so it needs Sediment's
picker connected to Claude Code once. Run this in a terminal, then start a
new Claude Code session:

```
claude mcp add --scope user shelf -- sediment mcp --picker
```

Until you do, ↩ inserts the artifact's link, which your agent reads with
`sediment read`, and the pane offers to run the command for you. It asks
first.

## Build an integration

An integration talks to Sediment only through the `sediment` command and its
JSON, the **integration contract**, which Sediment publishes into `contract/`
with each release. The contract only grows: a new Sediment adds keys and
commands, and never removes or retypes one.

Each integration's folder holds an `integration.json` manifest: what it gives
a person in each app, who looks after it, and how to install it. See
[docs/manifest.md](docs/manifest.md).

Two tiers:

- **First-party** integrations are Unfussy Software's, tested at each Sediment
  release. Only these are listed in the two marketplace files.
- **Community** integrations are their maintainers', checked on each change
  and marked unmaintained when they fall behind.

[CONTRIBUTING.md](CONTRIBUTING.md) shows you how to build one: the rules,
the template in `template/`, and the kit in `kit/`, which checks your
integration without Sediment installed.

Open pull requests against **`dev`**. `main` is what the apps install, so it
takes changes from `dev` alone, when a maintainer promotes them.
`python3 scripts/check.py` and `kit/check-integration --all` run the same
checks CI does.

## License

The files here are licensed under the Apache License 2.0; see `LICENSE`. The
Sediment name and icon are not: `NOTICE` says how they are reserved.
