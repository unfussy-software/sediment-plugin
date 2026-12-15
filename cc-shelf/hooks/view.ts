// The pane's view as values: what it starts as, and how ↑ ↓ move it.
// Pure, so the tests read it directly: the kit can't press a key into a
// pane, which `ui.key` hears from the terminal alone.
//
// The Shelf is eager, the Archive lazy: the Shelf's matches show, then one
// row that offers the Archive's (`offersArchive`). ↩ on it shows the
// Archive's matches in their place (`inArchive`), and ⎋ comes back.

import type { ShelfRow, ShelfView } from '../types'

export const EMPTY: ShelfView = {
  query: '',
  phase: 'reading',
  connection: 'connected',
  message: null,
  rows: [],
  archived: [],
  inArchive: false,
  selected: 0,
  excerpt: null,
}

/** The artifacts the pane lists now: the Shelf's matches, or the Archive's. */
export function shown(view: ShelfView): ShelfRow[] {
  return view.inArchive ? view.archived : view.rows
}

/** Whether the Shelf's list ends with the row that opens the Archive's matches. */
export function offersArchive(view: ShelfView): boolean {
  return !view.inArchive && view.archived.length > 0
}

/** How many rows ↑ ↓ walk: the artifacts listed, and the Archive's row after them. */
export function selectable(view: ShelfView): number {
  return shown(view).length + (offersArchive(view) ? 1 : 0)
}

/** Whether the selection is on the Archive's row. */
export function onArchiveRow(view: ShelfView): boolean {
  return offersArchive(view) && view.selected === view.rows.length
}

/** The artifact selected; nothing on the Archive's row. */
export function selectedRow(view: ShelfView): ShelfRow | undefined {
  return shown(view)[view.selected]
}

/** The Archive's matches in the list's place, the first selected. */
export function intoArchive(view: ShelfView): ShelfView {
  return { ...view, inArchive: true, selected: 0, excerpt: null }
}

/**
 * What ⎋ makes of the view: in the Archive's matches, the Shelf's back, the
 * selection on the Archive's row it left by and the query kept; in the
 * Shelf's, nothing, and the key goes on to close the pane.
 */
export function afterEscape(view: ShelfView): ShelfView | undefined {
  return view.inArchive ? { ...view, inArchive: false, selected: view.rows.length, excerpt: null } : undefined
}

/**
 * The view with the selection `step` rows on, held at the first and last
 * row; the same view when it can't move, so nothing redraws.
 */
export function stepped(view: ShelfView, step: number): ShelfView {
  const last = Math.max(selectable(view) - 1, 0)
  const selected = Math.min(Math.max(view.selected + step, 0), last)
  return selected === view.selected ? view : { ...view, selected }
}

/** The first row to draw so the selected one shows in `room` rows. */
export function firstShown(view: ShelfView, room: number): number {
  const latest = Math.max(selectable(view) - room, 0)
  return Math.min(Math.max(view.selected - room + 1, 0), latest)
}

/**
 * `text` cut to `room` cells with `…` at the end; `""` when not even one
 * letter and the `…` fit. A cell per character, as the shelf's titles and
 * tags mostly are: a wide character only cuts a little early.
 */
export function fitted(text: string, room: number): string {
  const characters = [...text]
  if (characters.length <= room) return text
  if (room < 2) return ''
  return `${characters.slice(0, room - 1).join('').trimEnd()}…`
}
