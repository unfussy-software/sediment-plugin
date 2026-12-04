# Shelf picker for Pi

Type `/shelf` and some words in [Pi](https://pi.dev), pick a page from your
Sediment shelf in Pi's own list, and the page's text goes into your prompt.
You add your question and send it.

You need Sediment on the same Mac, with its `sediment` command linked
(Sediment's Settings ▸ Terminal), and Pi. It was tried on Pi 1.8.0.

## Install

```
pi install git:github.com/unfussy-software/sediment-plugin
```

Pi reads the repository's root `package.json`, which lists this folder's
extension. Start Pi again, or type `/reload`. To update, run `pi update`. To
remove it, run `pi remove git:github.com/unfussy-software/sediment-plugin`.

That installs from `main`, which takes changes from `dev` after each Sediment
release. To try a change that hasn't reached `main` yet, install from `dev`:

```
pi install git:github.com/unfussy-software/sediment-plugin@dev
```

To try it once without installing, clone the repository and run
`pi -e <clone>/pi-shelf`.

## Use

```
/shelf quarterly report
```

Pi lists the pages on your shelf that match, best first, with their dates and
tags. Choose one with the arrow keys and press Return. The prompt editor then
holds three lines that say what follows, and the page's text below them, with
the cursor at the end for your question:

```
A page from my Sediment shelf: “Quarterly report”
Link: sediment://a/7647gzhgvc95d97z0c4hx3wvjz
The page's full text follows.

Quarterly numbers by region: the north is up and the south is flat.
```
 A long page's text shows as one
line, such as `[paste #1 +312 lines]`, and goes in whole when you send. Press
Escape in the list to leave the prompt empty.

`/shelf` with no words lists your 20 most recent pages.

## Text, not a link

`/shelf` puts the page's text in the prompt, not only its link for the agent
to read later. You picked the page yourself, so it reaches the conversation
whatever the agent does next: with Pi's tools turned off, with a model that
can't run commands, or with a `sediment` the agent's shell can't find. You
also see the text before you send it, and a page that has no text on this Mac
is caught now, while you're still choosing, not later in the agent's turn.

The link still goes in with the text, so the agent can read the page again
with `sediment read <link>` later in a long session. The third line says
plainly that the page's text follows, so the agent takes it as the page, not as
a quote from it. Text past 128 KB is cut, and that line then says it's the
first part and where the whole file is. A page with no text on this Mac goes
in as its link alone, with a line that says why.

## When it can't

Each of these ends in one line at the bottom of Pi's screen, and your prompt
stays as it was, except where the table says otherwise.

| What happened | What you see |
|---|---|
| The `sediment` command isn't installed or linked | The sediment command isn't installed. Install Sediment, then link the command in Sediment's Settings ▸ Terminal. |
| Sediment isn't running | Sediment isn't running. Open Sediment, then try again. `/shelf` never opens Sediment for you. |
| Your Sediment is older than `/shelf` needs | This Sediment is older than /shelf needs. Update Sediment, then try again. |
| The command and the app are different versions | Sediment's own line, which says how to link the command again. |
| Nothing matches | Nothing on your shelf matches. Try other words. |
| Your words start with `#` | Words starting # find tags, not pages. Search with other words. |
| The page isn't downloaded on this Mac | Its link alone goes in the prompt, with a line that says why, and you see: it isn't downloaded on this Mac yet, so only its link is in the prompt. Open it in Sediment to download it. |
| The page has no text on this Mac | Its link alone goes in the prompt, with a line that says why, and you see: it has no text on this Mac, so only its link is in the prompt. |
| The page moved to the Archive or the Trash after the list showed it | Sediment's own line, which says where it went. |
| Sediment takes longer than 20 seconds to answer | Sediment didn't answer in time. Try again in a moment. |

`/shelf` shows your Shelf only, never the Archive or the Trash, and reaches it
only through the `sediment` command.

## How it works

`index.js` registers the command with Pi. `shelf.js` holds the steps, apart
from Pi: the capability check (`sediment --version --json`), the search
(`sediment search <words> --json --no-launch`), the read
(`sediment read <link> --json --no-launch`) and the lead-in. `test.mjs` is the
kit's test: it loads the extension with a stand-in for Pi and runs `/shelf` in
each of the kit's scenarios, and drives `shelf.js`'s steps on their own for
the replies no search leads to. From the repository's root:

```
kit/check-integration pi-shelf
```
