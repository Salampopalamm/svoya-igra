import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatTime, partySummary, hasSavedState, loadRehearsal, loadState, newTimer, pauseTimer, restoreRehearsal, saveRehearsal, saveState, startTimer, timeLeft } from './live'
import { mergeProgress } from './game'
import { freshState } from './play'
import { APP_KEY } from './site'
import { cat, game, q, round, team } from './testing'
import { clampSize, itemVar } from './theme'

describe('сохранение хода партии', () => {
  const entries: Record<string, string> = {}
  const setItem = vi.fn((key: string, value: string) => { entries[key] = value })
  const state = freshState(game([round([cat('Тема', [q(100, { played: true })])])], [team('А', 100)]))
  const noSpace = () => { throw new DOMException('Нет места', 'QuotaExceededError') }

  beforeEach(() => {
    setItem.mockReset()
    vi.stubGlobal('localStorage', Object.assign(entries, {
      getItem: (key: string) => entries[key] ?? null,
      setItem,
      removeItem: (key: string) => { delete entries[key] },
    }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    for (const key of Object.keys(entries)) delete entries[key]
  })

  it('пустая партия открывается сразу, первый вопрос без баллов уже можно продолжить', () => {
    const clean = freshState(game([round([cat('Тема', [q(100)])])]))
    saveState(clean)
    expect(partySummary(clean.game.id)).toBeNull()
    saveState({ ...clean, current: { categoryId: 'c', questionId: 'q' } })
    expect(partySummary(clean.game.id)?.played).toBe(0)
    saveState(state)
    expect(partySummary(state.game.id)?.played).toBe(1)
  })

  it('ошибка записи оставляет прежние партии и копии для репетиции', () => {
    saveState(state)
    saveRehearsal(state)
    const another = { ...state, game: { ...state.game, id: 'другая' } }
    setItem.mockImplementation(noSpace)
    expect(saveState(another)).toBe(false)
    expect(loadState(state.game.id)?.game?.id).toBe(state.game.id)
    expect(loadRehearsal(state.game.id)).toEqual(state)
    expect(saveRehearsal(another)).toBe(false)
  })

  it('репетиция подтверждает запись исходной партии только при успехе', () => {
    expect(saveRehearsal(state)).toBe(true)
    setItem.mockImplementation(noSpace)
    expect(saveRehearsal({ ...state, screenHidden: true })).toBe(false)
    expect(loadRehearsal(state.game.id)).toEqual(state)
  })

  it('сохраняет счёт и сыгранные ячейки без текстов вопросов', () => {
    expect(saveState(state)).toBe(true)
    expect(setItem.mock.lastCall?.[1]).not.toContain('Вопрос за 100')
    const saved = loadState(state.game.id)!
    const category = state.game.rounds[0].categories[0]
    const question = { ...category.questions[0], played: false, slides: [{ text: 'Исправленный вопрос' }] }
    const content = { ...state.game, rounds: [round([cat('Новая тема', [question])])], teams: [{ ...state.game.teams[0], score: 0 }] }
    const restored = mergeProgress(content, saved.game!)
    expect(restored.teams[0].score).toBe(100)
    expect(restored.rounds[0].categories[0].questions[0]).toEqual({ ...question, played: true })
    expect(hasSavedState(state.game.id)).toBe(true)
  })

  it('после ошибки выхода из репетиции можно повторить и вернуть исходный счёт', () => {
    saveRehearsal(state)
    saveState({ ...state, rehearsal: true, game: { ...state.game, teams: [team('А', 900)] } })
    setItem.mockImplementationOnce(noSpace)
    expect(restoreRehearsal(state.game.id)).toBeNull()
    expect(loadRehearsal(state.game.id)).toEqual(state)
    expect(loadState(state.game.id)?.rehearsal).toBe(true)
    expect(restoreRehearsal(state.game.id)).toEqual({ ...state, rehearsal: false })
    expect(loadState(state.game.id)?.game.teams).toEqual([{ id: state.game.teams[0].id, score: 100 }])
    expect(loadRehearsal(state.game.id)).toBeNull()
  })

  it('читает старую партию даже при нехватке места для переноса', () => {
    const key = APP_KEY + ':live:v2'
    entries[key] = JSON.stringify(state)
    setItem.mockImplementation(noSpace)
    expect(loadState(state.game.id)).toEqual(state)
    expect(entries[key]).toBeDefined()
    expect(hasSavedState(state.game.id)).toBe(true)
  })
})

describe('таймер вопроса', () => {
  it('у вопроса без времени таймера нет', () => {
    expect(newTimer(undefined)).toBeNull()
    expect(newTimer(0)).toBeNull()
  })
  it('пуск, пауза, продолжение — остаток считается верно', () => {
    let t = newTimer(30)!
    expect(timeLeft(t, 0)).toBe(30_000)
    t = startTimer(t, 1_000) // пустили в 1 с
    expect(timeLeft(t, 11_000)).toBe(20_000) // прошло 10 с
    t = pauseTimer(t, 11_000)
    expect(timeLeft(t, 99_000)).toBe(20_000) // на паузе время стоит
    t = startTimer(t, 100_000)
    expect(timeLeft(t, 105_000)).toBe(15_000)
    expect(timeLeft(t, 200_000)).toBe(0) // не уходит в минус
  })
  it('время вышло — следующий пуск начинает сначала', () => {
    const over = pauseTimer(startTimer(newTimer(10)!, 0), 50_000)
    expect(timeLeft(startTimer(over, 60_000), 60_000)).toBe(10_000)
  })
  it('время словами: 0:00 появляется ровно в конце', () => {
    expect([formatTime(75_000), formatTime(500), formatTime(0), formatTime(9_001)]).toEqual(['1:15', '0:01', '0:00', '0:10'])
  })
})

describe('размеры в зале', () => {
  it('размер — от 50 до 200 %, шагом 10', () => {
    expect([12, 155, 154, 999, 100].map(clampSize)).toEqual([50, 160, 150, 200, 100])
  })
  it('имя CSS-переменной без недопустимых знаков', () => {
    expect(itemVar('cell:q-1')).toBe('--i-cell_q-1')
  })
})
