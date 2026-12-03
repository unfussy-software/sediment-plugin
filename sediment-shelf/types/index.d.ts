// What the /shelf pane keeps in `$.state`: the one value it draws from.

/** One artifact the pane can pick: a `search` row joined to the picker's URI. */
export type ShelfRow = {
  id: string
  /** The picker's URI for it, so a pick inserts `@shelf:<uri>`. */
  uri: string
  title: string
  /** Its file name, `search`'s `file_name`: the excerpt starts after it. */
  fileName: string
  /** The day it last changed and its tags, as one muted line. */
  facts: string
}

/** What the pane is showing, beside the field. */
export type ShelfPhase =
  | 'reading'
  | 'ready'
  | 'notConnected'
  | 'notRunning'
  | 'missing'
  | 'older'
  | 'failed'

export type ShelfView = {
  query: string
  phase: ShelfPhase
  /** The line for `failed`: what `sediment` said went wrong. */
  message: string | null
  rows: ShelfRow[]
  selected: number
  /** The selected row's first words, once read; `""` when it has none past its title. */
  excerpt: { id: string; text: string } | null
}

declare module 'claude-code' {
  interface PluginState {
    'sediment-shelf': { view: Shaped<ShelfView> }
  }
}
