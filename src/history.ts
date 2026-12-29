import type { Game } from './types'

export type Snapshot = { id: string; gameId: string; game: Game; date: number; label: string }
export type TrashItem = { id: string; game: Game; date: number }
export const lifetime = 30 * 86400000

export function expired(items: TrashItem[], enabled: boolean, now: number) {
  return enabled ? items.filter(item => item.date + lifetime <= now) : []
}

export function pruneVersions(items: Snapshot[]) {
  return items.filter(v => !v.label).sort((a,b) => b.date - a.date).slice(5)
}

export function sameContent(a: Game, b: Game) {
  return JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 })
}
