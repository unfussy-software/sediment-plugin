import { expect, mock, test } from 'claude-code/testing'
import type { Engine, Mounted, MockClock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { excerptOf, resourceFor } from '../hooks/shelf'
import type { Resource } from '../hooks/shelf'
import { afterEscape, EMPTY, firstShown, fitted, intoArchive, onArchiveRow, selectedRow, stepped } from '../hooks/view'
import type { ShelfRow } from '../types'

// A fake `sediment` and a fake Claude Code beneath the mod; no real Sediment
// runs. `sediment` answers as the contract says (contract/README.md);
// Claude Code's ListMcpResourcesTool lists the picker's resources as
// `sediment mcp --picker` names them: the title as `name`, and
// `title · #tags · day` as `description`.
//
// Two "Notes" share a name, and only their descriptions tell them apart.
// Two "Plan" share a name and a description, so neither can be told: a pick
// inserts the link. "Draft" isn't listed at all, so it inserts its link too.
const ARTIFACTS = {
  A1: { title: 'Pricing review', modified: '2026-11-30T12:00:00Z', tags: ['pricing', 'q3'], uri: 'pricing-review' },
  B2: { title: 'Notes', modified: '2026-11-20T12:00:00Z', tags: [], uri: 'notes' },
  C3: { title: 'Notes', modified: '2026-11-25T12:00:00Z', tags: ['team'], uri: 'notes-2' },
  E5: { title: 'Draft', modified: '2026-11-10T12:00:00Z', tags: [], uri: undefined },
  // In the Archive: `search` lists it, marked archived, and the pane leaves it out.
  H8: { title: 'Old pricing', modified: '2026-11-15T12:00:00Z', tags: ['pricing'], uri: 'old-pricing' },
  F6: { title: 'Plan', modified: '2026-11-01T12:00:00Z', tags: [], uri: 'plan' },
  G7: { title: 'Plan', modified: '2026-11-01T12:00:00Z', tags: [], uri: 'plan-2' },
  // In the Archive too. The `@` menu lists the Shelf alone, so none is a
  // resource; K1 has A1's title, which is.
  K1: { title: 'Pricing review', modified: '2025-06-30T12:00:00Z', tags: [], uri: undefined },
  L2: { title: 'Notes from review', modified: '2025-05-01T12:00:00Z', tags: [], uri: undefined },
  M3: { title: 'Review checklist', modified: '2025-04-01T12:00:00Z', tags: ['team'], uri: undefined },
} as const
type Id = keyof typeof ARTIFACTS
const ARCHIVED: Id[] = ['H8', 'K1', 'L2', 'M3']

const ANSWERS: Record<string, Id[]> = {
  '': ['A1', 'C3', 'B2', 'E5'],
  pricing: ['A1', 'H8'],
  notes: ['C3', 'B2'],
  draft: ['E5'],
  plan: ['F6', 'G7'],
  // Two on the Shelf, three in the Archive, ranked together as an older Sediment does.
  review: ['A1', 'K1', 'C3', 'L2', 'M3'],
  // Nothing on the Shelf, one in the Archive.
  checklist: ['M3'],
}

const PANE = {
  plugin: 'cc-shelf',
  component: 'Pane',
  requestId: 'cc-shelf',
  props: {
    title: 'Shelf',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop'] as const
const NOW = Date.parse('2026-12-03T09:00:00Z')

type Sediment = 'running' | 'quit' | 'missing'
/**
 * What `sediment --version --json` says: this contract, one that also reaches
 * the Archive on request (SED-403), one without `read`, or no JSON at all.
 */
type Version = 'current' | 'archive' | 'withoutRead' | 'plain'

const link = (id: Id) => `sediment://a/${id.toLowerCase()}`

/** An artifact as the contract gives it. */
function item(id: Id) {
  const artifact = ARTIFACTS[id]
  return {
    id,
    title: artifact.title,
    file_name: `${artifact.title.toLowerCase().replace(/ /g, '-')}.html`,
    link: link(id),
    description: artifact.tags.map(tag => `#${tag}`).join(' ') || null,
    tags: artifact.tags,
    starred: false,
    archived: ARCHIVED.includes(id),
    modified_at: artifact.modified,
  }
}

/**
 * `search`'s reply. With `--shelf-first` (SED-403) the Shelf's matches and the
 * Archive's are ranked apart, the Archive's under `archived_rows`, which an
 * empty or tag query leaves empty; without it, as the contract says today.
 */
function searchReply(words: string[], shelfFirst = false) {
  const ids = ANSWERS[words.join(' ')] ?? []
  const row = (id: Id) => ({ kind: 'artifact', ...item(id), matched_in: 'name' })
  const rows: object[] = (shelfFirst ? ids.filter(id => !ARCHIVED.includes(id)) : ids).map(row)
  const archived = shelfFirst ? { archived_rows: words.length === 0 ? [] : ids.filter(id => ARCHIVED.includes(id)).map(row) } : {}
  if (words.length === 0) {
    // A row still settling has no link yet, and a kind this pane doesn't know is skipped.
    rows.push({ kind: 'artifact', ...item('A1'), id: 'S9', title: 'Settling', link: null })
    rows.push({ kind: 'collection', name: 'q3' })
  }
  // A tag query answers tag rows, which the pane can't pick.
  if (words[0]?.startsWith('#')) {
    const tags = [{ kind: 'tag', name: 'q3', count: 1, meaning: null }]
    return { ok: true, schema_version: 1, search: { recents: false, rows: tags, ...(shelfFirst ? { archived_rows: [] } : {}), trashed_matches: 0 } }
  }
  return { ok: true, schema_version: 1, search: { recents: words.length === 0, rows, ...archived, trashed_matches: 0 } }
}

/** A page's text as `read` gives it: its `<title>`, then its `<h1>`, then the words. */
function bodyOf(id: Id) {
  const title = ARTIFACTS[id].title
  return `${title} ${title} The ${title.toLowerCase()} page.`
}

/** The picker's resources, as Claude Code lists them. */
function listedResources(missing: Id[]) {
  return (Object.keys(ARTIFACTS) as Id[])
    .filter(id => ARTIFACTS[id].uri !== undefined && !missing.includes(id))
    .map(id => {
      const artifact = ARTIFACTS[id]
      const day = `${new Date(artifact.modified).getDate()} Nov`
      const description = [artifact.title, artifact.tags.map(tag => `#${tag}`).join(' '), day].filter(Boolean).join(' · ')
      return { uri: artifact.uri as string, name: artifact.title, description, mimeType: 'text/plain', server: 'shelf' }
    })
}

type Bodies = Partial<Record<Id, string | null>>

type World = {
  sediment?: Sediment
  version?: Version
  connected?: boolean
  /** A page's text in place of `bodyOf`'s; `null` for a file not downloaded. */
  bodies?: Bodies
  /** Artifacts the next listing leaves out, as a list that hasn't caught up. */
  unlisted?: Id[]
  /** What the person answers Connect…'s question. */
  answer?: 'Connect' | 'Not now'
  /** Whether `claude mcp add` succeeds. */
  adds?: boolean
}

const ok = (stdout: object | string) => ({
  value: { exitCode: 0, stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout), stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

/**
 * The engine beneath the mod; what it was asked is recorded. `options` is
 * read at every call, so a test can change the world part way through.
 */
function world(on: On, given: World = {}) {
  const options: Required<World> = {
    sediment: 'running', version: 'current', connected: true, bodies: {}, unlisted: [], answer: 'Connect', adds: true, ...given,
  }
  const seen = {
    argvs: [] as string[][],
    searches: [] as string[][],
    reads: [] as string[],
    listings: [] as unknown[],
    asked: [] as string[],
    filled: [] as string[],
    opened: [] as unknown[],
    closed: 0,
  }
  const clock = mock.clock(on, { now: NOW })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'shelf' } }))
  on('ui.open', (_, e) => {
    seen.opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    seen.closed += 1
    return { value: undefined }
  })

  on('mcp.connect', () =>
    options.connected
      ? { value: { isConnected: true, server: 'shelf' } }
      : { value: { isConnected: false, reason: 'unlisted', message: 'No server named shelf.' } },
  )
  on('tool.call', { tool: 'ListMcpResourcesTool' }, (_, e) => {
    seen.listings.push(e.server)
    return { result: listedResources(options.unlisted) }
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const question = e.questions[0]?.question ?? ''
    seen.asked.push(question)
    return { result: { questions: e.questions, answers: { [question]: options.answer } } }
  })
  on('process.run', (_, e) => {
    seen.argvs.push([...e.argv])
    const [program, command, ...rest] = e.argv
    if (program === 'claude') {
      return { value: { exitCode: options.adds ? 0 : 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (options.sediment === 'missing') throw new Error('spawn sediment ENOENT')
    if (command === '--version') {
      if (options.version === 'plain') return ok('sediment 0.52.0\n')
      const features = {
        current: ['find', 'search', 'read'],
        archive: ['find', 'search', 'read', 'search_shelf_first', 'read_archived'],
        withoutRead: ['find', 'search'],
      }[options.version]
      return ok({ build: '530', contract: 1, features, version: '0.53.0' })
    }
    if (options.sediment === 'quit') {
      const stderr = JSON.stringify({
        error: { code: 'app_unavailable', message: 'Sediment isn’t running, and auto-launch is off.', hint: 'Open Sediment.', retryable: true },
        ok: false,
        schema_version: 1,
      })
      return { value: { exitCode: 2, stdout: '', stderr, isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const words = rest.filter(word => word !== '--json' && word !== '--no-launch' && word !== '--shelf-first')
    if (command === 'search') {
      seen.searches.push(words)
      return ok(searchReply(words, rest.includes('--shelf-first')))
    }
    if (command === 'read') {
      seen.reads.push(words[0] ?? '')
      const id = (Object.keys(ARTIFACTS) as Id[]).find(one => link(one) === words[0]) as Id
      const body = options.bodies[id] === undefined ? bodyOf(id) : options.bodies[id]
      const text = body === null ? { content: null, truncated: false, unavailable: 'not_downloaded' } : { content: body, truncated: false }
      return ok({ item: item(id), ok: true, schema_version: 1, text })
    }
    throw new Error(`no fake for ${e.argv.join(' ')}`)
  })
  on('prompt.fill', (_, e) => {
    seen.filled.push(e.text)
    return { isFilled: true }
  })
  return { seen, clock, options }
}

/** `/shelf` typed at the prompt, as the engine runs it. */
const RUN = {
  command: 'shelf',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 160 },
} as const

async function openShelf($: Engine, clock: MockClock) {
  await $.command.run(RUN)
  await clock.settle()
}

async function rows(ui: Pick<Mounted, 'findAll'>) {
  return (await ui.findAll({ type: 'Button' }))
    .filter(button => button.key?.startsWith('row-'))
    .map(button => button.text ?? '')
}

/** Types `query` into the field and lets its search run. */
async function type(ui: Pick<Mounted, 'input'>, clock: MockClock, query: string) {
  await ui.input({ key: 'query', text: query, kind: 'change' })
  await clock.advance(100)
}

test('the command registers', async ($, on) => {
  const registered: string[] = []
  on('command.register', (_, e) => {
    registered.push(e.name)
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(registered).toEqual(['shelf'])
})

test('an empty field lists the recent artifacts, a settling one and an unknown kind left out', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  expect(seen.searches).toEqual([[]])
  expect(seen.opened).toEqual([expect.objectContaining({ id: 'cc-shelf', focus: true, closeOnEscape: true })])
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await rows(ui)).toEqual([
      '› Pricing review 30 Nov · #pricing #q3',
      '  Notes 25 Nov · #team',
      '  Notes 20 Nov',
      '  Draft 10 Nov',
    ])
    expect(await ui.find({ type: 'Text', text: /Settling/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('the capability check runs first, and asks Sediment nothing it may launch for', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  expect(seen.argvs[0]).toEqual(['sediment', '--version', '--json'])
})

test('a query lists Search…’s rows in its order, after the debounce', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.input({ key: 'query', text: 'note', kind: 'change' })
    await ui.input({ key: 'query', text: 'notes', kind: 'change' })
    await clock.advance(99)
    expect(seen.searches.at(-1)).toEqual([])
    await clock.advance(1)
    expect(seen.searches.at(-1)).toEqual(['notes'])
    expect(await rows(ui)).toEqual(['› Notes 25 Nov · #team', '  Notes 20 Nov'])
    await ui.unmount()
    await openShelf($, clock)
  }
  // Each surface typed twice and searched once.
  expect(seen.searches.filter(words => words.length > 0)).toEqual([['notes'], ['notes']])
})

test('an archived artifact search lists is left out: the pane shows the Shelf only', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await type(ui, clock, 'pricing')
    expect(seen.searches.at(-1)).toEqual(['pricing'])
    expect(await rows(ui)).toEqual(['› Pricing review 30 Nov · #pricing #q3'])
    expect(await ui.find({ type: 'Button', key: 'row-H8' })).toBeUndefined()
    await ui.unmount()
    await openShelf($, clock)
  }
})

test('a query nothing matches says so in one line', async ($, on) => {
  const { clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, 'budget')
  expect(await rows(ui)).toEqual([])
  expect((await ui.find({ type: 'Text', text: /No artifact/ }))?.text).toBe('No artifact on the shelf matches “budget”.')
  await ui.unmount()
})

test('a tag query offers no tag rows', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, '#q3')
  expect(seen.searches.at(-1)).toEqual(['#q3'])
  expect(await rows(ui)).toEqual([])
  await ui.unmount()
})

test('a word that starts with hyphens is searched without them', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, '--notes -h')
  expect(seen.searches.at(-1)).toEqual(['notes', 'h'])
  await ui.unmount()
})

// MARK: - the join

const resource = (uri: string, name: string, description: string): Resource => ({ server: 'shelf', uri, name, description })
const row = (title: string, described: string) => ({ title, described })

test('the join: a unique name, a shared one told by its description, and none or a tie gives nothing', () => {
  const listed = [
    resource('pricing-review', 'Pricing review', 'Pricing review · #q3 · 30 Nov'),
    resource('notes', 'Notes', 'Notes · 20 Nov'),
    resource('notes-2', 'Notes', 'Notes · #team · 25 Nov'),
    resource('plan', 'Plan', 'Plan · 1 Nov'),
    resource('plan-2', 'Plan', 'Plan · 1 Nov'),
  ]
  // One resource has the name: it is the row's, whatever its description says.
  expect(resourceFor(row('Pricing review', 'Pricing review · 2 Dec'), listed)?.uri).toBe('pricing-review')
  // Several have it: the description decides, wherever the match is listed.
  expect(resourceFor(row('Notes', 'Notes · #team · 25 Nov'), listed)?.uri).toBe('notes-2')
  expect(resourceFor(row('Notes', 'Notes · 20 Nov'), listed)?.uri).toBe('notes')
  expect(resourceFor(row('Notes', 'Notes · #team · 25 Nov'), [...listed].reverse())?.uri).toBe('notes-2')
  // Several have it and none, or more than one, has the description.
  expect(resourceFor(row('Notes', 'Notes · 1 Dec'), listed)).toBeUndefined()
  expect(resourceFor(row('Plan', 'Plan · 1 Nov'), listed)).toBeUndefined()
  // Nothing has the name.
  expect(resourceFor(row('Draft', 'Draft · 10 Nov'), listed)).toBeUndefined()
  expect(resourceFor(row('Notes', 'Notes · 20 Nov'), [])).toBeUndefined()
})

test('↩ inserts Claude Code’s mention of a unique name', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: '' })
  expect(seen.filled).toEqual(['@shelf:pricing-review '])
  expect(seen.closed).toBe(1)
  // The list read when the pane opened served the pick.
  expect(seen.listings).toEqual(['shelf'])
})

test('↩ tells two artifacts of one name apart by their descriptions', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, 'notes')
  await ui.input({ key: 'query', text: 'notes' })
  expect(seen.filled).toEqual(['@shelf:notes-2 '])
})

test('a row pressed inserts its own mention, the other of the two names', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'row-B2' })
  expect(seen.filled).toEqual(['@shelf:notes '])
})

test('a row no resource is, or two are, inserts its link and title', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row-E5' })
  await ui.unmount()
  await openShelf($, clock)
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, 'plan')
  await ui.press({ key: 'row-G7' })
  expect(seen.filled).toEqual(['sediment://a/e5 “Draft” ', 'sediment://a/g7 “Plan” '])
})

test('a join that misses lists the resources again once, and a list over 10 s old is read again', async ($, on) => {
  const { seen, clock, options } = world(on, { unlisted: ['A1'] })
  await openShelf($, clock)
  expect(seen.listings.length).toBe(1)
  // The picker has listed the new page since the pane read its list.
  options.unlisted = []
  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row-A1' })
  expect(seen.filled).toEqual(['@shelf:pricing-review '])
  expect(seen.listings.length).toBe(2)
  await ui.unmount()
  // A hit on a list under 10 s old reads nothing.
  await openShelf($, clock)
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row-C3' })
  expect(seen.listings.length).toBe(2)
  await ui.unmount()
  // Past 10 s, the pick reads the list again first.
  await openShelf($, clock)
  await clock.advance(10_001)
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row-C3' })
  expect(seen.listings.length).toBe(3)
  expect(seen.filled).toEqual(['@shelf:pricing-review ', '@shelf:notes-2 ', '@shelf:notes-2 '])
  await ui.unmount()
})

test('a list still missing the row after a second read inserts the link, and reads no third', async ($, on) => {
  const { seen, clock } = world(on, { unlisted: ['A1'] })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row-A1' })
  expect(seen.filled).toEqual(['sediment://a/a1 “Pricing review” '])
  expect(seen.listings.length).toBe(2)
})

// MARK: - the pane

test('↑ ↓ step through the rows and hold at the first and the last', () => {
  // The kit can't press a key into a pane (`ui.key` is the terminal's), so
  // the step the hook applies is read directly.
  const one = (id: string): ShelfRow => ({ id, link: id, title: id, fileName: `${id}.html`, facts: '', described: id })
  const view = { ...EMPTY, phase: 'ready' as const, rows: [one('a'), one('b'), one('c')] }
  expect(stepped(view, -1)).toBe(view)
  expect(stepped(view, 1).selected).toBe(1)
  expect(stepped(stepped(stepped(view, 1), 1), 1).selected).toBe(2)
  expect(stepped(EMPTY, 1)).toBe(EMPTY)
  // The selected row stays in view as the list scrolls under it.
  expect(firstShown({ ...view, selected: 2 }, 2)).toBe(1)
  expect(firstShown({ ...view, selected: 0 }, 2)).toBe(0)
})

test('a row is cut to the pane with an ellipsis rather than wrapped under its marker', () => {
  expect(fitted('#sediment #ai-agents', 30)).toBe('#sediment #ai-agents')
  expect(fitted('#sediment #ai-agents', 20)).toBe('#sediment #ai-agents')
  expect(fitted('#sediment #ai-agents', 12)).toBe('#sediment #…')
  // A cut that lands after a space doesn't leave it before the ellipsis.
  expect(fitted('#sediment #ai-agents', 11)).toBe('#sediment…')
  expect(fitted('#sediment', 1)).toBe('')
  expect(fitted('#sediment', -4)).toBe('')
})

test('the selected row shows its first words from read once the selection rests', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /page\./ })).toBeUndefined()
    await clock.advance(150)
    expect((await ui.find({ type: 'Text', text: /page\./ }))?.text).toBe('The pricing review page.')
    // A new query selects its first row, and that row's words follow.
    await type(ui, clock, 'notes')
    expect(await ui.find({ type: 'Text', text: /page\./ })).toBeUndefined()
    await clock.advance(150)
    expect((await ui.find({ type: 'Text', text: /page\./ }))?.text).toBe('The notes page.')
    await ui.unmount()
    await openShelf($, clock)
  }
  expect(seen.reads).toEqual(['sediment://a/a1', 'sediment://a/c3', 'sediment://a/a1', 'sediment://a/c3'])
})

test('a file not on this Mac says so where the excerpt would be', async ($, on) => {
  const { clock } = world(on, { bodies: { A1: null } })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await clock.advance(150)
  expect((await ui.find({ type: 'Text', text: /sync provider/ }))?.text).toBe(
    'Your sync provider hasn’t downloaded this artifact to this Mac yet.',
  )
  await ui.unmount()
})

test('the excerpt never opens with the title the row already shows', () => {
  const strip = (body: string) => excerptOf(body, 'Pricing memo', 'pricing-memo.html')
  // The page's <title>, then its <h1>.
  expect(strip('Pricing memo Pricing memo This page is about margins.')).toBe('This page is about margins.')
  // The title, then the file name, with or without `.html`.
  expect(strip('Pricing memo pricing-memo.html This page is about margins.')).toBe('This page is about margins.')
  expect(strip('Pricing memo pricing-memo This page is about margins.')).toBe('This page is about margins.')
  // Case and spacing don't matter, line breaks included.
  expect(strip('PRICING   MEMO\n\npricing memo\tThis page is about margins.')).toBe('This page is about margins.')
  // Only at the start: a title later in the text stays, and so does a word
  // that merely begins with it.
  expect(strip('Pricing memo The Pricing memo covers Q3.')).toBe('The Pricing memo covers Q3.')
  expect(strip('Pricing memos for Q3.')).toBe('Pricing memos for Q3.')
  // Only the title: nothing to show.
  expect(strip('Pricing memo Pricing memo')).toBe('')
  expect(strip('')).toBe('')
  // The cut to 280 characters comes after the title is gone.
  const long = strip(`Pricing memo ${'word '.repeat(80)}`)
  expect(long.startsWith('word word')).toBe(true)
  expect(long.endsWith('…')).toBe(true)
  expect(long.length).toBeLessThanOrEqual(281)
})

test('the excerpt keeps one place in the terminal: under the titles, at most 96 wide, its height kept before it is read', async ($, on) => {
  const long = `Pricing review ${'margin '.repeat(60)}`
  const { clock } = world(on, { bodies: { A1: long } })
  await openShelf($, clock)
  const boxes: unknown[] = []
  for (const bodyColumns of [60, 200]) {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns } })
    // Before the excerpt is read, its room is already kept.
    boxes.push((await ui.find({ key: 'excerpt' }))?.props)
    await clock.advance(150)
    // Once read, it fills that room and the room doesn't change.
    expect((await ui.find({ key: 'excerpt' }))?.text).toMatch(/^margin margin/)
    expect((await ui.find({ key: 'excerpt' }))?.props).toEqual(boxes.at(-1))
    await ui.unmount()
  }
  expect(boxes).toEqual([
    expect.objectContaining({ paddingLeft: 2, width: 60, height: 6, overflow: 'hidden' }),
    expect.objectContaining({ paddingLeft: 2, width: 98, height: 4, overflow: 'hidden' }),
  ])
})

test('a page that is only its title shows no excerpt line at all', async ($, on) => {
  const { clock } = world(on, { bodies: { A1: 'Pricing review Pricing review' } })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await clock.advance(150)
    const texts = (await ui.findAll({ type: 'Text' })).map(text => text.text ?? '')
    // The row's own title is drawn once, and no line repeats it or stands empty
    // where the excerpt would go: the keys line follows the rows.
    expect(texts.filter(text => text.includes('Pricing review'))).toEqual(['› Pricing review'])
    expect(texts.at(-1)).toBe('↑ ↓ Choose · ↩ Insert · ⎋ Close')
    expect(texts.at(-2)).toBe(' 10 Nov')
    await ui.unmount()
  }
})

test('⎋ closes the pane without inserting: the pane asks for it, and fills nothing until a pick', async ($, on) => {
  // Escape is the engine's, by `closeOnEscape`; the kit can't raise it.
  const { seen, clock } = world(on)
  await openShelf($, clock)
  expect(seen.opened).toEqual([expect.objectContaining({ closeOnEscape: true })])
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: 'notes', kind: 'change' })
  await clock.advance(1_000)
  expect(seen.filled).toEqual([])
  expect(seen.closed).toBe(0)
})

test('a pick closes the pane, and a search still waiting never runs', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: 'notes', kind: 'change' })
  await ui.press({ key: 'row-A1' })
  await clock.advance(1_000)
  expect(seen.filled).toEqual(['@shelf:pricing-review '])
  expect(seen.closed).toBe(1)
  expect(seen.searches).toEqual([[]])
})

test('with Sediment quit the pane says so, launches nothing, and fills in once it runs', async ($, on) => {
  const { seen, clock, options } = world(on, { sediment: 'quit' })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /isn’t running/ }))?.text).toBe(
      'Sediment isn’t running. Open Sediment, and your shelf appears here.',
    )
    expect(await rows(ui)).toEqual([])
    await ui.unmount()
  }
  expect(seen.argvs.filter(argv => argv[1] === 'search').length).toBe(1)
  await clock.advance(2_000)
  expect(seen.argvs.filter(argv => argv[1] === 'search').length).toBe(2)
  // Sediment opens: the next ask lists the shelf, and the asking stops.
  options.sediment = 'running'
  await clock.advance(2_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await rows(ui)).length).toBe(4)
  await ui.unmount()
  await clock.advance(10_000)
  expect(seen.argvs.filter(argv => argv[1] === 'search').length).toBe(3)
})

test('every call that reaches Sediment carries --no-launch', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  await clock.advance(150)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, 'notes')
  await clock.advance(150)
  const reaching = seen.argvs.filter(argv => argv[0] === 'sediment' && argv[1] !== '--version')
  expect(reaching.map(argv => argv[1])).toEqual(['search', 'read', 'search', 'read'])
  expect(reaching.every(argv => argv.includes('--no-launch') && argv.includes('--json'))).toBe(true)
})

// MARK: - Sediment itself

test('without the sediment command the pane says so', async ($, on) => {
  const { clock } = world(on, { sediment: 'missing' })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /can’t find/ }))?.text).toBe(
      'Claude Code can’t find the sediment command. Install it from Sediment’s Settings ▸ Terminal, then open /shelf again.',
    )
    expect(await ui.find({ type: 'Input' })).toBeUndefined()
    await ui.unmount()
  }
})

for (const version of ['withoutRead', 'plain'] as const) {
  test(`a Sediment whose --version --json is ${version === 'plain' ? 'not JSON' : 'without read'} says to update, and searches nothing`, async ($, on) => {
    const { seen, clock } = world(on, { version })
    await openShelf($, clock)
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })
      expect((await ui.find({ type: 'Text', text: /older/ }))?.text).toBe(
        'This Sediment is older than /shelf. Update Sediment, then open /shelf again.',
      )
      expect(await ui.find({ type: 'Input' })).toBeUndefined()
      await ui.unmount()
    }
    expect(seen.searches).toEqual([])
    expect(seen.listings).toEqual([])
  })
}

// MARK: - without the picker server

test('without the shelf server the pane says how to connect, lists the shelf, and ↩ inserts the link', async ($, on) => {
  const { seen, clock } = world(on, { connected: false })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /^Connect Claude Code/ }))?.text).toBe(
      'Connect Claude Code to your shelf to attach artifacts with @.',
    )
    expect(await ui.find({ type: 'Button', key: 'connect' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Press ⇥ then ↩ to connect, or run:' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'claude mcp add --scope user shelf -- sediment mcp --picker' })).toBeDefined()
    expect((await rows(ui)).length).toBe(4)
    expect((await ui.findAll({ type: 'Text' })).at(-1)?.text).toBe('↑ ↓ Choose · ↩ Insert link · ⇥ ↩ Connect… · ⎋ Close')
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: '' })
  expect(seen.filled).toEqual(['sediment://a/a1 “Pricing review” '])
  // Nothing was listed, nothing asked, nothing run but sediment.
  expect(seen.listings).toEqual([])
  expect(seen.asked).toEqual([])
  expect(seen.argvs.filter(argv => argv[0] !== 'sediment')).toEqual([])
})

test('Connect… asks first, and a no runs nothing', async ($, on) => {
  const { seen, clock } = world(on, { connected: false, answer: 'Not now' })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'connect' })
  expect(seen.asked).toEqual([
    'Run “claude mcp add --scope user shelf -- sediment mcp --picker” to connect Claude Code to your shelf in every project?',
  ])
  expect(seen.argvs.filter(argv => argv[0] === 'claude')).toEqual([])
  expect(await ui.find({ type: 'Button', key: 'connect' })).toBeDefined()
  await ui.unmount()
})

test('a yes to Connect… runs claude mcp add, then says to run /reload-plugins', async ($, on) => {
  const { seen, clock } = world(on, { connected: false })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(seen.argvs.filter(argv => argv[0] === 'claude')).toEqual([])
    await ui.press({ key: 'connect' })
    expect(seen.argvs.filter(argv => argv[0] === 'claude')).toEqual([
      ['claude', 'mcp', 'add', '--scope', 'user', 'shelf', '--', 'sediment', 'mcp', '--picker'],
    ])
    expect((await ui.find({ type: 'Text', text: /^Connected\./ }))?.text).toBe(
      'Connected. Run /reload-plugins, then /shelf, to attach artifacts in this session.',
    )
    expect(await ui.find({ type: 'Button', key: 'connect' })).toBeUndefined()
    await ui.unmount()
    await openShelf($, clock)
    seen.argvs.length = 0
  }
})

test('a claude mcp add that fails gives the command to run by hand', async ($, on) => {
  const { clock } = world(on, { connected: false, adds: false })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'connect' })
  expect((await ui.find({ type: 'Text', text: /couldn’t connect/ }))?.text).toBe(
    'Claude Code couldn’t connect to your shelf. Run this in a terminal, then /reload-plugins:',
  )
  expect((await ui.find({ type: 'Text', text: /^claude mcp add/ }))?.text).toBe(
    'claude mcp add --scope user shelf -- sediment mcp --picker',
  )
  await ui.unmount()
})

// MARK: - the Archive, on request

/** The rows, the Archive's row among them. */
async function listed(ui: Pick<Mounted, 'findAll'>) {
  return (await ui.findAll({ type: 'Button' }))
    .filter(button => button.key?.startsWith('row-') || button.key === 'archive')
    .map(button => button.text ?? '')
}

const searchArgvs = (seen: { argvs: string[][] }) => seen.argvs.filter(argv => argv[1] === 'search')

const REVIEW_ON_THE_SHELF = ['› Pricing review 30 Nov · #pricing #q3', '  Notes 25 Nov · #team']
const REVIEW_IN_THE_ARCHIVE = ['› Pricing review 30 Jun 2025', '  Notes from review 1 May 2025', '  Review checklist 1 Apr 2025 · #team']

test('an older Sediment is searched without --shelf-first, offers no Archive row and drops archived rows, as before', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await type(ui, clock, 'review')
    expect(searchArgvs(seen).at(-1)).toEqual(['sediment', 'search', 'review', '--json', '--no-launch'])
    expect(await listed(ui)).toEqual(REVIEW_ON_THE_SHELF)
    expect(await ui.find({ type: 'Button', key: 'archive' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Archive|older|update/i })).toBeUndefined()
    await ui.unmount()
    await openShelf($, clock)
  }
  expect(searchArgvs(seen).some(argv => argv.includes('--shelf-first'))).toBe(false)
})

test('a Sediment that reaches the Archive lists the Shelf’s matches, then one row for the Archive’s', async ($, on) => {
  const { seen, clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  expect(searchArgvs(seen)).toEqual([['sediment', 'search', '--shelf-first', '--json', '--no-launch']])
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await type(ui, clock, 'review')
    expect(searchArgvs(seen).at(-1)).toEqual(['sediment', 'search', 'review', '--shelf-first', '--json', '--no-launch'])
    expect(await listed(ui)).toEqual([...REVIEW_ON_THE_SHELF, '  3 more in the Archive ›'])
    expect(await ui.find({ type: 'Button', key: 'row-K1' })).toBeUndefined()
    await ui.unmount()
    await openShelf($, clock)
  }
})

test('↩ on the Archive row lists the Archive’s matches, each with its excerpt from read', async ($, on) => {
  const { seen, clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Nothing on the Shelf matches, so the Archive's row is the one selected.
  await type(ui, clock, 'checklist')
  expect(await listed(ui)).toEqual(['› 1 more in the Archive ›'])
  const searched = seen.searches.length
  await ui.input({ key: 'query', text: 'checklist' })
  expect(seen.filled).toEqual([])
  expect(seen.searches.length).toBe(searched)
  expect(await listed(ui)).toEqual(['› Review checklist 1 Apr 2025 · #team'])
  expect(await ui.find({ type: 'Text', text: 'In the Archive' })).toBeDefined()
  expect((await ui.findAll({ type: 'Text' })).at(-1)?.text).toBe('↑ ↓ Choose · ↩ Insert link · ⎋ Back to the shelf')
  await clock.advance(150)
  expect(seen.reads.at(-1)).toBe('sediment://a/m3')
  expect((await ui.find({ type: 'Text', text: /page\./ }))?.text).toBe('The review checklist page.')
  await ui.unmount()
})

test('↓ walks onto the Archive row, ↩ there lists the Archive’s three, and ⎋ returns to the Shelf’s with the query kept', () => {
  // The kit can't press a key into a pane (`ui.key` is the terminal's), so
  // what the hooks apply is read directly, as for ↑ ↓.
  const one = (id: string): ShelfRow => ({ id, link: id, title: id, fileName: `${id}.html`, facts: '', described: id })
  const view = { ...EMPTY, query: 'review', phase: 'ready' as const, rows: [one('a'), one('b')], archived: [one('x'), one('y'), one('z')] }
  const onRow = stepped(stepped(stepped(view, 1), 1), 1)
  expect(onRow.selected).toBe(2)
  expect(onArchiveRow(onRow)).toBe(true)
  expect(selectedRow(onRow)).toBeUndefined()
  expect(onArchiveRow(stepped(view, 1))).toBe(false)
  // ↩: the Archive's three, the first selected, and no Archive row after them.
  const inArchive = intoArchive(onRow)
  expect(selectedRow(inArchive)?.id).toBe('x')
  expect(stepped(stepped(stepped(inArchive, 1), 1), 1).selected).toBe(2)
  expect(onArchiveRow(stepped(stepped(inArchive, 1), 1))).toBe(false)
  // ⎋: the Shelf's matches again, on the Archive's row, the query as it was.
  expect(afterEscape(stepped(inArchive, 2))).toEqual({ ...onRow, excerpt: null })
  // ⎋ in the Shelf's matches is the engine's: it closes the pane.
  expect(afterEscape(onRow)).toBeUndefined()
  // The Archive row scrolls into view as any row does.
  expect(firstShown(onRow, 2)).toBe(1)
})

test('the Archive row pressed lists the Archive’s matches, and a new query returns to the Shelf’s', async ($, on) => {
  const { clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await type(ui, clock, 'review')
    await ui.press({ key: 'archive' })
    expect(await listed(ui)).toEqual(REVIEW_IN_THE_ARCHIVE)
    await type(ui, clock, 'notes')
    expect(await listed(ui)).toEqual(['› Notes 25 Nov · #team', '  Notes 20 Nov'])
    expect(await ui.find({ type: 'Text', text: 'In the Archive' })).toBeUndefined()
    await ui.unmount()
    await openShelf($, clock)
  }
})

test('the Archive’s keys line offers ⎋ back to the shelf in the terminal, and ⎋ to close on the desktop, where ⎋ closes', async ($, on) => {
  const { clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  const keysLine = { terminal: '↑ ↓ Choose · ↩ Insert link · ⎋ Back to the shelf', desktop: '↑ ↓ Choose · ↩ Insert link · ⎋ Close' }
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await type(ui, clock, 'review')
    await ui.press({ key: 'archive' })
    await clock.advance(150)
    const texts = (await ui.findAll({ type: 'Text' })).map(text => text.text ?? '')
    expect(texts.at(-1)).toBe(keysLine[surface])
    if (surface === 'desktop') expect(texts.some(text => text.includes('Back to the shelf'))).toBe(false)
    await ui.unmount()
    await openShelf($, clock)
  }
})

test('an archived pick inserts its link and title, even where an @ resource has its title', async ($, on) => {
  const { seen, clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  // ↩ on the first archived row.
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(terminal, clock, 'review')
  await terminal.press({ key: 'archive' })
  await terminal.input({ key: 'query', text: 'review' })
  await terminal.unmount()
  // A press on it.
  await openShelf($, clock)
  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await type(desktop, clock, 'review')
  await desktop.press({ key: 'archive' })
  await desktop.press({ key: 'row-K1' })
  await desktop.unmount()
  // The Shelf's "Pricing review" is the listed resource of that title.
  await openShelf($, clock)
  const shelf = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(shelf, clock, 'review')
  await shelf.press({ key: 'row-A1' })
  expect(seen.filled).toEqual(['sediment://a/k1 “Pricing review” ', 'sediment://a/k1 “Pricing review” ', '@shelf:pricing-review '])
  // The archived picks looked for no resource: only each open read the list.
  expect(seen.listings.length).toBe(1)
})

test('an empty field offers no Archive row', async ($, on) => {
  const { clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await listed(ui)).length).toBe(4)
    expect(await ui.find({ type: 'Button', key: 'archive' })).toBeUndefined()
    await type(ui, clock, 'review')
    expect(await ui.find({ type: 'Button', key: 'archive' })).toBeDefined()
    await type(ui, clock, '')
    expect(await ui.find({ type: 'Button', key: 'archive' })).toBeUndefined()
    await ui.unmount()
    await openShelf($, clock)
  }
})

test('when nothing on the Shelf matches, the usual line shows with the Archive row under it', async ($, on) => {
  const { clock } = world(on, { version: 'archive' })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await type(ui, clock, 'checklist')
  expect((await ui.find({ type: 'Text', text: /No artifact/ }))?.text).toBe('No artifact on the shelf matches “checklist”.')
  expect(await listed(ui)).toEqual(['› 1 more in the Archive ›'])
  await ui.input({ key: 'query', text: 'checklist' })
  expect(await listed(ui)).toEqual(['› Review checklist 1 Apr 2025 · #team'])
  expect(await ui.find({ type: 'Text', text: /No artifact/ })).toBeUndefined()
  await ui.unmount()
})
