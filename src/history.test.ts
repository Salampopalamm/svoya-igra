import { describe, expect, it } from 'vitest'
import { expired, lifetime, pruneVersions, sameContent } from './history'
import { game } from './testing'

describe('сохранность игр', () => {
  const source = game([])
  const item = { game: source, id: source.id, date: 100 }
  it('не удаляет даже старые игры без согласия', () => {
    expect(expired([item], false, 100 * lifetime)).toEqual([])
  })
  it('удаляет через 30 суток, но не раньше', () => {
    const limit = 100 + 30 * 24 * 60 * 60 * 1000
    expect(expired([item], true, limit - 1)).toEqual([])
    expect(expired([item], true, limit)).toEqual([item])
  })
  it('оставляет пять новых автоматических и все именованные версии', () => {
    const list = Array.from({ length: 8 }, (_, date) =>
      ({ game: source, id: String(date), gameId: source.id, date, label: date === 0 ? 'Перед игрой' : '' }))
    expect(pruneVersions(list).map(v => v.date)).toEqual([2, 1])
  })
  it('изменение даты само по себе не создаёт версию', () => {
    expect(sameContent(source, { ...source, updatedAt: 123 })).toBe(true)
    expect(sameContent(source, { ...source, title: 'Новое название' })).toBe(false)
  })
})
