// The pane's view as values: what it starts as, and how ↑ ↓ move it.
// Pure, so the tests read it directly: the kit can't press a key into a
// pane, which `ui.key` hears from the terminal alone.

import type { ShelfView } from '../types'

export const EMPTY: ShelfView = {
  query: '',
  phase: 'reading',
  connection: 'connected',
  message: null,
  rows: [],
  selected: 0,
  excerpt: null,
}

/**
 * The view with the selection `step` rows on, held at the first and last
 * row; the same view when it can't move, so nothing redraws.
 */
export function stepped(view: ShelfView, step: number): ShelfView {
  const last = Math.max(view.rows.length - 1, 0)
  const selected = Math.min(Math.max(view.selected + step, 0), last)
  return selected === view.selected ? view : { ...view, selected }
}

/** The first row to draw so the selected one shows in `room` rows. */
export function firstShown(view: ShelfView, room: number): number {
  const latest = Math.max(view.rows.length - room, 0)
  return Math.min(Math.max(view.selected - room + 1, 0), latest)
}
