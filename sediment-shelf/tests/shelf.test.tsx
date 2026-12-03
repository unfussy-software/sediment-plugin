import { expect, mock, test } from 'claude-code/testing'
import type { Engine, Mounted, MockClock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { excerptOf } from '../hooks/shelf'
import { EMPTY, firstShown, stepped } from '../hooks/view'
import type { ShelfRow } from '../types'

// A fake `sediment`: no real Sediment runs. Search… ranks; the picker names.
// "Old plan" is in the Archive, so Search… returns it and the picker doesn't
// list it. Two "Notes": the one created first keeps `notes`, the later one
// is `notes-2`, as the picker numbers them.
const ARTIFACTS = {
  A1: { title: 'Pricing review', modified: '2026-11-30T12:00:00Z', tags: ['pricing', 'q3'], uri: 'pricing-review' },
  B2: { title: 'Notes', modified: '2026-11-20T12:00:00Z', tags: [], uri: 'notes' },
  C3: { title: 'Notes', modified: '2026-11-25T12:00:00Z', tags: [], uri: 'notes-2' },
  D4: { title: 'Old plan', modified: '2025-06-01T12:00:00Z', tags: ['plan'], uri: undefined },
} as const
type Id = keyof typeof ARTIFACTS

const ANSWERS: Record<string, Id[]> = {
  '': ['A1', 'C3', 'B2', 'D4'],
  notes: ['C3', 'B2'],
  plan: ['D4'],
}

const PANE = {
  plugin: 'sediment-shelf',
  component: 'Pane',
  requestId: 'sediment-shelf',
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

function searchReply(words: string[]) {
  const ids = ANSWERS[words.join(' ')] ?? []
  const rows = ids.map(id => {
    const artifact = ARTIFACTS[id]
    return {
      kind: 'artifact',
      id,
      title: artifact.title,
      file_name: `${artifact.title}.html`,
      tags: artifact.tags,
      modified_at: artifact.modified,
      archived: artifact.uri === undefined,
    }
  })
  // A tag query answers tag rows, which the pane can't pick.
  if (words[0]?.startsWith('#')) rows.length = 0
  const tagRows = words[0]?.startsWith('#') ? [{ kind: 'tag', name: 'q3', count: 1, meaning: null }] : []
  return { ok: true, schema_version: 1, search: { recents: words.length === 0, rows: [...rows, ...tagRows], trashed_matches: 0 } }
}

/**
 * A page's text as the picker reads it: its `<title>`, then its `<h1>`, then
 * the words, which is how an extracted page usually opens.
 */
function bodyOf(id: Id) {
  const title = ARTIFACTS[id].title
  return `${title} ${title} The ${title.toLowerCase()} page.`
}

/** The picker, two resources a page, its cursor the offset. */
function pickerReplies(stdin: string, sediment: Sediment, withIds: boolean, bodies: Bodies) {
  const listed = (Object.keys(ARTIFACTS) as Id[]).filter(id => ARTIFACTS[id].uri !== undefined)
  const resources = sediment === 'quit' ? [] : listed.map(id => ({
    uri: ARTIFACTS[id].uri,
    name: ARTIFACTS[id].title,
    description: ARTIFACTS[id].title,
    mimeType: 'text/plain',
    ...(withIds ? { _meta: { 'sediment/id': id } } : {}),
  }))
  const out: string[] = []
  for (const line of stdin.split('\n').filter(Boolean)) {
    const request = JSON.parse(line)
    if (request.id === undefined) continue
    let result: unknown
    if (request.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { resources: {} } }
    else if (request.method === 'resources/list') {
      const offset = request.params?.cursor === undefined ? 0 : Number(String(request.params.cursor).split('.')[1])
      const page = resources.slice(offset, offset + 2)
      result = offset + 2 < resources.length ? { resources: page, nextCursor: `1.${offset + 2}` } : { resources: page }
    } else if (request.method === 'resources/read') {
      const id = listed.find(one => ARTIFACTS[one].uri === request.params.uri) as Id
      const body = bodies[id] ?? bodyOf(id)
      result = { contents: [{ uri: request.params.uri, text: `${ARTIFACTS[id].title}\nPath: /Shelf/x.html\nLink: sediment://a/x\n\n${body}` }] }
    }
    out.push(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }))
  }
  return out.join('\n') + '\n'
}

type Bodies = Partial<Record<Id, string>>

type World = {
  sediment?: Sediment
  connected?: boolean
  withIds?: boolean
  /** A page's text in place of `bodyOf`'s. */
  bodies?: Bodies
}

/**
 * The engine beneath the mod; what it was asked is recorded. `options` is
 * read at every call, so a test can start Sediment part way through.
 */
function world(on: On, given: World = {}) {
  const options: Required<World> = { sediment: 'running', connected: true, withIds: true, bodies: {}, ...given }
  const seen = { searches: [] as string[][], filled: [] as string[], opened: [] as unknown[], closed: 0 }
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
  on('process.run', (_, e) => {
    if (options.sediment === 'missing') throw new Error('spawn sediment ENOENT')
    const [, command, ...rest] = e.argv
    if (command === 'search') {
      const words = rest.filter(word => word !== '--json' && word !== '--no-launch')
      seen.searches.push(words)
      if (options.sediment === 'quit') {
        const stderr = JSON.stringify({
          error: { code: 'app_unavailable', message: 'Sediment isn’t running.', hint: 'Open Sediment, then try again.', retryable: true },
          ok: false,
          schema_version: 1,
        })
        return { value: { exitCode: 2, stdout: '', stderr, isStdoutTruncated: false, isStderrTruncated: false } }
      }
      return { value: { exitCode: 0, stdout: JSON.stringify(searchReply(words)), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const stdout = pickerReplies(e.init?.stdin ?? '', options.sediment, options.withIds, options.bodies)
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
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
  return (await ui.findAll({ type: 'Button' })).map(button => button.text ?? '')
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

test('an empty field lists the recent artifacts the picker names, the archived one left out', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  expect(seen.searches).toEqual([[]])
  expect(seen.opened).toEqual([expect.objectContaining({ id: 'sediment-shelf', focus: true, closeOnEscape: true })])
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await rows(ui)).toEqual(['› Pricing review 30 Nov · #pricing #q3', '  Notes 25 Nov', '  Notes 20 Nov'])
    expect(await ui.find({ type: 'Text', text: /Old plan/ })).toBeUndefined()
    await ui.unmount()
  }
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
    expect(await rows(ui)).toEqual(['› Notes 25 Nov', '  Notes 20 Nov'])
    await ui.unmount()
    await openShelf($, clock)
  }
  // Each surface typed twice and searched once.
  expect(seen.searches.filter(words => words.length > 0)).toEqual([['notes'], ['notes']])
})

test('a query that only archived artifacts match says so in one line', async ($, on) => {
  const { clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: 'plan', kind: 'change' })
  await clock.advance(100)
  expect(await rows(ui)).toEqual([])
  expect((await ui.find({ type: 'Text', text: /No artifact/ }))?.text).toBe('No artifact on the shelf matches “plan”.')
  await ui.unmount()
})

test('a tag query offers no tag rows', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: '#q3', kind: 'change' })
  await clock.advance(100)
  expect(seen.searches.at(-1)).toEqual(['#q3'])
  expect(await rows(ui)).toEqual([])
  await ui.unmount()
})

test('a word that starts with hyphens is searched without them', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: '--notes -h', kind: 'change' })
  await clock.advance(100)
  expect(seen.searches.at(-1)).toEqual(['notes', 'h'])
  await ui.unmount()
})

test('↩ inserts the selected row’s mention, a duplicate title by the -2 the picker gave', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'query', text: 'notes', kind: 'change' })
  await clock.advance(100)
  await ui.input({ key: 'query', text: 'notes' })
  expect(seen.filled).toEqual(['@shelf:notes-2 '])
  expect(seen.closed).toBe(1)
})

test('↑ ↓ step through the rows and hold at the first and the last', () => {
  // The kit can't press a key into a pane (`ui.key` is the terminal's), so
  // the step the hook applies is read directly.
  const row = (id: string): ShelfRow => ({ id, uri: id, title: id, fileName: `${id}.html`, facts: '' })
  const view = { ...EMPTY, phase: 'ready' as const, rows: [row('a'), row('b'), row('c')] }
  expect(stepped(view, -1)).toBe(view)
  expect(stepped(view, 1).selected).toBe(1)
  expect(stepped(stepped(stepped(view, 1), 1), 1).selected).toBe(2)
  expect(stepped(EMPTY, 1)).toBe(EMPTY)
  // The selected row stays in view as the list scrolls under it.
  expect(firstShown({ ...view, selected: 2 }, 2)).toBe(1)
  expect(firstShown({ ...view, selected: 0 }, 2)).toBe(0)
})

test('a row pressed inserts its own mention', async ($, on) => {
  const { seen, clock } = world(on)
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'row-A1' })
  expect(seen.filled).toEqual(['@shelf:pricing-review '])
})

test('the selected row shows its first words once the selection rests', async ($, on) => {
  const { clock } = world(on)
  await openShelf($, clock)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /page\./ })).toBeUndefined()
    await clock.advance(150)
    expect((await ui.find({ type: 'Text', text: /page\./ }))?.text).toBe('The pricing review page.')
    // A new query selects its first row, and that row's words follow.
    await ui.input({ key: 'query', text: 'notes', kind: 'change' })
    await clock.advance(100)
    expect(await ui.find({ type: 'Text', text: /page\./ })).toBeUndefined()
    await clock.advance(150)
    expect((await ui.find({ type: 'Text', text: /page\./ }))?.text).toBe('The notes page.')
    await ui.unmount()
    await openShelf($, clock)
  }
})

test('the excerpt never opens with the title the row already shows', () => {
  const read = (body: string) => `Pricing memo\nPath: /Shelf/pricing-memo.html\n\n${body}`
  const strip = (body: string) => excerptOf(read(body), 'Pricing memo', 'pricing-memo.html')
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
    expect(texts.at(-2)).toBe(' 20 Nov')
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
  expect(seen.searches.length).toBe(1)
  await clock.advance(2_000)
  expect(seen.searches.length).toBe(2)
  // Sediment opens: the next ask lists the shelf, and the asking stops.
  options.sediment = 'running'
  await clock.advance(2_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await rows(ui)).toEqual(['› Pricing review 30 Nov · #pricing #q3', '  Notes 25 Nov', '  Notes 20 Nov'])
  await ui.unmount()
  await clock.advance(10_000)
  expect(seen.searches.length).toBe(3)
})

test('every search carries --no-launch', async ($, on) => {
  const argvs: string[][] = []
  on('process.run', (_, e) => {
    argvs.push([...e.argv])
    return { value: { exitCode: 2, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'shelf' } }))
  const clock = mock.clock(on, { now: NOW })
  await openShelf($, clock)
  const searches = argvs.filter(argv => argv[1] === 'search')
  expect(searches.length).toBe(1)
  expect(searches.every(argv => argv.includes('--no-launch'))).toBe(true)
  expect(argvs.filter(argv => argv[1] === 'mcp').every(argv => argv.join(' ') === 'sediment mcp --picker')).toBe(true)
})

test('without the shelf server the pane says how to connect it, and shows nothing to pick', async ($, on) => {
  const { seen, clock } = world(on, { connected: false })
  await openShelf($, clock)
  expect(seen.searches).toEqual([])
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /isn’t connected/ }))?.text).toBe(
      'Claude Code isn’t connected to your shelf. Run this in a terminal, then restart Claude Code:',
    )
    expect((await ui.find({ type: 'Text', text: /claude mcp add/ }))?.text).toBe(
      'claude mcp add --scope user shelf -- sediment mcp --picker',
    )
    expect(await ui.find({ type: 'Input' })).toBeUndefined()
    await ui.unmount()
  }
})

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

test('a sediment from before the picker named its ids says to update', async ($, on) => {
  const { clock } = world(on, { withIds: false })
  await openShelf($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /older/ }))?.text).toBe(
    'This sediment command is older than /shelf. Update Sediment, then open /shelf again.',
  )
  await ui.unmount()
})
