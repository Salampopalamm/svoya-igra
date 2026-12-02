import { expect, it } from 'vitest'
import { analysisReport, draftContext, formLink, reportText, type FeedbackDraft } from './feedbackDrafts'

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
