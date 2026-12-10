// What the /shelf pane keeps in `$.state`: the one value it draws from.

/** One artifact the pane can pick: a `search` row, as the contract gives it. */
export type ShelfRow = {
  id: string
  /** Its `link`: what `read` takes, and what ↩ inserts when no resource is its own. */
  link: string
  /** Its title, or its file name when it has none: the picker's `name` for it. */
  title: string
  /** Its file name, `search`'s `file_name`: the excerpt starts after it. */
  fileName: string
  /** The day it last changed and its tags, as one muted line. */
  facts: string
  /** The picker's description of it, `title · #tags · day`: the join's tie-break. */
  described: string
}

/** What the pane is showing, beside the field. */
export type ShelfPhase =
  | 'reading'
  | 'ready'
  | 'notRunning'
  | 'missing'
  | 'older'
  | 'failed'

/**
 * Whether Claude Code has the picker server, so ↩ inserts its mention:
 * `connected`; `notConnected`, where ↩ inserts the row's link; `added` once
 * `claude mcp add` has run, for the next session; `notAdded` when it failed.
 */
export type ShelfConnection = 'connected' | 'notConnected' | 'added' | 'notAdded'

export type ShelfView = {
  query: string
  phase: ShelfPhase
  connection: ShelfConnection
  /** The line for `failed`: what `sediment` said went wrong. */
  message: string | null
  /** The Shelf's matches. */
  rows: ShelfRow[]
  /** The Archive's matches, offered behind one row; none for an empty query or an older Sediment. */
  archived: ShelfRow[]
  /** Whether the list shows the Archive's matches, after ↩ on that row, in place of the Shelf's. */
  inArchive: boolean
  /** In the Shelf's list, `rows.length` is the Archive's row. */
  selected: number
  /** The selected row's first words, once read; `""` when it has none past its title. */
  excerpt: { id: string; text: string } | null
}

declare module 'claude-code' {
  interface PluginState {
    'cc-shelf': { view: Shaped<ShelfView> }
  }
}
