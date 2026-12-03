// What the /shelf pane asks `sediment`, and how it reads the answers.
//
// Two sources, each with one job. `sediment search` ranks: Search…'s answer,
// best first, at most 20 rows. The picker server, `sediment mcp --picker`,
// names: each resource's URI is the mention the `@` menu would insert, and
// its `_meta["sediment/id"]` is the artifact it names, so a search row joins
// to its URI by id and the naming rule (slug, `-2`, the 40-character cap)
// stays in SedimentWire alone. A row the picker doesn't list — the Archive,
// the Trash, an artifact still settling — has no URI and is left out.
//
// The picker child is one-shot. `$.process` writes a child's standard input
// once and closes it, so there is no dialogue to hold open: each exchange
// starts `sediment mcp --picker`, sends every request at once, and reads the
// replies as the child exits on end of input. Nothing outlives a call.

import type { EngineInterface } from 'claude-code'

import type { ShelfRow } from '../types'

/** What `$.mcp.connect` and `claude mcp add` call the picker server. */
export const SERVER = 'shelf'
/** Where a resource's artifact id is, in its `_meta` (SED-351). */
export const ID_META_KEY = 'sediment/id'
/** How long one `sediment` call may take before it counts as failed. */
const TIMEOUT_MS = 10_000
/** How many times a listing that moved while it was paged is cut again. */
const LISTING_ATTEMPTS = 3
/** At most this many pages: 20 is as many as Claude Code itself follows. */
const MAX_PAGES = 50
/** How much of a page's text the excerpt shows. */
const EXCERPT_CHARACTERS = 280

/** Why a call didn't give an answer, as the pane says it. */
export type Failure =
  | { phase: 'missing' }
  | { phase: 'notRunning' }
  | { phase: 'older' }
  | { phase: 'failed'; message: string }

export type Outcome<T> = { ok: true; value: T } | ({ ok: false } & Failure)

/** One `search` row the pane can show, before it is joined to a URI. */
export type SearchHit = { id: string; title: string; fileName: string; facts: string }

// MARK: - search

/**
 * The words as `sediment search` takes them. A word that starts with `--`
 * (or is `-h`) would be read as an option and refused, so each word loses
 * its leading hyphens: Search… folds punctuation away anyway.
 */
export function searchArgv(query: string): string[] {
  const words = query
    .split(/\s+/)
    .map(word => word.replace(/^-+/, ''))
    .filter(word => word.length > 0)
  return ['sediment', 'search', ...words, '--json', '--no-launch']
}

/** Search…'s rows for `query`, artifacts alone: a tag row is not pickable. */
export async function search(
  $: EngineInterface,
  query: string,
  now: number,
): Promise<Outcome<SearchHit[]>> {
  const ran = await run($, searchArgv(query))
  if (!ran.ok) return ran
  const { exitCode, stdout, stderr } = ran.value
  if (exitCode !== 0) return refusal(stderr)
  const reply = parse(stdout)
  const rows = reply?.search?.rows
  if (!Array.isArray(rows)) {
    return { ok: false, phase: 'failed', message: 'Sediment answered in a way this pane doesn’t read; update Sediment.' }
  }
  const hits: SearchHit[] = []
  for (const row of rows) {
    if (row?.kind !== 'artifact' || typeof row.id !== 'string') continue
    const fileName = typeof row.file_name === 'string' ? row.file_name : ''
    const title = typeof row.title === 'string' && row.title !== '' ? row.title : fileName
    hits.push({ id: row.id, title, fileName, facts: facts(row, now) })
  }
  return { ok: true, value: hits }
}

/** The muted line under a title: the day it last changed, then its tags. */
export function facts(row: { modified_at?: unknown; tags?: unknown }, now: number): string {
  const parts: string[] = []
  if (typeof row.modified_at === 'string') {
    const date = new Date(row.modified_at)
    if (!Number.isNaN(date.getTime())) parts.push(day(date, new Date(now)))
  }
  if (Array.isArray(row.tags) && row.tags.length > 0) {
    parts.push(row.tags.map(tag => `#${String(tag)}`).join(' '))
  }
  return parts.join(' · ')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "30 Nov", or "30 Nov 2025" before this year: the picker's own spelling. */
export function day(date: Date, now: Date): string {
  const short = `${date.getDate()} ${MONTHS[date.getMonth()]}`
  return date.getFullYear() === now.getFullYear() ? short : `${short} ${date.getFullYear()}`
}

/** A refusal's envelope, from standard error, as the pane says it. */
function refusal(stderr: string): Outcome<never> {
  const error = parse(stderr)?.error
  if (error?.code === 'app_unavailable' && error.retryable === true) return { ok: false, phase: 'notRunning' }
  const said = [error?.message, error?.hint].filter(part => typeof part === 'string')
  const message = said.length > 0 ? said.join(' ') : 'Sediment couldn’t answer; try /shelf again.'
  return { ok: false, phase: 'failed', message }
}

// MARK: - the picker

/** The picker's names, by artifact id: what a pick inserts. */
export type Listing = Record<string, string>

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'sediment-shelf', version: '0.1.0' },
  },
}
const INITIALIZED = { jsonrpc: '2.0', method: 'notifications/initialized' }

/**
 * Every URI the picker lists, by artifact id. One exchange lists the first
 * page; while a page names a `nextCursor`, the next exchange lists the first
 * page again — the child's own copy, which a cursor reads from — and then
 * the page at that cursor. A first page that differs from the last
 * exchange's means the shelf moved under the paging, so it starts again.
 */
export async function listing($: EngineInterface): Promise<Outcome<Listing>> {
  for (let attempt = 0; attempt < LISTING_ATTEMPTS; attempt += 1) {
    const byId: Listing = {}
    let firstPage: string | undefined
    let cursor: string | undefined
    let listed = 0
    let moved = false
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const requests: object[] = [INITIALIZE, INITIALIZED, { jsonrpc: '2.0', id: 2, method: 'resources/list' }]
      if (cursor !== undefined) {
        requests.push({ jsonrpc: '2.0', id: 3, method: 'resources/list', params: { cursor } })
      }
      const replies = await exchange($, requests)
      if (!replies.ok) return replies
      const first = replies.value.get(2)?.result
      const resources = first?.resources
      if (!Array.isArray(resources)) return pickerSilent()
      const signature = resources.map((resource: { uri?: unknown }) => String(resource?.uri)).join('\n')
      if (firstPage === undefined) firstPage = signature
      else if (signature !== firstPage) {
        moved = true
        break
      }
      const current = cursor === undefined ? first : replies.value.get(3)?.result
      if (!Array.isArray(current?.resources)) return pickerSilent()
      for (const resource of current.resources) {
        listed += 1
        const id = resource?._meta?.[ID_META_KEY]
        if (typeof id === 'string' && typeof resource.uri === 'string') byId[id] = resource.uri
      }
      cursor = typeof current.nextCursor === 'string' ? current.nextCursor : undefined
      if (cursor === undefined) break
    }
    if (moved) continue
    // Resources with no id at all: a `sediment` from before SED-351.
    if (listed > 0 && Object.keys(byId).length === 0) return { ok: false, phase: 'older' }
    return { ok: true, value: byId }
  }
  return { ok: false, phase: 'failed', message: 'Your shelf kept changing while Sediment listed it; try /shelf again.' }
}

/**
 * The first words of the row's page, as the picker hands them to an agent:
 * its read is the title, the path and the link, a blank line, then the
 * text. With no text on this Mac, the read's last line says why.
 */
export async function excerpt(
  $: EngineInterface,
  row: { uri: string; title: string; fileName: string },
): Promise<string | undefined> {
  const replies = await exchange($, [
    INITIALIZE,
    INITIALIZED,
    { jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: row.uri } },
  ])
  if (!replies.ok) return undefined
  const text = replies.value.get(2)?.result?.contents?.[0]?.text
  return typeof text === 'string' ? excerptOf(text, row.title, row.fileName) : undefined
}

/**
 * The text after the read's header, its leading title left out, cut to
 * EXCERPT_CHARACTERS; `""` when nothing is left. The row above already
 * shows the title, and a page's text usually opens with it twice, its
 * `<title>` then its `<h1>`.
 */
export function excerptOf(read: string, title: string, fileName: string): string {
  const blank = read.indexOf('\n\n')
  const lines = read.trimEnd().split('\n')
  const body = blank >= 0 ? read.slice(blank + 2) : (lines[lines.length - 1] ?? '')
  const flat = withoutLeadingNames(collapsed(body), [title, fileName, fileName.replace(/\.html?$/i, '')])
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

/** Starts the picker, sends `requests` as lines, and keys its replies by id. */
async function exchange($: EngineInterface, requests: object[]): Promise<Outcome<Map<unknown, any>>> {
  const stdin = requests.map(request => JSON.stringify(request)).join('\n') + '\n'
  const ran = await run($, ['sediment', 'mcp', '--picker'], stdin)
  if (!ran.ok) return ran
  const replies = new Map<unknown, any>()
  for (const line of ran.value.stdout.split('\n')) {
    const message = parse(line)
    // A notice (`list_changed`) carries no id and answers nothing.
    if (message !== undefined && message.id !== undefined) replies.set(message.id, message)
  }
  return { ok: true, value: replies }
}

function pickerSilent(): Outcome<never> {
  return { ok: false, phase: 'failed', message: 'Sediment’s picker didn’t answer; try /shelf again.' }
}

// MARK: - the process

type Ran = { exitCode: number; stdout: string; stderr: string }

/**
 * `argv` once. The call rejects when the command can't start, which is
 * `sediment` not being found, or when it outlives its timeout.
 */
async function run($: EngineInterface, argv: string[], stdin?: string): Promise<Outcome<Ran>> {
  try {
    const init = stdin === undefined ? { timeoutMs: TIMEOUT_MS } : { stdin, timeoutMs: TIMEOUT_MS }
    const ran = await $.process.run(argv, init)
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

/** A search hit with the picker's URI, or nothing when the picker lists none. */
export function joined(hits: SearchHit[], byId: Listing): ShelfRow[] {
  const rows: ShelfRow[] = []
  for (const hit of hits) {
    const uri = byId[hit.id]
    if (uri !== undefined) rows.push({ ...hit, uri })
  }
  return rows
}
