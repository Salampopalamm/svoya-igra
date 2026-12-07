import { expect, it } from 'vitest'
import { PreparationTrace, questionPlace } from './feedbackPreparation'

it('сохраняет место и действия для нужного черновика и отделяет импорт', () => {
  const log = new PreparationTrace()
  log.record('#/draft/a', 'Открыт шаг', 1000, { section: '1', place: 'Шаг 2 → Вопросы' })
  log.record('#/draft/a', 'Добавление к вопросу · видео', 2000)
  log.record('', 'Импорт не завершился', 3000)
  expect(log.capture('#/draft/a')).toMatchObject({ place: 'Шаг 2 → Вопросы', report: expect.stringContaining('Добавление к вопросу · видео') })
  expect(log.capture('#/draft/a').report).not.toContain('Импорт')
  expect(log.capture('#/draft/b').report).toBe('')
  expect(log.capture('#/').report).toContain('Импорт не завершился')
})

it('обновляет подпись того же места без нового события и ограничивает длину журнала', () => {
  const log = new PreparationTrace()
  log.record('#/edit/a', 'Открыт вопрос', 1000, { section: 'a', place: 'Раунд → 100' })
  const first = log.capture('#/edit/a')
  log.record('#/edit/a', 'Открыт вопрос', 2000, { section: 'a', place: 'Раунд → 200' })
  expect(log.capture('#/edit/a')).toEqual({ place: 'Раунд → 200', report: first.report })
  for (let i = 0; i < 15; i++) log.record('#/edit/a', `Действие ${i}`, 3000 + i)
  log.record('#/edit/a', 'Действие 14', 5000)
  const lines = log.capture('#/edit/a').report.split('\n')
  expect(lines).toHaveLength(12)
  expect(lines.filter(line => line.endsWith('Действие 14'))).toHaveLength(1)
})

it('составляет место с ценой 0 и слайдами от единицы', () => {
  expect(questionPlace('Раунд 2', 'География', 0, 1)).toBe('Раунд 2 → География → 0 → Слайд 2')
})
