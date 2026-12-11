// What the /shelf pane asks, and how it reads the answers.
//
// The shelf comes through the `sediment` command alone, by Sediment's
// integration contract (contract/README.md at this repository's root):
// `--version --json` says whether this Sediment has what the pane needs,
// `search` ranks (Search…'s answer, best first, at most 20 rows), and `read`
// gives the selected row's text. Every call carries `--no-launch` but
// `--version`, which the command answers alone, with Sediment quit too.
//
// The Shelf is eager, the Archive lazy. A Sediment with ARCHIVE_FEATURES
// ranks the Shelf's matches and the Archive's apart (SHELF_FIRST), and the
// pane offers the Archive's behind one row; an older one lists both in one
// ranking, and the pane drops the archived rows, as it always has.
//
// The mention is Claude Code's own: the `@shelf:<uri>` its `@` menu inserts
// for the picker server, `sediment mcp --picker`. The pane never spells a
// URI. It asks Claude Code what the server lists, through Claude Code's
// ListMcpResourcesTool, and joins a row to one resource by name, then by
// description (`resourceFor`). A row that joins to none inserts its link.

import type { EngineInterface } from 'claude-code'

import type { ShelfRow } from '../types'

/** What `$.mcp.connect` and `claude mcp add` call the picker server. */
export const SERVER = 'shelf'
/** What connects it, run only once the person has said yes. */
export const CONNECT_ARGV = ['claude', 'mcp', 'add', '--scope', 'user', SERVER, '--', 'sediment', 'mcp', '--picker']
/** The commands of the contract the pane needs (`features`). */
export const FEATURES = ['search', 'read']
/**
 * The commands that reach the Archive on request: `search --shelf-first`,
 * and `read` of an archived artifact. Working names until Sediment ships
 * them (SED-403); without them the pane shows the Shelf alone.
 */
export const ARCHIVE_FEATURES = ['search_shelf_first', 'read_archived']
/** The `search` flag that ranks the Shelf's matches and the Archive's apart. */
export const SHELF_FIRST = '--shelf-first'
/** The `search` key that holds the Archive's matches under SHELF_FIRST. */
export const ARCHIVED_ROWS = 'archived_rows'
/** How long one `sediment` call may take before it counts as failed. */
const TIMEOUT_MS = 10_000
/** How long `claude mcp add` may take. */
const CONNECT_TIMEOUT_MS = 30_000
/** How much of a page's text the excerpt shows. */
export const EXCERPT_CHARACTERS = 280

/** Why a call didn't give an answer, as the pane says it. */
export type Failure =
  | { phase: 'missing' }
  | { phase: 'notRunning' }
  | { phase: 'older' }
  | { phase: 'failed'; message: string }

export type Outcome<T> = { ok: true; value: T } | ({ ok: false } & Failure)

// MARK: - the capability check

/** What this Sediment can do past FEATURES: reach the Archive on request. */
export type Capability = { archive: boolean }

/**
 * Whether this `sediment` has every command in FEATURES, and whether it has
 * ARCHIVE_FEATURES too. No JSON, or a command of FEATURES missing from
 * `features`, is a Sediment older than /shelf; ARCHIVE_FEATURES missing is
 * only a Sediment whose pane shows the Shelf alone.
 */
export async function capable($: EngineInterface): Promise<Outcome<Capability>> {
  const ran = await run($, ['sediment', '--version', '--json'])
  if (!ran.ok) return ran
  const features = parse(ran.value.stdout)?.features
  const has = (wanted: string[]) => Array.isArray(features) && wanted.every(feature => features.includes(feature))
  if (ran.value.exitCode !== 0 || !has(FEATURES)) return { ok: false, phase: 'older' }
  return { ok: true, value: { archive: has(ARCHIVE_FEATURES) } }
}

// MARK: - search

/** How `search` is asked: `shelfFirst` once the capability check found ARCHIVE_FEATURES. */
export type SearchOptions = { shelfFirst: boolean }

/**
 * The query's words as `sediment search` takes them. A word that starts with
 * `--` (or is `-h`) would be read as an option and refused, so each word
 * loses its leading hyphens: Search… folds punctuation away anyway.
 */
export function wordsOf(query: string): string[] {
  return query
    .split(/\s+/)
    .map(word => word.replace(/^-+/, ''))
    .filter(word => word.length > 0)
}

/** `sediment search` for `query`, with SHELF_FIRST only where this Sediment has it. */
export function searchArgv(query: string, { shelfFirst }: SearchOptions = { shelfFirst: false }): string[] {
  return ['sediment', 'search', ...wordsOf(query), ...(shelfFirst ? [SHELF_FIRST] : []), '--json', '--no-launch']
}

/** Search…'s answer, as two lists: the Shelf's matches, and the Archive's behind them. */
export type Found = { shelf: ShelfRow[]; archived: ShelfRow[] }

/**
 * Search…'s rows for `query`, artifacts alone: a tag row, or a kind this
 * pane doesn't know, is not pickable. Under SHELF_FIRST the Archive's
 * matches come apart, in ARCHIVED_ROWS, offered only for a query with words.
 * Without it `search` lists archived artifacts among the rest, marked
 * `archived: true`, and the pane drops them: `archived` is empty. A row
 * with no link yet is still settling, and joins the list once it has one.
 */
export async function search(
  $: EngineInterface,
  query: string,
  now: number,
  options: SearchOptions = { shelfFirst: false },
): Promise<Outcome<Found>> {
  const ran = await run($, searchArgv(query, options))
  if (!ran.ok) return ran
  const { exitCode, stdout, stderr } = ran.value
  if (exitCode !== 0) return refusal(stderr)
  const answer = parse(stdout)?.search
  if (!Array.isArray(answer?.rows)) {
    return { ok: false, phase: 'failed', message: 'Sediment answered in a way this pane doesn’t read; update Sediment.' }
  }
  const shelf = artifacts(answer.rows, now).filter(({ archived }) => !archived).map(({ row }) => row)
  const archivedRows: unknown = answer[ARCHIVED_ROWS]
  const archived =
    options.shelfFirst && wordsOf(query).length > 0 && Array.isArray(archivedRows)
      ? artifacts(archivedRows, now).map(({ row }) => row)
      : []
  return { ok: true, value: { shelf, archived } }
}

/** The pickable artifacts among `rows`, each with whether `search` marked it archived. */
function artifacts(rows: any[], now: number): { row: ShelfRow; archived: boolean }[] {
  const found: { row: ShelfRow; archived: boolean }[] = []
  for (const row of rows) {
    if (row?.kind !== 'artifact') continue
    if (typeof row.id !== 'string' || typeof row.link !== 'string') continue
    const fileName = typeof row.file_name === 'string' ? row.file_name : ''
    const title = typeof row.title === 'string' && row.title !== '' ? row.title : fileName
    found.push({
      row: { id: row.id, link: row.link, title, fileName, facts: facts(row, now), described: described(title, row, now) },
      archived: row.archived === true,
    })
  }
  return found
}

/** The muted line under a title: the day it last changed, then its tags. */
export function facts(row: { modified_at?: unknown; tags?: unknown }, now: number): string {
  return [dayOf(row, now), tagsOf(row)].filter(part => part !== '').join(' · ')
}

/**
 * How the picker describes the artifact: its name, its tags, the day it
 * last changed, joined by " · " (`MCPPickerResource.description` in
 * Sediment). Only a tie-break between resources that share a name.
 */
export function described(name: string, row: { modified_at?: unknown; tags?: unknown }, now: number): string {
  return [name, tagsOf(row), dayOf(row, now)].filter(part => part !== '').join(' · ')
}

function tagsOf(row: { tags?: unknown }): string {
  return Array.isArray(row.tags) ? row.tags.map(tag => `#${String(tag)}`).join(' ') : ''
}

function dayOf(row: { modified_at?: unknown }, now: number): string {
  if (typeof row.modified_at !== 'string') return ''
  const date = new Date(row.modified_at)
  return Number.isNaN(date.getTime()) ? '' : day(date, new Date(now))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "30 Nov", or "30 Nov 2025" before this year, in this Mac's time zone: the picker's own spelling. */
export function day(date: Date, now: Date): string {
  const short = `${date.getDate()} ${MONTHS[date.getMonth()]}`
  return date.getFullYear() === now.getFullYear() ? short : `${short} ${date.getFullYear()}`
}

/** A refusal's envelope, from standard error, as the pane says it. */
function refusal(stderr: string): Outcome<never> {
  const error = parse(stderr)?.error
  if (error?.code === 'app_unavailable' && error.retryable === true) return { ok: false, phase: 'notRunning' }
  const said = [error?.message, error?.hint].filter(part => typeof part === 'string' && part !== '')
  const message = said.length > 0 ? said.join(' ') : 'Sediment couldn’t answer; try /shelf again.'
  return { ok: false, phase: 'failed', message }
}

// MARK: - read

/** What `read` gave for a row: its first words, or why there are none on this Mac. */
export type Excerpt = { kind: 'text'; text: string } | { kind: 'notDownloaded' } | { kind: 'noText' }

export function readArgv(link: string): string[] {
  return ['sediment', 'read', link, '--json', '--no-launch']
}

/** The row's first words, from `read`; nothing when the read is refused. */
export async function excerpt(
  $: EngineInterface,
  row: Pick<ShelfRow, 'link' | 'title' | 'fileName'>,
): Promise<Excerpt | undefined> {
  const ran = await run($, readArgv(row.link))
  if (!ran.ok || ran.value.exitCode !== 0) return undefined
  const text = parse(ran.value.stdout)?.text
  if (typeof text?.content === 'string') return { kind: 'text', text: excerptOf(text.content, row.title, row.fileName) }
  if (text?.content !== null) return undefined
  // A reason this pane doesn't know reads as no text on this Mac.
  return text.unavailable === 'not_downloaded' ? { kind: 'notDownloaded' } : { kind: 'noText' }
}

/**
 * The text with its leading title left out, cut to EXCERPT_CHARACTERS; `""`
 * when nothing is left. The row above already shows the title, and a page's
 * text usually opens with it twice, its `<title>` then its `<h1>`.
 */
export function excerptOf(content: string, title: string, fileName: string): string {
  const flat = withoutLeadingNames(collapsed(content), [title, fileName, fileName.replace(/\.html?$/i, '')])
  if (flat.length <= EXCERPT_CHARACTERS) return flat
  const cut = flat.slice(0, EXCERPT_CHARACTERS)
  const space = cut.lastIndexOf(' ')
  return `${(space > EXCERPT_CHARACTERS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

function collapsed(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * `text` with every leading run that is one of `names` taken off, again and
 * again, ignoring case and spacing; a name only counts as a whole word, and
 * a name later in the text stays.
 */
export function withoutLeadingNames(text: string, names: string[]): string {
  const candidates = [...new Set(names.map(collapsed).filter(name => name !== ''))]
    .sort((a, b) => b.length - a.length)
  let rest = text
  for (;;) {
    const name = candidates.find(name => {
      const head = rest.slice(0, name.length)
      const after = rest.charAt(name.length)
      return head.toLowerCase() === name.toLowerCase() && (after === '' || after === ' ')
    })
    if (name === undefined) return rest
    rest = rest.slice(name.length).trimStart()
  }
}

// MARK: - the mention

/** One resource as Claude Code lists it for the picker server. */
export type Resource = { server: string; uri: string; name: string; description: string }

/**
 * What Claude Code lists for `server`, through its own ListMcpResourcesTool,
 * the list its `@` menu draws; nothing when the call is refused or fails.
 */
export async function resources($: EngineInterface, server: string): Promise<Resource[] | undefined> {
  try {
    const listed = await $.tool.call({ tool: 'ListMcpResourcesTool', server })
    const result: unknown = listed.deny === undefined && listed.isError !== true ? listed.result : undefined
    if (!Array.isArray(result)) return undefined
    const found: Resource[] = []
    for (const one of result) {
      if (typeof one?.uri !== 'string' || typeof one.name !== 'string') continue
      found.push({
        server: typeof one.server === 'string' ? one.server : server,
        uri: one.uri,
        name: one.name,
        description: typeof one.description === 'string' ? one.description : '',
      })
    }
    return found
  } catch {
    return undefined
  }
}

/**
 * The one resource that is this row's: the resource named for its title,
 * or, among several so named, the one whose description is the row's.
 * Nothing when no resource, or more than one, is left.
 */
export function resourceFor(row: Pick<ShelfRow, 'title' | 'described'>, listed: readonly Resource[]): Resource | undefined {
  const named = listed.filter(resource => resource.name === row.title)
  if (named.length === 1) return named[0]
  const matched = named.filter(resource => resource.description === row.described)
  return matched.length === 1 ? matched[0] : undefined
}

/**
 * What ↩ inserts: Claude Code's mention of the resource, else the row's link
 * and title. An archived row has no resource (the `@` menu lists the Shelf
 * alone), so it always inserts its link: a resource of the same title would
 * be another artifact.
 */
export function mention(row: Pick<ShelfRow, 'link' | 'title'>, resource: Resource | undefined): string {
  return resource === undefined ? `${row.link} “${row.title}”` : `@${resource.server}:${resource.uri}`
}

// MARK: - connecting

/** Runs CONNECT_ARGV: true once Claude Code says it added the server. */
export async function connect($: EngineInterface): Promise<boolean> {
  try {
    const ran = await $.process.run(CONNECT_ARGV, { timeoutMs: CONNECT_TIMEOUT_MS })
    return ran.exitCode === 0
  } catch {
    return false
  }
}

// MARK: - the process

type Ran = { exitCode: number; stdout: string; stderr: string }

/**
 * `argv` once. The call rejects when the command can't start, which is
 * `sediment` not being found, or when it outlives its timeout.
 */
async function run($: EngineInterface, argv: string[]): Promise<Outcome<Ran>> {
  try {
    const ran = await $.process.run(argv, { timeoutMs: TIMEOUT_MS })
    return { ok: true, value: ran }
  } catch (error) {
    if (/time/i.test(String(error instanceof Error ? error.message : error))) {
      return { ok: false, phase: 'failed', message: 'Sediment took too long to answer; try /shelf again.' }
    }
    return { ok: false, phase: 'missing' }
  }
}

function parse(text: string): any {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
