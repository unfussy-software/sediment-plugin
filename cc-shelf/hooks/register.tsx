// `/shelf`: a pane beside the chat that searches the Sediment shelf and puts
// the picked artifact's `@shelf:<uri>` mention at the prompt's cursor, the
// mention Claude Code's `@` menu inserts, so sending the message attaches the
// page the same way.
//
// Type to search (Search…'s ranking, through `sediment search`), ↑ ↓ to
// choose, ↩ to insert, ⎋ to close. Nothing here launches Sediment: every
// call that reaches it carries `--no-launch`.
//
// The Shelf is eager, the Archive lazy: a query lists the Shelf's matches,
// then one row, "N more in the Archive ›". ↩ on it lists the Archive's
// matches; ⎋ there comes back to the Shelf's. An archived pick inserts its
// link and title, never a mention: the `@` menu lists the Shelf alone.
//
// Without the picker server, ↩ inserts the artifact's link and title, which
// an agent reads with `sediment read`, and the pane offers to connect the
// server: Connect… asks first, and only a yes runs `claude mcp add`.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer, UiKeyInput, UiKeyResult } from 'claude-code'

import type { ShelfPhase, ShelfRow, ShelfView } from '../types'
import { capable, connect, excerpt, EXCERPT_CHARACTERS, mention, resourceFor, resources, search, SERVER } from './shelf'
import type { Excerpt, Failure, Resource } from './shelf'
import {
  afterEscape,
  EMPTY,
  firstShown,
  fitted,
  intoArchive,
  offersArchive,
  onArchiveRow,
  selectable,
  selectedRow,
  shown as artifactsOf,
  stepped,
} from './view'

const PANE = 'cc-shelf'

/** A keystroke's search waits this long for the next one. */
const SEARCH_DEBOUNCE_MS = 100
/** The excerpt is read once the selection has rested this long. */
const EXCERPT_DEBOUNCE_MS = 150
/** A pick lists the server's resources again when its copy is older than this. */
const LISTING_FRESH_MS = 10_000
/** While Sediment isn't running, the pane asks again this often. */
const RETRY_MS = 2_000
/** The excerpt's widest line: a wide pane leaves the rest empty, as a page's column does. */
const EXCERPT_COLUMNS = 96
/** The rows' `› ` marker: the excerpt starts under the titles. */
const ROW_INDENT = 2

// Change the tag when ShelfView changes: it declines what an earlier
// version stored, which outlives a reload.
const view = atom({ plugin: 'cc-shelf', key: 'view' } as const, EMPTY, { shape: 'view-4' })

/** The pane's lines, one plain sentence each. */
const COPY = {
  placeholder: 'Search the shelf',
  reading: 'Reading the shelf…',
  emptyShelf: 'Artifacts on your shelf appear here.',
  noMatches: (query: string) => `No artifact on the shelf matches “${query.trim()}”.`,
  /** The row after the Shelf's matches that lists the Archive's; drawn with ` ›`. */
  moreInArchive: (count: number) => `${count} more in the Archive`,
  inArchive: 'In the Archive',
  notConnected: 'Connect Claude Code to your shelf to attach artifacts with @.',
  connectHow: 'Press ⇥ then ↩ to connect, or run:',
  connect: 'Connect…',
  connectQuestion:
    'Run “claude mcp add --scope user shelf -- sediment mcp --picker” to connect Claude Code to your shelf in every project?',
  connectYes: 'Connect',
  connectNo: 'Not now',
  added: 'Connected. Run /reload-plugins, then /shelf, to attach artifacts in this session.',
  notAdded: 'Claude Code couldn’t connect to your shelf. Run this in a terminal, then /reload-plugins:',
  connectCommand: 'claude mcp add --scope user shelf -- sediment mcp --picker',
  notRunning: 'Sediment isn’t running. Open Sediment, and your shelf appears here.',
  missing:
    'Claude Code can’t find the sediment command. Install it from Sediment’s Settings ▸ Terminal, then open /shelf again.',
  older: 'This Sediment is older than /shelf. Update Sediment, then open /shelf again.',
  notDownloaded: 'Your sync provider hasn’t downloaded this artifact to this Mac yet.',
  noText: 'This artifact’s file isn’t on this Mac.',
  keys: '↑ ↓ Choose · ↩ Insert · ⎋ Close',
  keysWithoutServer: '↑ ↓ Choose · ↩ Insert link · ⇥ ↩ Connect… · ⎋ Close',
  keysInArchive: '↑ ↓ Choose · ↩ Insert link · ⎋ Back to the shelf',
  /** The desktop app raises no `ui.key`, so ⎋ there closes the pane, the Archive's list too. */
  keysInArchiveDesktop: '↑ ↓ Choose · ↩ Insert link · ⎋ Close',
  notInserted: (text: string) => `Claude Code didn’t take the mention; type ${text} yourself.`,
}

// The module's own bookkeeping, none of it drawn: a reload starts it over,
// which costs one listing.
let isOpen = false
let searchSequence = 0
let searchTimer: Timer | undefined
let excerptTimer: Timer | undefined
let retryTimer: Timer | undefined
/** The picker server's name in this session, while it is connected. */
let server: string | undefined
let listed: { at: number; server: string; resources: Resource[] } | undefined
let listing: Promise<Resource[] | undefined> | undefined
let isConnecting = false
/** Whether this Sediment ranks the Archive's matches apart, from the capability check. */
let hasArchive = false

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
    const checked = await capable($)
    if (!isOpen) return {}
    if (!checked.ok) {
      await show($, checked)
      return {}
    }
    hasArchive = checked.value.archive
    const connected = await $.mcp.connect(SERVER)
    server = connected.isConnected ? connected.server : undefined
    await update($, view, (state): ShelfView => ({ ...state, connection: server === undefined ? 'notConnected' : 'connected' }))
    // The first pick then finds the list already read.
    if (server !== undefined) void freshResources($, server, false)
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

  // ⎋ in the Archive's matches comes back to the Shelf's, the query kept;
  // in the Shelf's it goes on, and closes the pane (`closeOnEscape`).
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'escape' }, async ($, e, next) => {
    const back = afterEscape(await read($, view))
    if (back === undefined) return next(e)
    await update($, view, state => afterEscape(state) ?? state)
    scheduleExcerpt($)
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Input, Button } = $.ui.resolve(e)
    const state = await read($, view)

    if (state.phase === 'missing') return <Text>{COPY.missing}</Text>
    if (state.phase === 'older') return <Text>{COPY.older}</Text>

    // The excerpt keeps one width and one height whichever row is selected, so
    // the keys line stays put; a terminal wraps words, hence the slack.
    const isTerminal = e.surface === 'terminal'
    const excerptWidth = Math.max(20, Math.min(EXCERPT_COLUMNS, (e.props.bodyColumns ?? 80) - ROW_INDENT))
    const excerptRows = Math.ceil((EXCERPT_CHARACTERS + 1) / (excerptWidth * 0.85))
    // The field and its blank line, the keys and their margin, the excerpt and
    // its margin; the lines about the server, up to 4 more.
    // In the Archive, its heading takes one more.
    const aboutServer = { connected: 0, notConnected: 4, added: 2, notAdded: 3 }[state.connection]
    const heading = state.inArchive ? 1 : 0
    const room = Math.max(3, (e.props.scroll?.bodyRows ?? 24) - 5 - excerptRows - aboutServer - heading)
    const first = firstShown(state, room)
    const artifacts = artifactsOf(state)
    const shown = artifacts.slice(first, first + room)
    // The Archive's row follows the Shelf's matches, when it is in the window.
    const archiveRowShown = offersArchive(state) && first + room > state.rows.length
    const selected = selectedRow(state)
    const count = selectable(state)
    // A Button doesn't truncate its Texts, so a row's facts are cut to fit
    // here: one that wrapped would start under the marker, not the title.
    const lineWidth = (e.props.bodyColumns ?? 80) - ROW_INDENT
    const facts = (row: ShelfRow) =>
      isTerminal ? fitted(row.facts, lineWidth - [...row.title].length - 1) : row.facts
    const hasExcerpt = selected !== undefined && state.excerpt?.id === selected.id && state.excerpt.text !== ''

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
        {state.connection === 'notConnected' && (
          <Box flexDirection="column" marginBottom={1}>
            <Text>{COPY.notConnected}</Text>
            <Box columnGap={1}>
              <Button key="connect" label={COPY.connect} onPress={() => void offerToConnect($)} />
              <Text>{COPY.connectHow}</Text>
            </Box>
            <Text bold>{COPY.connectCommand}</Text>
          </Box>
        )}
        {state.connection === 'added' && (
          <Box marginBottom={1}>
            <Text>{COPY.added}</Text>
          </Box>
        )}
        {state.connection === 'notAdded' && (
          <Box flexDirection="column" marginBottom={1}>
            <Text>{COPY.notAdded}</Text>
            <Text bold>{COPY.connectCommand}</Text>
          </Box>
        )}
        {state.phase === 'reading' && <Text dimColor>{COPY.reading}</Text>}
        {state.phase === 'notRunning' && <Text>{COPY.notRunning}</Text>}
        {state.phase === 'failed' && <Text>{state.message ?? ''}</Text>}
        {state.phase === 'ready' && !state.inArchive && state.rows.length === 0 && (
          <Text dimColor>{state.query.trim() === '' ? COPY.emptyShelf : COPY.noMatches(state.query)}</Text>
        )}
        {state.phase === 'ready' && state.inArchive && <Text dimColor>{COPY.inArchive}</Text>}
        {state.phase === 'ready' &&
          shown.map(row => (
            <Button key={`row-${row.id}`} plain onPress={() => void pick($, row.id)}>
              <Text bold={row.id === selected?.id}>
                {row.id === selected?.id ? '› ' : '  '}
                {isTerminal ? fitted(row.title, lineWidth) : row.title}
              </Text>
              {facts(row) !== '' && <Text dimColor> {facts(row)}</Text>}
            </Button>
          ))}
        {state.phase === 'ready' && archiveRowShown && (
          <Button key="archive" plain onPress={() => void openArchive($)}>
            <Text bold={onArchiveRow(state)}>
              {onArchiveRow(state) ? '› ' : '  '}
              {COPY.moreInArchive(state.archived.length)} ›
            </Text>
          </Button>
        )}
        {state.phase === 'ready' && count > 0 && (isTerminal || hasExcerpt) && (
          <Box
            key="excerpt"
            flexDirection="column"
            marginTop={1}
            {...(isTerminal
              ? { paddingLeft: ROW_INDENT, width: excerptWidth + ROW_INDENT, height: excerptRows, overflow: 'hidden' as const }
              : {})}
          >
            {hasExcerpt && <Text dimColor>{state.excerpt?.text ?? ''}</Text>}
          </Box>
        )}
        {state.phase === 'ready' && count > 0 && (
          <Box marginTop={1}>
            <Text dimColor>
              {state.inArchive
                ? isTerminal
                  ? COPY.keysInArchive
                  : COPY.keysInArchiveDesktop
                : state.connection === 'notConnected'
                  ? COPY.keysWithoutServer
                  : COPY.keys}
            </Text>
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
  if (selectable(current) === 0) return next(e)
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
 * Search…'s answer for `query`, the Shelf's matches listed. A reply that
 * comes back after a later search started is dropped: the field has moved on.
 */
async function runSearch($: EngineInterface, query: string) {
  const sequence = ++searchSequence
  const now = await $.clock.now()
  const hits = await search($, query, now, { shelfFirst: hasArchive })
  if (sequence !== searchSequence || !isOpen) return
  if (!hits.ok) return show($, hits)
  retryTimer?.cancel()
  retryTimer = undefined
  const { shelf, archived } = hits.value
  await update($, view, (state): ShelfView => ({
    ...state,
    phase: 'ready',
    message: null,
    rows: shelf,
    archived,
    inArchive: false,
    selected: 0,
    excerpt: null,
  }))
  scheduleExcerpt($)
}

/** ↩ on the Archive's row: the Archive's matches in the list's place. */
async function openArchive($: EngineInterface) {
  const state = await read($, view)
  if (!offersArchive(state)) return
  await update($, view, intoArchive)
  scheduleExcerpt($)
}

/** A failure's line; while Sediment isn't running, the pane asks again. */
async function show($: EngineInterface, failure: Failure) {
  const phase: ShelfPhase = failure.phase
  const message = failure.phase === 'failed' ? failure.message : null
  await update($, view, (state): ShelfView => ({
    ...state,
    phase,
    message,
    rows: [],
    archived: [],
    inArchive: false,
    selected: 0,
    excerpt: null,
  }))
  if (phase === 'notRunning') {
    retryTimer ??= $.clock.every(RETRY_MS, () => {
      void read($, view).then(state => runSearch($, state.query))
    })
  } else {
    retryTimer?.cancel()
    retryTimer = undefined
  }
}

function scheduleExcerpt($: EngineInterface) {
  excerptTimer?.cancel()
  excerptTimer = $.clock.after(EXCERPT_DEBOUNCE_MS, () => void readExcerpt($))
}

async function readExcerpt($: EngineInterface) {
  const state = await read($, view)
  const row = selectedRow(state)
  if (row === undefined || state.excerpt?.id === row.id) return
  const got = await excerpt($, row)
  if (got === undefined || !isOpen) return
  const text = excerptLine(got)
  await update($, view, current =>
    selectedRow(current)?.id === row.id ? { ...current, excerpt: { id: row.id, text } } : current,
  )
}

function excerptLine(read: Excerpt): string {
  if (read.kind === 'text') return read.text
  return read.kind === 'notDownloaded' ? COPY.notDownloaded : COPY.noText
}

/**
 * What Claude Code lists for the server: the copy read in the last
 * LISTING_FRESH_MS, else a new one; `force` always reads a new one. `isNew`
 * says which, so a join that missed on a new copy doesn't read it again.
 */
async function freshResources(
  $: EngineInterface,
  name: string,
  force: boolean,
): Promise<{ resources: Resource[]; isNew: boolean } | undefined> {
  const now = await $.clock.now()
  if (!force && listed !== undefined && listed.server === name && now - listed.at <= LISTING_FRESH_MS) {
    return { resources: listed.resources, isNew: false }
  }
  listing ??= resources($, name)
    .then(found => {
      if (found !== undefined) listed = { at: now, server: name, resources: found }
      return found
    })
    .finally(() => {
      listing = undefined
    })
  const found = await listing
  return found === undefined ? undefined : { resources: found, isNew: true }
}

/** The row's resource, its list read again once when the copy in hand misses it. */
async function resourceOf($: EngineInterface, name: string, row: ShelfView['rows'][number]): Promise<Resource | undefined> {
  const first = await freshResources($, name, false)
  const found = first === undefined ? undefined : resourceFor(row, first.resources)
  if (found !== undefined || first?.isNew === true) return found
  const again = await freshResources($, name, true)
  return again === undefined ? undefined : resourceFor(row, again.resources)
}

/**
 * Inserts the row's mention at the prompt's cursor and closes the pane:
 * Claude Code's `@<server>:<uri>` for the resource that is the row's, else
 * the row's link and title. An archived row is never a resource, so it isn't
 * looked for. ↩ on the Archive's row lists the Archive's matches instead.
 */
async function pick($: EngineInterface, id?: string) {
  const state = await read($, view)
  if (id === undefined && onArchiveRow(state)) return openArchive($)
  const row = id === undefined ? selectedRow(state) : artifactsOf(state).find(one => one.id === id)
  if (row === undefined) return
  const resource = server === undefined || state.inArchive ? undefined : await resourceOf($, server, row)
  const text = mention(row, resource)
  stop()
  await $.ui.close({ id: PANE })
  const filled = await $.prompt.fill({ text: `${text} `, mode: 'insert' })
  if (!filled.isFilled) $.ui.toast(COPY.notInserted(text))
}

/**
 * Connect…: asks, and only on a yes runs `claude mcp add`. The server joins
 * this session at /reload-plugins; until then ↩ keeps inserting links.
 */
async function offerToConnect($: EngineInterface) {
  if (isConnecting) return
  isConnecting = true
  try {
    let answer: string
    try {
      answer = await $.ui.ask(COPY.connectQuestion, { header: 'Shelf', options: [COPY.connectYes, COPY.connectNo] })
    } catch {
      return
    }
    if (answer !== COPY.connectYes) return
    const added = await connect($)
    await update($, view, (state): ShelfView => ({ ...state, connection: added ? 'added' : 'notAdded' }))
  } finally {
    isConnecting = false
  }
}
