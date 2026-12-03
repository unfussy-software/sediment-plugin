// The kit's test for /shelf. kit/check-integration runs it once per scenario,
// with its fake `sediment` first on PATH and SEDIMENT_KIT_SCENARIO naming the
// Sediment it plays.
//
// Pi isn't needed: the test loads the extension with a stand-in for Pi that
// runs `sediment` the way pi.exec does (no shell, a missing command is exit 1),
// picks the first row in the list, and records what the person would see.
// Node's standard library only.
import { spawn } from "node:child_process";
import piShelf from "./index.js";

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

/** Runs `/shelf <args>` once. `pick` chooses from the list: a row number, or null for Escape. */
async function shelf(args, { pick = 1, env = process.env, mode = "tui" } = {}) {
  const seen = { list: null, editor: "", notes: [] };
  const commands = {};
  piShelf({
    registerCommand: (name, options) => (commands[name] = options),
    exec: (command, argv) => exec(command, argv, env),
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

const EXPECT = {
  ok: ["1. Quarterly report  2026-11-30  #finance #q3", "2. Weekly notes  2026-11-28  #team",
       "From my Sediment shelf, “Quarterly report” (sediment://a/7647gzhgvc95d97z0c4hx3wvjz):",
       "Quarterly numbers by region", "“Quarterly report” is in the prompt."],
  empty: ["Nothing on your shelf matches."],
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

const main = await shelf("quarterly");
const shown = expect(`/shelf quarterly in ${scenario}`, main, EXPECT[scenario] || []);
if (scenario !== "ok" && main.editor) failures.push(`In ${scenario}, /shelf put text in the prompt:\n${main.editor}`);

if (scenario === "ok") {
  // Escape leaves the prompt as it was, and reads nothing.
  const cancelled = await shelf("quarterly", { pick: null });
  if (cancelled.editor || cancelled.notes.length) failures.push(`Escape changed something:\n${show(cancelled)}`);
  // No words list the recent pages.
  expect("/shelf with no words", await shelf(""), ["list “Your shelf: recent pages”:", "1. Quarterly report"]);
  // Words starting # find tags, which aren't pages.
  expect("/shelf #finance", await shelf("#finance"), ["Words starting # find tags, not pages."]);
  // Over RPC, where a paste replaces the editor's text, the page still goes in whole.
  expect("/shelf over RPC", await shelf("quarterly", { mode: "rpc" }),
    ["From my Sediment shelf, “Quarterly report”", "Quarterly numbers by region"]);
  // Without the sediment command, one plain line.
  expect("/shelf without the command", await shelf("quarterly", { env: { ...process.env, PATH: "/nonexistent" } }),
    ["The sediment command isn't installed."]);
}

if (failures.length) {
  console.log(failures.join("\n\n"));
  process.exit(1);
}
console.log(`${scenario}: ${shown.trim().split("\n").pop()}`);
