// The kit's test for /shelf. kit/check-integration runs it once per scenario,
// with its fake `sediment` first on PATH and SEDIMENT_KIT_SCENARIO naming the
// Sediment it plays.
//
// Pi isn't needed: the test loads the extension with a stand-in for Pi that
// runs `sediment` the way pi.exec does (no shell, a missing command is exit 1),
// picks the first row in the list, and records what the person would see. It
// also drives shelf.js's steps on their own, for the replies no search leads
// to. Node's standard library only.
import { spawn } from "node:child_process";
import piShelf from "./index.js";
import { forPrompt, read } from "./shelf.js";

const scenario = process.env.SEDIMENT_KIT_SCENARIO || "ok";

function exec(command, args, env) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const child = spawn(command, args, { shell: false, stdio: ["ignore", "pipe", "pipe"], env });
    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    child.on("error", (error) => resolve({ stdout, stderr: stderr || error.message, code: 1, killed: false }));
    child.on("close", (code) => resolve({ stdout, stderr, code: code ?? 1, killed: false }));
  });
}

/**
 * Runs `/shelf <args>` once. `pick` chooses from the list: a row number, or
 * null for Escape. `link` swaps the picked row's link for another before the read.
 * `fixture` names the reply the fake gives, where it has several for one read.
 */
async function shelf(args, { pick = 1, mode = "tui", link, fixture } = {}) {
  const seen = { list: null, editor: "", notes: [] };
  const commands = {};
  piShelf({
    registerCommand: (name, options) => (commands[name] = options),
    exec: (command, argv) => exec(command, argv.map((arg) => (link && arg.startsWith("sediment://") ? link : arg)),
                                  fixture ? { ...process.env, SEDIMENT_KIT_FIXTURE: fixture } : process.env),
  });
  const ctx = {
    hasUI: true,
    mode,
    signal: undefined,
    ui: {
      select: async (title, options) => {
        seen.list = { title, options };
        return pick === null ? undefined : options[pick - 1];
      },
      setEditorText: (text) => (seen.editor = text),
      pasteToEditor: (text) => (seen.editor += text),
      notify: (message, level) => seen.notes.push(`${level}: ${message}`),
    },
  };
  await commands.shelf.handler(args, ctx);
  return seen;
}

function show(seen) {
  const lines = [];
  if (seen.list) lines.push(`list “${seen.list.title}”:`, ...seen.list.options.map((option) => `  ${option}`));
  if (seen.editor) lines.push("editor:", ...seen.editor.trimEnd().split("\n").map((line) => `  ${line}`));
  lines.push(...seen.notes);
  return lines.join("\n");
}

// The lead-in, in each of its forms (CONTRIBUTING.md, “Framing a page
// for an agent”).
const QUARTERLY = "sediment://a/7647gzhgvc95d97z0c4hx3wvjz";
const FIELD_NOTES = "sediment://a/64y2md56rk9sttdj9xa7kv422f"; // read-not-downloaded.json
const SHOWN = `A page from my Sediment shelf: “Quarterly report”
Link: ${QUARTERLY}
The page as I see it follows, with what's ticked, typed or chosen in it.

Quarterly numbers by region: the north is up and the south is flat.

`;
const SHOWN_AND_SAVED = `A page from my Sediment shelf: “Quarterly report”
Link: ${QUARTERLY}
The page as I see it follows, with what's ticked, typed or chosen in it.

Quarterly numbers by region: the north is up and the south is flat. Region [North]

What the page saved on 2026-12-01 at 09:00 UTC:
{"region":"\\"north\\""}

`;
const NOT_SHOWN = `A page from my Sediment shelf: “Quarterly report”
Link: ${QUARTERLY}
The page's full text follows. It leaves out what's ticked, typed or chosen in the page: Sediment couldn't show it as I see it.

Quarterly numbers by region: the north is up and the south is flat.

`;
const FULL = `A page from my Sediment shelf: “Quarterly report”
Link: ${QUARTERLY}
The page's full text follows.

Quarterly numbers by region: the north is up and the south is flat.

`;
const SHOWN_TRUNCATED = `A page from my Sediment shelf: “Long read”
Link: sediment://a/1111111111111111111111111
The first part of the page as I see it follows, with what's ticked, typed or chosen in it. It stops at 128 KB; the whole page is the file at /Users/me/Documents/Shelf/long.html, without what's ticked, typed or chosen.

[x] The first 128 KB…

What the page saved on 2026-12-01 at 09:00 UTC is over 128 KB, too large to show here.

`;
const TRUNCATED = `A page from my Sediment shelf: “Long read”
Link: sediment://a/1111111111111111111111111
The first part of the page's text follows. It stops at 128 KB; the whole page is the file at /Users/me/Documents/Shelf/long.html.

The first 128 KB…

`;
const NOT_DOWNLOADED = `A page from my Sediment shelf: “Field notes”
Link: ${FIELD_NOTES}
The page's text isn't on this Mac: its file hasn't downloaded yet. Only the link is here.

`;
const MISSING = `A page from my Sediment shelf: “Field notes”
Link: ${FIELD_NOTES}
The page's text isn't on this Mac: its file is gone. Only the link is here.

`;

const EXPECT = {
  ok: ["1. Quarterly report  2026-11-30  #finance #q3", "2. Weekly notes  2026-11-28  #team",
       "“Quarterly report” is in the prompt."],
  empty: ["Nothing on your shelf matches."],
  "not-installed": ["The sediment command isn't installed. Install Sediment, then link the command in Sediment's Settings ▸ Terminal."],
  "not-running": ["Sediment isn't running. Open Sediment, then try again."],
  older: ["This Sediment is older than /shelf needs. Update Sediment, then try again."],
  "different-versions": ["different versions"],
};

const failures = [];
function expect(name, seen, wanted, unwanted = []) {
  const shown = show(seen);
  const missing = wanted.filter((line) => !shown.includes(line));
  const extra = unwanted.filter((line) => shown.includes(line));
  if (missing.length || extra.length) {
    failures.push(`${name}: the person saw:\n${shown}\n` +
      missing.map((line) => `It should have shown: ${line}`).concat(
        extra.map((line) => `It shouldn't have shown: ${line}`)).join("\n"));
  }
  return shown;
}

function expectText(name, actual, wanted) {
  if (actual !== wanted) failures.push(`${name}: the prompt held:\n${actual}\nIt should have held:\n${wanted}`);
}

/** The text of a prompt as forPrompt builds it. */
function prompt(page) {
  const { header, body, end } = forPrompt(page);
  return header + body + end;
}

const main = await shelf("quarterly");
const shown = expect(`/shelf quarterly in ${scenario}`, main, EXPECT[scenario] || []);
if (scenario !== "ok" && main.editor) failures.push(`In ${scenario}, /shelf put text in the prompt:\n${main.editor}`);

if (scenario === "ok") {
  // The page goes in as the person sees it; it saved nothing, so nothing follows.
  expectText("/shelf quarterly", main.editor, SHOWN);
  // A page the person changed: their choice in the text, then what it saved.
  expectText("/shelf on a page someone changed",
    (await shelf("quarterly", { fixture: "read-shown" })).editor, SHOWN_AND_SAVED);
  // Sediment couldn't show it: the file's text, and both the agent and the person are told.
  for (const fixture of ["read-shown-unfinished", "read-shown-saved-unreadable"]) {
    const notShown = await shelf("quarterly", { fixture });
    expectText(`/shelf on ${fixture}`, notShown.editor, NOT_SHOWN);
    expect(`/shelf on ${fixture}`, notShown,
      ["warning: “Quarterly report” is in the prompt without what's ticked, typed or chosen in it"]);
  }
  // Escape leaves the prompt as it was, and reads nothing.
  const cancelled = await shelf("quarterly", { pick: null });
  if (cancelled.editor || cancelled.notes.length) failures.push(`Escape changed something:\n${show(cancelled)}`);
  // No words list the recent pages.
  expect("/shelf with no words", await shelf(""), ["list “Your shelf: recent pages”:", "1. Quarterly report"]);
  // Words starting # find tags, which aren't pages.
  expect("/shelf #finance", await shelf("#finance"), ["Words starting # find tags, not pages."]);
  // Over RPC, where a paste replaces the editor's text, the page still goes in whole.
  expectText("/shelf over RPC", (await shelf("quarterly", { mode: "rpc" })).editor, SHOWN);
  // A page not downloaded on this Mac: its link alone, with why, and a warning.
  const notDownloaded = await shelf("quarterly", { link: FIELD_NOTES });
  expectText("/shelf on a page not downloaded", notDownloaded.editor, NOT_DOWNLOADED);
  expect("/shelf on a page not downloaded", notDownloaded,
    ["warning: “Field notes” isn't downloaded on this Mac yet, so only its link is in the prompt."]);

  // The steps on their own, for replies no search leads to.
  const sedimentRun = (argv) => exec("sediment", argv, process.env);
  const fieldNotes = await read(sedimentRun, { title: "Field notes", link: FIELD_NOTES });
  expectText("read, then forPrompt, on a page not downloaded", prompt(fieldNotes), NOT_DOWNLOADED);
  expectText("forPrompt on a page whose file is gone",
    prompt({ ...fieldNotes, unavailable: "missing" }), MISSING);
  // A Sediment without read_shown: the file's text, as before, whatever else the reply holds.
  const quarterly = { title: "Quarterly report", link: QUARTERLY };
  expectText("read without read_shown", prompt(await read(sedimentRun, quarterly, ["search", "read"])), FULL);
  // read_shown offered, but the app that answered is older than the command: no shown, no saved.
  const answers = (reply) => async () => ({ code: 0, stdout: JSON.stringify(reply), stderr: "", killed: false });
  const SHOWS = ["search", "read", "read_shown"];
  const plain = { ok: true, schema_version: 1, item: { ...quarterly, path: "/Users/me/Documents/Shelf/report.html" },
    text: { content: "Quarterly numbers by region: the north is up and the south is flat.", truncated: false } };
  expectText("read from an older app", prompt(await read(answers(plain), quarterly, SHOWS)), FULL);
  // A page drawn on a canvas shows no text: the file's stands.
  expectText("read of a page that shows no text",
    prompt(await read(answers({ ...plain, shown: { content: " \n", truncated: false }, saved: { items: null } }),
      quarterly, SHOWS)), FULL);
  // What the page saved is the page's own: a control character in it never reaches the terminal.
  const escaped = prompt(await read(answers({ ...plain, shown: { content: "Shown", truncated: false },
    saved: { items: { b: "\u009b2J", a: "1" }, saved_at: "2026-12-01T09:00:00Z" } }), quarterly, SHOWS));
  if (!escaped.includes('{"a":"1","b":"\\u009b2J"}')) failures.push(`Saved data went in as:\n${escaped}`);
  // `read` answers with at most 128 KB of text, and says when it stopped short.
  const longRead = {
    ok: true, schema_version: 1,
    item: { title: "Long read", link: "sediment://a/1111111111111111111111111",
            path: "/Users/me/Documents/Shelf/long.html" },
    text: { content: "The first 128 KB…", truncated: true },
  };
  const truncated = await read(async () => ({ code: 0, stdout: JSON.stringify(longRead), stderr: "", killed: false }),
    { title: "Long read", link: longRead.item.link });
  expectText("read, then forPrompt, on a page past 128 KB", prompt(truncated), TRUNCATED);
  const longShown = { ...longRead, shown: { content: "[x] The first 128 KB…", truncated: true },
    saved: { items: null, saved_at: "2026-12-01T09:00:00Z", truncated: true } };
  expectText("read, then forPrompt, on a shown page past 128 KB",
    prompt(await read(answers(longShown), longShown.item, SHOWS)), SHOWN_TRUNCATED);
}

if (failures.length) {
  console.log(failures.join("\n\n"));
  process.exit(1);
}
console.log(`${scenario}: ${shown.trim().split("\n").pop()}`);
