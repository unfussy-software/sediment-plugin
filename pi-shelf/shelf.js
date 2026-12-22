// The picker's steps, apart from Pi: the capability check, search, read, and
// the words that go in the prompt. It talks to Sediment only through the
// `sediment` command's JSON, the integration contract (contract/README.md).
//
// Every function takes `run(args)`, which runs `sediment` with those arguments
// and resolves to { code, stdout, stderr, killed }. In Pi that is pi.exec; in
// the test it is a plain child process.

/** The contract's commands this picker needs, from `features`. */
export const NEEDS = ["search", "read"];
/** The capability that adds the page as the person sees it, and what it saved, to `read`. */
const SHOWN = "read_shown";

/** A condition to tell the person in one plain line. */
export class Stop extends Error {
  constructor(message, level = "warning") {
    super(message);
    this.level = level;
  }
}

export class NotInstalled extends Stop {
  constructor() {
    super("The sediment command isn't installed. Install Sediment, then link the command in Sediment's Settings ▸ Terminal.");
  }
}

/** Runs one contract command and returns its JSON reply, or throws Stop. */
export async function sediment(run, args) {
  // The capability check answers alone. Everything else passes --no-launch:
  // a picker never starts Sediment, it says Sediment isn't running.
  const flags = args[0] === "--version" ? ["--json"] : ["--json", "--no-launch"];
  const done = await run([...args, ...flags]);
  if (done.code === 0) {
    try {
      return JSON.parse(done.stdout);
    } catch {
      throw new Stop("Sediment answered in a way /shelf doesn't understand. Update Sediment.");
    }
  }
  if (/\bENOENT\b/.test(done.stderr || "")) {
    throw new NotInstalled();
  }
  if (done.killed) {
    throw new Stop("Sediment didn't answer in time. Try again in a moment.");
  }
  let error;
  try {
    error = JSON.parse(done.stderr).error;
  } catch {
    error = undefined;
  }
  if (!error || typeof error !== "object") {
    throw new Stop("Sediment couldn't answer. Try again in a moment.");
  }
  if (error.code === "app_unavailable") {
    throw new Stop("Sediment isn't running. Open Sediment, then try again.");
  }
  if (error.retryable) {
    throw new Stop([error.message, "Try again in a moment."].filter(Boolean).join(" "));
  }
  throw new Stop([error.message, error.hint].filter(Boolean).join(" ") || "Sediment couldn't answer.");
}

/** The capability check: features, not the contract's number. Returns them, for read. */
export async function checkCapabilities(run) {
  let reply;
  try {
    reply = await sediment(run, ["--version"]);
  } catch (error) {
    if (error instanceof NotInstalled) throw error;
    reply = undefined;
  }
  const features = reply && Array.isArray(reply.features) ? reply.features : [];
  if (!NEEDS.every((need) => features.includes(need))) {
    throw new Stop("This Sediment is older than /shelf needs. Update Sediment, then try again.");
  }
  return features;
}

/** The person's words as `search` takes them: none gives the recent pages. */
export function wordsOf(args) {
  return (args || "").trim().split(/\s+/).filter(Boolean);
}

/** The Shelf's pages that match, best first. */
export async function search(run, words) {
  const reply = await sediment(run, ["search", ...words]);
  const rows = (reply && reply.search && reply.search.rows) || [];
  // Skip kinds this picker doesn't know (tags among them), and anything off the Shelf.
  const pages = rows.filter((row) => row && row.kind === "artifact" && !row.archived);
  if (pages.length === 0) {
    if (words.some((word) => word.startsWith("#"))) {
      throw new Stop("Words starting # find tags, not pages. Search with other words.", "info");
    }
    throw new Stop(words.length ? "Nothing on your shelf matches. Try other words." : "Your shelf is empty.", "info");
  }
  return pages;
}

/** One row as the person sees it in the list. The number keeps rows apart. */
export function label(row, index) {
  const date = (row.modified_at || "").slice(0, 10);
  const tags = (row.tags || []).map((tag) => "#" + tag).join(" ");
  return [`${index + 1}. ${row.title}`, date, tags].filter(Boolean).join("  ");
}

/**
 * Reads the picked page: as the person sees it, with what they ticked, typed or
 * chose, where `features` has read_shown and Sediment could show it; otherwise
 * the file's text. Returns { title, link, path, text, truncated, shown, leftOut,
 * saved, unavailable }: `shown` says which text it is, `leftOut` that Sediment
 * couldn't show the page, and `saved` is what the page saved, ready to print.
 * `text` is null when the page has no text on this Mac, and `unavailable` says why.
 * Throws Stop when Sediment refuses the read.
 */
export async function read(run, row, features = []) {
  if (!row.link) {
    throw new Stop(`“${row.title}” is still settling. Try again in a moment.`);
  }
  const reply = await sediment(run, ["read", row.link]);
  const item = reply.item || row;
  const offered = features.includes(SHOWN);
  // An app older than its command gives neither key, and a page drawn on a
  // canvas shows no text: the file's text stands in for both.
  const asShown = (offered && reply.shown) || {};
  const shown = typeof asShown.content === "string" && asShown.content.trim() !== "";
  const text = shown ? asShown : reply.text || {};
  const content = typeof text.content === "string" ? text.content : null;
  return {
    title: item.title,
    link: item.link || row.link,
    path: item.path || row.path,
    text: content,
    truncated: content !== null && text.truncated === true,
    shown,
    leftOut: content !== null && !shown && Boolean(asShown.unavailable),
    saved: content !== null && offered ? savedText(reply.saved) : "",
    unavailable: content === null ? text.unavailable || "unknown" : undefined,
  };
}

/**
 * What the page saved, by the names an agent changing its code must keep: a line
 * saying when, then the items as JSON. "" when it saved nothing. The page wrote
 * them, so a control character JSON lets through is escaped too.
 */
function savedText(saved) {
  if (!saved || !saved.saved_at) return "";
  const when = `What the page saved on ${saved.saved_at.slice(0, 10)} at ${saved.saved_at.slice(11, 16)} UTC`;
  if (!saved.items) return saved.truncated ? `${when} is over 128 KB, too large to show here.` : "";
  const items = JSON.stringify(Object.fromEntries(Object.entries(saved.items).sort(([a], [b]) => (a < b ? -1 : 1))));
  const escape = (character) => "\\u00" + character.charCodeAt(0).toString(16);
  return `${when}:\n${items.replace(/[\x7f-\x9f]/g, escape)}`;
}

/** Why a page has no text, for the lead-in. A reason this picker doesn't know reads as none. */
const NO_TEXT = {
  not_downloaded: "The page's text isn't on this Mac: its file hasn't downloaded yet.",
  missing: "The page's text isn't on this Mac: its file is gone.",
};

/**
 * The lead-in: the title, the link, and a line that says plainly what follows,
 * so the agent reads the page as the page and not as a quote from it
 * (CONTRIBUTING.md, “Framing a page for an agent”).
 */
export function leadIn(page) {
  let says;
  if (page.text === null) {
    says = `${NO_TEXT[page.unavailable] || "The page's text isn't on this Mac."} Only the link is here.`;
  } else if (page.shown) {
    const marks = "what's ticked, typed or chosen";
    says = page.truncated
      ? `The first part of the page as I see it follows, with ${marks} in it. It stops at 128 KB; the whole page is the file at ${page.path}, without ${marks}.`
      : `The page as I see it follows, with ${marks} in it.`;
  } else if (page.truncated) {
    says = `The first part of the page's text follows. It stops at 128 KB; the whole page is the file at ${page.path}.`;
  } else {
    says = "The page's full text follows.";
  }
  if (page.leftOut) {
    says += " It leaves out what's ticked, typed or chosen in the page: Sediment couldn't show it as I see it.";
  }
  return [`A page from my Sediment shelf: “${page.title}”`, `Link: ${page.link}`, says].join("\n");
}

/** What goes in the prompt: the lead-in, the page's text if it has any, what it saved, and room for the question. */
export function forPrompt(page) {
  if (page.text === null) return { header: leadIn(page) + "\n\n", body: "", end: "" };
  return { header: leadIn(page) + "\n\n", body: [page.text, page.saved].filter(Boolean).join("\n\n"), end: "\n\n" };
}
