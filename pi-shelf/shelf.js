// The picker's steps, apart from Pi: the capability check, search, read, and
// the words that go in the prompt. It talks to Sediment only through the
// `sediment` command's JSON, the integration contract (contract/README.md).
//
// Every function takes `run(args)`, which runs `sediment` with those arguments
// and resolves to { code, stdout, stderr, killed }. In Pi that is pi.exec; in
// the test it is a plain child process.

/** The contract's commands this picker needs, from `features`. */
export const NEEDS = ["search", "read"];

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

/** The capability check: features, not the contract's number. */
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
 * Reads the picked page. Returns { title, link, path, text, truncated, unavailable }:
 * `text` is null when the page has no text on this Mac, and `unavailable` says why.
 * Throws Stop when Sediment refuses the read.
 */
export async function read(run, row) {
  if (!row.link) {
    throw new Stop(`“${row.title}” is still settling. Try again in a moment.`);
  }
  const reply = await sediment(run, ["read", row.link]);
  const item = reply.item || row;
  const text = reply.text || {};
  const content = typeof text.content === "string" ? text.content : null;
  return {
    title: item.title,
    link: item.link || row.link,
    path: item.path || row.path,
    text: content,
    truncated: content !== null && text.truncated === true,
    unavailable: content === null ? text.unavailable || "unknown" : undefined,
  };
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
  } else if (page.truncated) {
    says = `The first part of the page's text follows. It stops at 128 KB; the whole page is the file at ${page.path}.`;
  } else {
    says = "The page's full text follows.";
  }
  return [`A page from my Sediment shelf: “${page.title}”`, `Link: ${page.link}`, says].join("\n");
}

/** What goes in the prompt: the lead-in, the page's text if it has any, and room for the question. */
export function forPrompt(page) {
  if (page.text === null) return { header: leadIn(page) + "\n\n", body: "", end: "" };
  return { header: leadIn(page) + "\n\n", body: page.text, end: "\n\n" };
}
