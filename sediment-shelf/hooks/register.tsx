// `/shelf` (SED-351): a pane beside the chat that searches the Sediment
// shelf and puts the picked artifact's `@shelf:<uri>` mention at the
// prompt's cursor, the mention SED-349's `@` menu inserts, so sending the
// message attaches the page the same way.
//
// Type to search (Search…'s ranking, through `sediment search`), ↑ ↓ to
// choose, ↩ to insert, ⎋ to close. Nothing here launches Sediment: every
// `search` carries `--no-launch`, and the picker never launches.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer, UiKeyInput, UiKeyResult } from 'claude-code'

import type { ShelfPhase, ShelfView } from '../types'
import { excerpt, joined, listing, search, SERVER } from './shelf'
import type { Failure, Listing, Outcome } from './shelf'
import { EMPTY, firstShown, stepped } from './view'

const PANE = 'sediment-shelf'

/** A keystroke's search waits this long for the next one. */
const SEARCH_DEBOUNCE_MS = 100
/** The excerpt is read once the selection has rested this long. */
const EXCERPT_DEBOUNCE_MS = 150
/** A pick refreshes the picker's names when they are older than this. */
const LISTING_FRESH_MS = 10_000
/** A row with no name is looked for again in a listing older than this. */
const LISTING_REJOIN_MS = 2_000
/** While Sediment isn't running, the pane asks again this often. */
const RETRY_MS = 2_000

// Change the tag when ShelfView changes: it declines what an earlier
// version stored, which outlives a reload.
const view = atom({ plugin: 'sediment-shelf', key: 'view' } as const, EMPTY, { shape: 'view-2' })

/** The pane's lines, one plain sentence each (docs/rules/voice.md). */
const COPY = {
  placeholder: 'Search the shelf',
  reading: 'Reading the shelf…',
  emptyShelf: 'Artifacts on your shelf appear here.',
  noMatches: (query: string) => `No artifact on the shelf matches “${query.trim()}”.`,
  notConnected:
    'Claude Code isn’t connected to your shelf. Run this in a terminal, then restart Claude Code:',
  connectCommand: 'claude mcp add --scope user shelf -- sediment mcp --picker',
  notRunning: 'Sediment isn’t running. Open Sediment, and your shelf appears here.',
  missing:
    'Claude Code can’t find the sediment command. Install it from Sediment’s Settings ▸ Terminal, then open /shelf again.',
  older: 'This sediment command is older than /shelf. Update Sediment, then open /shelf again.',
  keys: '↑ ↓ Choose · ↩ Insert · ⎋ Close',
  notInserted: (mention: string) => `Claude Code didn’t take the mention; type ${mention} yourself.`,
}

// The module's own bookkeeping, none of it drawn: a reload starts it over,
// which costs one listing.
let isOpen = false
let searchSequence = 0
let searchTimer: Timer | undefined
let excerptTimer: Timer | undefined
let retryTimer: Timer | undefined
let names: { at: number; byId: Listing } | undefined
let naming: Promise<Outcome<Listing>> | undefined

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'shelf',
      description: 'Search your Sediment shelf and mention an artifact in your prompt',
    })
    return next(e)
  })

  on('command.run', { command: 'shelf' }, async $ => {
    stop()
    isOpen = true
    await update($, view, () => EMPTY)
    await $.ui.open({ id: PANE, title: 'Shelf', focus: true, closeOnEscape: true })
    // Without the server the mention can't be read when the message is
    // sent, so the pane offers nothing to pick.
    const server = await $.mcp.connect(SERVER)
    if (!server.isConnected) {
      await show($, { phase: 'notConnected' })
      return {}
    }
    void runSearch($, '')
    return {}
  })

  // Any close — ⎋, the close mark, a pick — ends the pane's work, and a
  // failure here never holds the pane open.
  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) stop()
    return next(e)
  }).catch(($, e, next) => next(e))

  // ↑ ↓ move the selection while the field keeps the keys, as in Search….
  // One `on` per key: the engine refuses one call site run twice.
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'down' }, ($, e, next) => move($, e, next, 1))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'up' }, ($, e, next) => move($, e, next, -1))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Input, Button } = $.ui.resolve(e)
    const state = await read($, view)

    if (state.phase === 'notConnected') {
      return (
        <Box flexDirection="column">
          <Text>{COPY.notConnected}</Text>
          <Text bold>{COPY.connectCommand}</Text>
        </Box>
      )
    }
    if (state.phase === 'missing') return <Text>{COPY.missing}</Text>
    if (state.phase === 'older') return <Text>{COPY.older}</Text>

    const room = Math.max(3, (e.props.scroll?.bodyRows ?? 24) - 8)
    const first = firstShown(state, room)
    const shown = state.rows.slice(first, first + room)
    const selected = state.rows[state.selected]

    return (
      <Box flexDirection="column">
        <Input
          key="query"
          placeholder={COPY.placeholder}
          submitLabel="insert"
          autoFocus
          onInput={value => onQuery($, value)}
          onSubmit={() => void pick($)}
        />
        <Text> </Text>
        {state.phase === 'reading' && <Text dimColor>{COPY.reading}</Text>}
        {state.phase === 'notRunning' && <Text>{COPY.notRunning}</Text>}
        {state.phase === 'failed' && <Text>{state.message ?? ''}</Text>}
        {state.phase === 'ready' && state.rows.length === 0 && (
          <Text dimColor>{state.query.trim() === '' ? COPY.emptyShelf : COPY.noMatches(state.query)}</Text>
        )}
        {state.phase === 'ready' &&
          shown.map(row => (
            <Button key={`row-${row.id}`} plain onPress={() => void pick($, row.id)}>
              <Text bold={row.id === selected?.id} wrap="truncate-end">
                {row.id === selected?.id ? '› ' : '  '}
                {row.title}
              </Text>
              {row.facts !== '' && <Text dimColor> {row.facts}</Text>}
            </Button>
          ))}
        {state.phase === 'ready' && selected !== undefined && state.excerpt?.id === selected.id && state.excerpt.text !== '' && (
          <Box flexDirection="column" marginTop={1}>
            <Text dimColor>{state.excerpt.text}</Text>
          </Box>
        )}
        {state.phase === 'ready' && state.rows.length > 0 && (
          <Box marginTop={1}>
            <Text dimColor>{COPY.keys}</Text>
          </Box>
        )}
      </Box>
    )
  })
}

/** Moves the selection `step` rows and takes the key; with no rows, the key goes on. */
async function move(
  $: EngineInterface,
  e: UiKeyInput,
  next: (e: UiKeyInput) => Promise<UiKeyResult>,
  step: number,
): Promise<UiKeyResult> {
  const current = await read($, view)
  if (current.rows.length === 0) return next(e)
  await update($, view, state => stepped(state, step))
  scheduleExcerpt($)
  return {}
}

/** Forgets the pane's work: its timers, and any search still out. */
function stop() {
  isOpen = false
  searchSequence += 1
  for (const timer of [searchTimer, excerptTimer, retryTimer]) timer?.cancel()
  searchTimer = undefined
  excerptTimer = undefined
  retryTimer = undefined
}

function onQuery($: EngineInterface, query: string) {
  void update($, view, state => ({ ...state, query }))
  searchTimer?.cancel()
  searchTimer = $.clock.after(SEARCH_DEBOUNCE_MS, () => void runSearch($, query))
}

/**
 * Search…'s answer for `query`, joined to the picker's names. A reply that
 * comes back after a later search started is dropped: the field has moved on.
 */
async function runSearch($: EngineInterface, query: string) {
  const sequence = ++searchSequence
  const now = await $.clock.now()
  const [hits, named] = await Promise.all([search($, query, now), freshNames($, LISTING_FRESH_MS)])
  if (sequence !== searchSequence || !isOpen) return
  if (!hits.ok) return show($, hits)
  if (!named.ok) return show($, named)
  let rows = joined(hits.value, named.value)
  // A hit with no name may be one the listing hasn't caught up with: an
  // artifact just added, or Sediment just opened. Archived and settling
  // ones stay unnamed, so this asks again at most once per LISTING_REJOIN_MS.
  if (rows.length < hits.value.length) {
    const again = await freshNames($, LISTING_REJOIN_MS)
    if (sequence !== searchSequence || !isOpen) return
    if (again.ok) rows = joined(hits.value, again.value)
  }
  retryTimer?.cancel()
  retryTimer = undefined
  await update($, view, (state): ShelfView => ({ ...state, phase: 'ready', message: null, rows, selected: 0, excerpt: null }))
  scheduleExcerpt($)
}

/** A failure's line; while Sediment isn't running, the pane asks again. */
async function show($: EngineInterface, failure: Failure | { phase: 'notConnected' }) {
  const phase: ShelfPhase = failure.phase
  const message = failure.phase === 'failed' ? failure.message : null
  await update($, view, (state): ShelfView => ({ ...state, phase, message, rows: [], selected: 0, excerpt: null }))
  if (phase === 'notRunning') {
    retryTimer ??= $.clock.every(RETRY_MS, () => {
      void read($, view).then(state => runSearch($, state.query))
    })
  } else {
    retryTimer?.cancel()
    retryTimer = undefined
  }
}

/** The picker's names, listed again when older than `maxAgeMs`. */
async function freshNames($: EngineInterface, maxAgeMs: number): Promise<Outcome<Listing>> {
  const now = await $.clock.now()
  if (names !== undefined && now - names.at <= maxAgeMs) return { ok: true, value: names.byId }
  naming ??= listing($)
    .then(listed => {
      if (listed.ok) names = { at: now, byId: listed.value }
      return listed
    })
    .finally(() => {
      naming = undefined
    })
  return naming
}

function scheduleExcerpt($: EngineInterface) {
  excerptTimer?.cancel()
  excerptTimer = $.clock.after(EXCERPT_DEBOUNCE_MS, () => void readExcerpt($))
}

async function readExcerpt($: EngineInterface) {
  const state = await read($, view)
  const row = state.rows[state.selected]
  if (row === undefined || state.excerpt?.id === row.id) return
  const text = await excerpt($, row)
  if (text === undefined || !isOpen) return
  await update($, view, current =>
    current.rows[current.selected]?.id === row.id ? { ...current, excerpt: { id: row.id, text } } : current,
  )
}

/**
 * Inserts the row's mention at the prompt's cursor and closes the pane. The
 * name comes from a listing at most LISTING_FRESH_MS old, so a rename since
 * the pane opened inserts the name the picker reads now.
 */
async function pick($: EngineInterface, id?: string) {
  const state = await read($, view)
  const row = id === undefined ? state.rows[state.selected] : state.rows.find(one => one.id === id)
  if (row === undefined) return
  const named = await freshNames($, LISTING_FRESH_MS)
  const uri = named.ok ? named.value[row.id] : row.uri
  if (uri === undefined) {
    // It left the shelf since it was listed: show what is there now.
    void runSearch($, state.query)
    return
  }
  const mention = `@shelf:${uri}`
  stop()
  await $.ui.close({ id: PANE })
  const filled = await $.prompt.fill({ text: `${mention} `, mode: 'insert' })
  if (!filled.isFilled) $.ui.toast(COPY.notInserted(mention))
}
