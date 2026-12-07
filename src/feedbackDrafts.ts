import Dexie, { type EntityTable } from 'dexie'
import { APP_KEY, BUILD_VERSION, feedbackScreen, issueUrl, type IssueTemplate } from './site'
import { hostTrace, type MomentTrace } from './feedbackTrace'
import { hallDiagnosticsAt, readLastFailure } from './feedbackDiagnostics'
import { preparationAt } from './feedbackPreparation'

export type ReportTopic = 'question' | 'hall' | 'media' | 'preparation' | 'failure' | 'none'

export const BUG_AREAS = {
  score: { label: 'Счёт и правила', topic: 'question', hint: 'Приложи журнал вопроса и укажи, какой результат ожидал.' },
  hall: { label: 'Зал и внешний вид', topic: 'hall', hint: 'Для проблем с видом пригодится снимок окна зала и его размер.' },
  media: { label: 'Видео и звук', topic: 'media', hint: 'Опиши, что было видно или слышно. Сайт сам добавит замеры воспроизведения.' },
  preparation: { label: 'Редактор, мастер и импорт', topic: 'preparation', hint: 'Приложи журнал подготовки. Если проблема зависит от файла, укажи его формат.' },
} as const
export type BugArea = keyof typeof BUG_AREAS

export type FeedbackDraft = MomentTrace & {
  id: string
  at: number
  version: string
  screen: string
  element: string
  hall: boolean
  note: string
  wider: boolean
  status: 'draft' | 'opened' | 'sent'
  issue: string
  viewport: string
  area?: BugArea
  topic?: ReportTopic
  diagnostics?: Partial<Record<Exclude<ReportTopic, 'question' | 'none'>, string>>
}
export const RECHECK_URL = 'https://github.com/Salampopalamm/svoya-igra/issues?q=' +
  encodeURIComponent('is:issue is:open label:проверить')

const store = new Dexie(`${APP_KEY}:feedback`) as Dexie & {
  drafts: EntityTable<FeedbackDraft, 'id'>
  images: EntityTable<{ id: string; blob: Blob }, 'id'>
}
store.version(1).stores({ drafts: 'id,at', images: 'id' })
export const drafts = store.drafts
export const images = store.images

// Снимок и замечание записываются вместе. Удалённый в другой вкладке черновик
// не создаём заново, а при параллельной правке меняем только затронутые поля.
export async function writeDraft(d: FeedbackDraft, original?: FeedbackDraft, image?: Blob) {
  return store.transaction('rw', drafts, images, async () => {
    if (original?.id === d.id) {
      const patch = Object.fromEntries(Object.entries(d).filter(([k, v]) => original[k as keyof FeedbackDraft] !== v))
      const exists = Object.keys(patch).length ? await drafts.update(d.id, patch) : await drafts.get(d.id)
      if (!exists) throw new Error('Черновик уже удалён')
    } else {
      await drafts.add(d)
    }
    if (image) await images.put({ id: d.id, blob: image })
  })
}

export function captureMoment(hash: string): FeedbackDraft {
  const trace = hostTrace(hash)?.capture()
  const hall = hallDiagnosticsAt(hash)
  const failure = readLastFailure()
  const preparation = preparationAt(hash)
  return {
    id: crypto.randomUUID(), at: Date.now(), version: BUILD_VERSION, screen: feedbackScreen(hash),
    note: '', element: '', hall: false, wider: false, status: 'draft', issue: '',
    viewport: `${window.innerWidth} × ${window.innerHeight}`,
    report: trace?.report ?? '', previous: trace?.previous ?? '',
    place: trace?.place ?? preparation.place,
    diagnostics: { ...hall, failure, preparation: preparation.report },
  }
}

export function draftContext(d: FeedbackDraft) {
  return [d.hall ? 'Экран зала (отмечено с пульта)' : d.screen, d.place, d.element,
    !d.hall && d.viewport].filter(Boolean).join(' · ')
}

export function reportText(d: FeedbackDraft) {
  if (d.topic === 'none') return ''
  if (d.topic && d.topic !== 'question') return d.diagnostics?.[d.topic] ?? ''
  return [d.wider && d.previous, d.report].filter(Boolean).join('\n\n')
}

export function analysisReport(d: FeedbackDraft) {
  return [[d.version, draftContext(d)].filter(Boolean).join(' · '),
    d.note && `Заметка: ${d.note}`, reportText(d)].filter(Boolean).join('\n\n')
}

export function topicForArea(d: FeedbackDraft, area: BugArea): ReportTopic {
  const { topic } = BUG_AREAS[area]
  if (topic === 'question') return d.report ? topic : 'none'
  return d.diagnostics?.[topic] ? topic : 'none'
}

const FORMS = {
  'bug.yml': { field: 'actual', prefix: 'Баг' },
  'improvement.yml': { field: 'change', prefix: 'Доработка' },
  'idea.yml': { field: 'feedback', prefix: 'Идея' },
}

export function formLink(d: FeedbackDraft, template: IssueTemplate) {
  const area = template === 'bug.yml' && d.area ? BUG_AREAS[d.area].label : ''
  const context = [draftContext(d), area].filter(Boolean).join(' · ')
  const url = new URL(issueUrl(template, d.version, context))
  const { field, prefix } = FORMS[template]
  const note = d.note.trim()
  if (note) {
    url.searchParams.set(field, note)
    const firstLine = note.split(/\r?\n/, 1)[0].replace(/^\[(Баг|Доработка|Идея)\]\s*/i, '').trim()
    const title = Array.from(firstLine)
    if (title.length) url.searchParams.set('title', `[${prefix}] ${title.slice(0, 100).join('')}${title.length > 100 ? '…' : ''}`)
  }
  const report = template === 'bug.yml' ? reportText(d) : ''
  if (report) url.searchParams.set('trace', report)
  // Длинный журнал остаётся целиком в черновике: его можно скопировать или приложить файлом.
  const manual = !!report && url.href.length > 6500
  if (manual) url.searchParams.delete('trace')
  return { href: url.href, manual }
}

export function removeDraft(id: string) {
  return store.transaction('rw', drafts, images, async () => {
    await images.delete(id)
    await drafts.delete(id)
  })
}

export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
