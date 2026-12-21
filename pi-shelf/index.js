// /shelf for Pi: search your Sediment shelf, pick a page in Pi's own list,
// and its text goes into the prompt editor for you to add to and send.
import { checkCapabilities, forPrompt, label, read, search, Stop, wordsOf } from "./shelf.js";

/** How long one sediment call may take before /shelf gives up on it. */
const TIMEOUT_MS = 20000;

/** @param {import("@earendil-works/pi-coding-agent").ExtensionAPI} pi */
export default function piShelf(pi) {
  pi.registerCommand("shelf", {
    description: "Pick a page from your Sediment shelf and put it in the prompt",
    handler: async (args, ctx) => {
      if (!ctx.hasUI) {
        // Print and JSON modes have no list to pick from.
        console.error("/shelf needs Pi's interactive screen to show your pages.");
        return;
      }
      const run = (argv) => pi.exec("sediment", argv, { timeout: TIMEOUT_MS, signal: ctx.signal });
      try {
        const features = await checkCapabilities(run);
        const words = wordsOf(args);
        const rows = await search(run, words);
        const labels = rows.map(label);
        const title = words.length ? `Your shelf: ${words.join(" ")}` : "Your shelf: recent pages";
        const chosen = await ctx.ui.select(title, labels);
        if (chosen === undefined) return; // Escape: the person changed their mind.
        const page = await read(run, rows[labels.indexOf(chosen)], features);
        const { header, body, end } = forPrompt(page);
        if (ctx.mode === "tui") {
          // The lead-in as text, so you see which page it is; the body pasted,
          // so Pi folds a long page into one line and sends it whole; then a
          // blank line, outside the fold, for your question.
          ctx.ui.setEditorText(header);
          if (body) ctx.ui.pasteToEditor(body);
          if (end) ctx.ui.pasteToEditor(end);
        } else {
          // Elsewhere (RPC) a paste replaces the editor's text, so set it once.
          ctx.ui.setEditorText(header + body + end);
        }
        if (page.text === null) {
          const why = page.unavailable === "not_downloaded"
            ? "isn't downloaded on this Mac yet, so only its link is in the prompt. Open it in Sediment to download it."
            : "has no text on this Mac, so only its link is in the prompt.";
          ctx.ui.notify(`“${page.title}” ${why}`, "warning");
        } else if (page.leftOut) {
          ctx.ui.notify(`“${page.title}” is in the prompt without what's ticked, typed or chosen in it: Sediment couldn't show the page. Try again, or tell your agent what you changed.`, "warning");
        } else {
          ctx.ui.notify(`“${page.title}” is in the prompt. Add your question, then send it.`, "info");
        }
      } catch (error) {
        if (error instanceof Stop) {
          ctx.ui.notify(error.message, error.level);
        } else {
          ctx.ui.notify(`/shelf couldn't finish: ${error && error.message ? error.message : error}`, "error");
        }
      }
    },
  });
}
