import type { Room } from './types'

/** Snaps a token centre so a size×size token lines up with the grid cells. */
export function snapToGrid(room: Pick<Room, 'grid_size' | 'grid_offset_x' | 'grid_offset_y'>, size: number, x: number, y: number) {
  const g = room.grid_size
  const s = Math.max(1, size) // tiny creatures still occupy a full cell for snapping
  const snap = (v: number, off: number) => off + (Math.round((v - off) / g - s / 2) + s / 2) * g
  return { x: snap(x, room.grid_offset_x), y: snap(y, room.grid_offset_y) }
}

/** D&D 5e default movement rule: diagonals cost the same as straight moves (5 ft per square). */
export function distanceFeet(gridSize: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = Math.abs(x2 - x1) / gridSize
  const dy = Math.abs(y2 - y1) / gridSize
  return Math.round(Math.max(dx, dy)) * 5
}

export const SIZE_OPTIONS: { value: number; label: string }[] = [
  { value: 0.5, label: 'Miúdo' },
  { value: 1, label: 'Pequeno / Médio' },
  { value: 2, label: 'Grande' },
  { value: 3, label: 'Enorme' },
  { value: 4, label: 'Imenso' },
]
