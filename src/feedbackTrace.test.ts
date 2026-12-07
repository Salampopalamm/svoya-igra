import { describe, expect, it } from 'vitest'
import { FeedbackTrace } from './feedbackTrace'
import { answerCorrect, answerWrong, freshState, goToSlide, openCell, selectAnswering, showHint, toggleTimer, viewPlayedCell } from './play'
import { cat, game, q, round, team } from './testing'
import type { LiveState } from './live'

function setup() {
  const first = q(300, { slides: [{ text: 'Один' }, { text: 'Два' }], hints: [{ text: 'Подсказка' }], timerSec: 30 })
  const second = q(500)
  const category = cat('География', [first, second])
  const a = team('Совы', 500), b = team('Лисы', 400)
  const initial = freshState(game([round([category])], [a, b], { playRules: { steal: 'half' } }))
  const cell = { categoryId: category.id, questionId: first.id }
  const trace = new FeedbackTrace()
  const record = (s: LiveState, boundary?: string) => { trace.record(s, 1000, boundary); return s }
  record(initial)
  const opened = record(openCell(initial, cell))
  return { a, b, category, second, trace, record, opened, cell }
}

describe('журнал момента', () => {
  it('сохраняет открытие, правило и обе суммы по завершённому перехвату', () => {
    const { trace, record, opened, a, b } = setup()
    const wrong = record(answerWrong(opened, a.id))
    const steal = record(selectAnswering(wrong, b.id))
    record(answerCorrect(steal, b.id))
    const { report } = trace.capture()
    for (const text of ['География · 300', 'перехвата ½', 'Открыт вопрос', '500 → 200 (-300)', 'Перехват · Лисы', '400 → 550 (+150)', 'Вопрос закрыт']) {
      expect(report).toContain(text)
    }
  })
  it('у нового вопроса свой раздел, расширение доступно отдельно, сохранённый момент неподвижен', () => {
    const { trace, record, opened, a, category, second } = setup()
    const end = record(answerCorrect(opened, a.id))
    const saved = trace.capture()
    record(openCell(end, { categoryId: category.id, questionId: second.id }))
    expect(trace.capture().previous).toBe(saved.report)
    expect(trace.capture().report).not.toContain('300')
    expect(trace.fullText()).toContain(saved.report)
  })
  it('помнит место сбоя и номер слайда после закрытия вопроса', () => {
    const { trace, record, opened, a } = setup()
    const secondSlide = record(goToSlide(opened, 1))
    record(answerCorrect(secondSlide, a.id))
    expect(trace.capture().place).toBe('Раунд → География → 300 → Слайд 2')
  })
  it('повторное открытие сыгранной ячейки начинает другой раздел', () => {
    const { trace, record, opened, a, cell } = setup()
    const end = record(answerCorrect(opened, a.id))
    record(viewPlayedCell(end, cell))
    expect(trace.capture().report).toContain('для просмотра')
    expect(trace.capture().report).not.toContain('+300')
  })
  it('отмена описывает восстановленный счёт и не повторяет старое начисление', () => {
    const { trace, record, opened, a } = setup()
    record(answerCorrect(opened, a.id))
    record(opened, 'Отмена действия')
    expect(trace.capture().report).toContain('Совы 500')
    expect(trace.capture().report).not.toContain('Верно')
  })
  it('фиксирует слайд, подсказку и пуск таймера один раз', () => {
    const { trace, record, opened } = setup()
    const next = record(toggleTimer(record(showHint(record(goToSlide(opened, 1)), 0))))
    record(next)
    expect(trace.capture().report).toContain('Слайд 2')
    expect(trace.capture().report).toContain('Подсказка 1')
    expect(trace.capture().report.match(/Таймер запущен/g)).toHaveLength(1)
  })
  it('возобновляет раздел после перезагрузки и замечает расхождение фактического счёта с журналом', () => {
    const { trace, opened, a } = setup()
    const restored = new FeedbackTrace(structuredClone(trace.sections))
    restored.record(opened, 1500)
    const end = answerCorrect(opened, a.id)
    end.game = { ...end.game, teams: end.game.teams.map(t => t.id === a.id ? { ...t, score: 900 } : t) }
    restored.record(end, 2000)
    expect(restored.capture().report).toContain('Открыт вопрос')
    expect(restored.capture().report).toContain('Фактический счёт · Совы · 900')
  })
})
