import { expect, it } from 'vitest'
import { analysisReport, draftContext, formLink, reportText, topicForArea, type FeedbackDraft } from './feedbackDrafts'

const draft: FeedbackDraft = {
  id: '1', at: 1, screen: 'Пульт ведущего', hall: false, element: 'Таймер', viewport: '1280 × 720',
  version: '01.12 · abc', note: 'Пауза & запуск', status: 'draft', issue: '', wider: false,
  previous: 'Предыдущий вопрос', report: 'Открыт вопрос',
}

it('отдаёт каждой анкете свою заметку, короткий журнал прикладывает к багу', () => {
  for (const [template, field] of [['bug.yml', 'actual'], ['idea.yml', 'feedback'], ['improvement.yml', 'change']] as const) {
    const url = new URL(formLink(draft, template).href)
    expect(url.searchParams.get(field)).toBe(draft.note)
    expect(url.searchParams.get('version')).toBe(draft.version)
    expect(url.searchParams.get('trace')).toBe(template === 'bug.yml' ? draft.report : null)
  }
})
it('длинный отчёт можно скачать целиком, ссылка остаётся короткой', () => {
  const long = { ...draft, wider: true, report: 'Подсказка\n'.repeat(1000) }
  const link = formLink(long, 'bug.yml')
  expect(link.manual).toBe(true)
  expect(new URL(link.href).searchParams.has('trace')).toBe(false)
  expect(reportText(long)).toBe(long.previous + '\n\n' + long.report)
})
it('для зала указывает источник замечания и не подставляет размер окна пульта', () => {
  expect(draftContext(draft)).toContain('1280 × 720')
  expect(draftContext({ ...draft, hall: true, element: '' })).toBe('Экран зала (отмечено с пульта)')
})

it('готовый текст для анализа содержит версию и заметку, предыдущий вопрос добавляется по запросу', () => {
  expect(analysisReport(draft)).toContain('01.12 · abc · Пульт ведущего')
  expect(analysisReport(draft)).toContain('Заметка: Пауза & запуск\n\nОткрыт вопрос')
  expect(analysisReport(draft)).not.toContain(draft.previous)
  expect(analysisReport({ ...draft, wider: true })).toContain(draft.previous)
})

it('передаёт в анкету только выбранный раздел диагностики', () => {
  const withDiagnostics = { ...draft, wider: true, diagnostics: { hall: 'Зал получил состояние', media: 'Видео играет', failure: 'Ошибка' } }
  for (const topic of ['hall', 'media', 'failure', 'none'] as const) {
    const selected = { ...withDiagnostics, topic }
    const expected = topic === 'none' ? null : withDiagnostics.diagnostics[topic]
    expect(new URL(formLink(selected, 'bug.yml').href).searchParams.get('trace')).toBe(expected)
    expect(analysisReport(selected)).not.toContain(draft.report)
    expect(new URL(formLink(selected, 'idea.yml').href).searchParams.get('trace')).toBeNull()
  }
})

it('берёт заголовок из первой строки без повторного префикса, оставляет заметку целиком', () => {
  const note = '[Баг] В зале не запускается видео\nОткрыл второй слайд'
  const { searchParams } = new URL(formLink({ ...draft, note }, 'bug.yml').href)
  expect(searchParams.get('title')).toBe('[Баг] В зале не запускается видео')
  expect(searchParams.get('actual')).toBe(note)
  expect(new URL(formLink({ ...draft, note: '   ' }, 'idea.yml').href).searchParams.has('title')).toBe(false)
})

it('передаёт сохранённое место даже без отчёта, а тип проблемы только в анкету бага', () => {
  const selected: FeedbackDraft = { ...draft, place: 'Раунд 2 → География → 300 → Слайд 2', topic: 'none', area: 'hall' }
  const bug = new URL(formLink(selected, 'bug.yml').href).searchParams
  expect(bug.get('context')).toContain('Раунд 2 → География → 300 → Слайд 2')
  expect(bug.get('context')).toContain('Зал и внешний вид')
  expect(bug.has('trace')).toBe(false)
  expect(new URL(formLink(selected, 'idea.yml').href).searchParams.get('context')).not.toContain('Зал и внешний вид')
})

it('выбор редактора и импорта подставляет журнал подготовки, если он есть', () => {
  expect(topicForArea(draft, 'preparation')).toBe('none')
  const withLog = { ...draft, diagnostics: { preparation: 'Импорт не завершился' } }
  const topic = topicForArea(withLog, 'preparation')
  expect(topic).toBe('preparation')
  expect(reportText({ ...withLog, topic })).toBe('Импорт не завершился')
})
