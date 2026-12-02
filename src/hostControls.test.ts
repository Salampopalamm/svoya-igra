import { describe, expect, it } from 'vitest'
import { CONTROL_GROUPS, CONTROL_NAMES, quickHostControls, searchHostControls } from './hostControls'
import { freshState, openCell } from './play'
import { cat, game, q, round } from './testing'

describe('настройки пульта', () => {
  it('каждая кнопка находится в одном модуле или в справке', () => {
    const ids = CONTROL_GROUPS.flatMap((group) => group.ids)
    expect([...ids, 'how-to'].sort()).toEqual(Object.keys(CONTROL_NAMES).sort())
  })

  it('находит настройки из разных модулей по слову «проектор»', () => {
    expect(searchHostControls('  ПРОЕКТОР ')).toEqual(['open-screen', 'sizes'])
  })

  it('учитывает все слова запроса и буквы е и ё', () => {
    expect(searchHostControls('ЖУРНАЛ СЧЕТ')).toEqual(['log'])
    expect(searchHostControls('звук таймер')).toEqual(['timer-sound'])
    expect(searchHostControls('несуществующая настройка')).toEqual([])
  })
})

describe('быстрые действия пульта', () => {
  const question = q(100)
  const category = cat('Тема', [question])
  const board = game([round([category])])
  const fresh = freshState(board)

  it('до партии предлагает открыть зал и начать репетицию', () => {
    expect(quickHostControls(fresh)).toEqual(['open-screen', 'rehearsal'])
  })

  it('с открытым вопросом и после перезагрузки партии предлагает скрыть зал и открыть журнал', () => {
    const opened = openCell(fresh, { categoryId: category.id, questionId: question.id })
    const restored = freshState(game([round([cat('Тема', [{ ...question, played: true }])])]))
    expect(quickHostControls(opened)).toEqual(['hide-screen', 'log'])
    expect(quickHostControls(restored)).toEqual(['hide-screen', 'log'])
  })

  it('в репетиции оставляет под рукой кнопку завершения репетиции', () => {
    const opened = openCell(fresh, { categoryId: category.id, questionId: question.id })
    expect(quickHostControls({ ...opened, rehearsal: true })).toEqual(['open-screen', 'rehearsal'])
  })
})
