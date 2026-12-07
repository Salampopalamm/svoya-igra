import { useEffect, useRef, useState } from 'react'
import { liveQuery } from 'dexie'
import { BUILD_VERSION, type IssueTemplate } from '../site'
import {
  analysisReport, BUG_AREAS, captureMoment, downloadFile, draftContext, drafts, formLink,
  RECHECK_URL, removeDraft, reportText, topicForArea, writeDraft, type BugArea, type FeedbackDraft, type ReportTopic,
} from '../feedbackDrafts'
import { hostTrace } from '../feedbackTrace'
import FeedbackImage from './FeedbackImage'
import TesterGuide from './TesterGuide'

const BUTTON = 'min-h-11 rounded-lg border border-line bg-bg px-3 text-sm text-white hover:bg-cell'
const FORMS: { template: IssueTemplate; name: string; hint: string }[] = [
  { template: 'bug.yml', name: '🐞 Баг', hint: 'Что-то работает неправильно' },
  { template: 'improvement.yml', name: '🛠 Доработка', hint: 'Сделать удобнее то, что уже есть' },
  { template: 'idea.yml', name: '💡 Идея на будущее', hint: 'Добавить новую возможность' },
]

// Под прозрачным слоем ищем саму кнопку или поле, даже если указатель попал на значок внутри.
function elementAt(x: number, y: number) {
  const hit = document.elementsFromPoint(x, y).find(el => !el.closest('[data-feedback]'))
  if (!hit || hit === document.body || hit === document.documentElement) return
  return hit.closest('button, a, input, select, textarea, [role="button"], label') ?? hit
}

function elementName(el: Element) {
  const field = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
  const label = el.getAttribute('aria-label') || (field && el.labels?.[0]?.textContent) ||
    el.getAttribute('alt') || el.getAttribute('placeholder') ||
    (!field && (el.childElementCount === 0 || el.matches('button, a, label, [role="button"]')) && el.textContent) ||
    el.getAttribute('title') || (field ? 'Поле ввода' : 'Область экрана')
  return label.replace(/\s+/g, ' ').trim().slice(0, 100)
}

function Feedback({ hash }: { hash: string }) {
  const [mode, setMode] = useState<'closed' | 'menu' | 'pick'>('closed')
  const [draft, setDraft] = useState<FeedbackDraft>()
  const base = useRef<FeedbackDraft>(undefined)
  const [list, setList] = useState<FeedbackDraft[]>([])
  const [error, setError] = useState('')
  const [archived, setArchived] = useState(false)
  const [quick, setQuick] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [rect, setRect] = useState<DOMRect>()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const sub = liveQuery(() => drafts.orderBy('at').reverse().toArray()).subscribe({
      next: setList, error: () => setError('Не удалось прочитать список черновиков в этом браузере.'),
    })
    return () => sub.unsubscribe()
  }, [])

  function change(patch: Partial<FeedbackDraft>) {
    setCopied(false)
    setDraft(d => d && { ...d, ...patch })
  }

  async function save(d: FeedbackDraft, image?: Blob) {
    await writeDraft(d, base.current, image)
    base.current = d
  }

  async function act(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch { setError('Браузер не сохранил изменение. Скопируйте заметку или скачайте журнал и попробуйте снова.') }
    finally { setBusy(false) }
  }

  function open(remember: boolean) {
    const d = captureMoment(hash)
    base.current = undefined
    setDraft(d)
    setArchived(false)
    setQuick(remember)
    setCopied(false)
    setError('')
    setMode('menu')
    if (remember) void act(() => save(d))
  }

  function close() {
    if (!draft || (!base.current && !draft.note && !draft.element && !draft.hall && !draft.area && !draft.topic)) { setMode('closed'); return }
    void act(async () => { await save(draft); setMode('closed') })
  }
  const closeRef = useRef(close)
  useEffect(() => { closeRef.current = close })

  useEffect(() => {
    if (mode === 'closed') return
    const menu = dialog.current
    if (mode === 'menu') menu?.showModal()
    else cancel.current?.focus()
    // Пока тестировщик выбирает элемент или анкету, клавиши не должны управлять партией.
    function onKey(event: KeyboardEvent) {
      event.stopImmediatePropagation()
      if (event.key === 'Escape') {
        event.preventDefault()
        if (mode === 'pick') setMode('menu')
        else closeRef.current()
      } else if (mode === 'pick' && event.key === 'Tab') {
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey, true)
    const opener = trigger.current
    return () => {
      window.removeEventListener('keydown', onKey, true)
      menu?.close()
      opener?.focus({ preventScroll: true })
    }
  }, [mode])

  return (
    <div data-feedback className="pointer-events-auto">
      <button ref={trigger} type="button" hidden={mode === 'pick'} className={BUTTON} aria-haspopup="dialog" onClick={() => open(true)}>Запомнить момент</button>
      <button type="button" hidden={mode === 'pick'} className={BUTTON} aria-haspopup="dialog" onClick={() => open(false)}>Оставить замечание</button>
      {mode === 'menu' && draft && (
        <dialog ref={dialog} aria-labelledby="feedback-heading" className="fixed inset-0 m-auto max-h-[90dvh] w-[30rem] max-w-[calc(100%-2rem)] overflow-y-auto rounded-xl border border-line bg-bg p-5 text-white shadow-xl backdrop:bg-black/50">
          <h2 id="feedback-heading" className="text-lg font-bold">{quick ? 'Момент игры' : 'Замечание тестировщика'}</h2>
          {error && <p role="alert" className="my-2 text-amber-300">{error}</p>}
          <p className="mt-2 break-words text-sm text-muted">{draftContext(draft)} · {new Date(draft.at).toLocaleString('ru-RU')}{draft.version && ` · ${draft.version}`}</p>
          <label className="mt-3 block text-sm">Короткая заметка
            <textarea rows={2} maxLength={480} value={draft.note} readOnly={busy && !quick} onChange={e => change({ note: e.target.value })}
              className="mt-1 block w-full rounded border border-line bg-cell p-2" placeholder="Что заметили во время игры?" />
          </label>
          <fieldset disabled={busy}>
          {quick && <p role="status" className="mt-1 text-sm text-muted">{busy ? 'Сохраняем…' : error ? '' :
            draft.report ? 'Журнал вопроса сохранён в черновике.' : 'Момент сохранён в черновике.'}</p>}
          <button type="button" className={`${BUTTON} my-2`} onClick={() => void act(async () => {
            await save(draft); setMode('closed')
          })}>Сохранить и продолжить игру</button>
          {quick && <button type="button" className={BUTTON} onClick={() => setQuick(false)}>Подробнее и отправка</button>}
          {!quick && <>
          {draft.screen === 'Пульт ведущего' && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.hall} onChange={e => change({ hall: e.target.checked, element: '' })} />
              Замечание об экране зала
            </label>
          )}
          {!draft.hall && !archived && <button type="button" className={`${BUTTON} my-2`} onClick={() => {
            setRect(undefined)
            setMode('pick')
          }}>{draft.element ? 'Выбрать другой элемент' : 'Указать элемент на экране'}</button>}
          <details className="my-2">
            <summary className="min-h-11 cursor-pointer py-2">Журнал и диагностика</summary>
            <label className="mb-2 block text-sm">Тип проблемы
              <select value={draft.area ?? ''} onChange={event => {
                const area = event.target.value as BugArea | ''
                change(area ? { area, topic: topicForArea(draft, area) } : { area: undefined, topic: undefined })
              }} className="mt-1 block min-h-11 w-full rounded border border-line bg-cell p-2">
                <option value="">Не выбрано</option>
                {(Object.keys(BUG_AREAS) as BugArea[]).map(area => <option key={area} value={area}>{BUG_AREAS[area].label}</option>)}
              </select>
            </label>
            {draft.area && <p className="mb-2 text-sm text-muted">{BUG_AREAS[draft.area].hint}</p>}
            <label className="block text-sm">Что приложить к багу
              <select value={draft.topic ?? (draft.report ? 'question' : 'none')} onChange={event => change({ topic: event.target.value as ReportTopic })}
                className="mt-1 block min-h-11 w-full rounded border border-line bg-cell p-2">
                {draft.report && <option value="question">Журнал вопроса</option>}
                {draft.diagnostics?.hall && <option value="hall">Связь с залом и размер окна</option>}
                {draft.diagnostics?.media && <option value="media">Видео и звук</option>}
                {draft.diagnostics?.preparation && <option value="preparation">Журнал подготовки игры</option>}
                {draft.diagnostics?.failure && <option value="failure">Последний сбой сайта</option>}
                <option value="none">Без диагностики</option>
              </select>
            </label>
            {(!draft.topic || draft.topic === 'question') && draft.previous && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.wider}
              onChange={e => change({ wider: e.target.checked })} /> Добавить предыдущий раздел</label>}
            {reportText(draft) ? <pre className="my-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-cell p-2 text-xs">{reportText(draft)}</pre> :
              <p className="my-2 text-sm text-muted">Сейчас к анкете будет приложена только заметка с данными экрана и версии.</p>}
            <button type="button" className={BUTTON} onClick={async () => {
              try { await navigator.clipboard.writeText(analysisReport(draft)); setCopied(true) }
              catch { setError('Браузер не разрешил копирование. Можно скачать отчёт.') }
            }}>{copied ? 'Отчёт скопирован' : 'Скопировать для разбора'}</button>
            <button type="button" className={BUTTON} onClick={() => downloadFile(new Blob([analysisReport(draft)], { type: 'text/plain;charset=utf-8' }), 'отчёт-о-замечании.txt')}>Скачать отчёт</button>
          </details>
          <FeedbackImage key={draft.id} id={draft.id} onError={setError} save={async blob => {
            setBusy(true)
            try { await save(draft, blob) }
            finally { setBusy(false) }
          }} />
          <p className="mt-3 text-sm text-muted">Выберите анкету. Она откроется на GitHub.</p>
          {formLink(draft, 'bug.yml').manual && <p className="text-sm text-amber-300">Отчёт слишком длинный для ссылки. Скачайте его выше и приложите к багу.</p>}
          <div className="my-3 grid gap-2">
            {FORMS.map(({ template, name, hint }) => (
              <a key={template} href={formLink(draft, template).href} target="_blank" rel="noopener noreferrer"
                className={`${BUTTON} flex flex-col justify-center py-2`} onClick={e => {
                  if (busy) { e.preventDefault(); return }
                  const next = { ...draft, status: draft.status === 'sent' ? 'sent' as const : 'opened' as const }
                  void act(async () => { await save(next); setDraft(next) })
                }}>
                <strong>{name}</strong><span className="text-xs text-muted">{hint}</span>
              </a>
            ))}
          </div>
          {draft.status !== 'draft' && <div className="my-2">
            <label className="block text-sm">Ссылка на созданное замечание (по желанию)
              <input className="mt-1 block w-full rounded border border-line bg-cell p-2" type="url"
                value={draft.issue} onChange={e => change({ issue: e.target.value })} />
            </label>
            <button type="button" className={BUTTON} onClick={() => void act(async () => {
              const next = { ...draft, status: 'sent' as const }; await save(next); setDraft(next)
            })}>{draft.status === 'sent' ? 'Отправлено · сохранить ссылку' : 'Уже отправил'}</button>
          </div>}
          <details className="my-2">
            <summary className="min-h-11 cursor-pointer py-2">Мои замечания на этом устройстве · {list.length}</summary>
            {list.map(d => <div key={d.id} className="flex items-center justify-between gap-1 border-t border-line">
              <button type="button" className="min-h-11 min-w-0 flex-1 py-2 text-left text-sm" onClick={() => void act(async () => {
                if (d.id === draft.id) return
                if (base.current || draft.note || draft.element || draft.hall || draft.area || draft.topic) await save(draft)
                base.current = d; setDraft(d); setArchived(true); setCopied(false)
                dialog.current?.scrollTo({ top: 0 })
              })}>
                <span className="block truncate">{d.note || d.screen}</span>
                <small>{new Date(d.at).toLocaleString('ru-RU')} · {{ draft: 'Черновик', opened: 'Открыта анкета', sent: 'Отправлено' }[d.status]}</small>
              </button>
              <button type="button" className={BUTTON} onClick={() => void act(async () => {
                if (!window.confirm('Удалить этот черновик вместе со снимком с устройства?')) return
                await removeDraft(d.id)
                if (d.id === draft.id) open(false)
              })}>Удалить</button>
            </div>)}
          </details>
          <a className={`${BUTTON} inline-flex items-center`} href={RECHECK_URL} target="_blank" rel="noopener noreferrer">Что перепроверить</a>
          {hostTrace(hash) && <button className={BUTTON} type="button" onClick={() => {
            const full = hostTrace(hash)?.fullText()
            if (full) downloadFile(new Blob([full], { type: 'text/plain;charset=utf-8' }), 'журнал-пульта.txt')
          }}>Скачать историю пульта</button>}
          <button type="button" className={BUTTON} onClick={close}>Закрыть</button>
          </>}
          </fieldset>
        </dialog>
      )}
      {mode === 'pick' && (
        <div className="fixed inset-0 z-10 cursor-crosshair" onPointerMove={e => {
          setRect(elementAt(e.clientX, e.clientY)?.getBoundingClientRect())
        }} onClick={e => {
          const target = elementAt(e.clientX, e.clientY)
          if (target) { change({ element: elementName(target) }); setMode('menu') }
        }}>
          {rect && <div className="pointer-events-none fixed rounded outline-2 outline-amber-400" style={{
            left: rect.left, top: rect.top, width: rect.width, height: rect.height,
          }} />}
          <div className="absolute bottom-2 left-2 flex items-center gap-3 rounded-lg bg-bg px-3 text-sm text-white shadow-lg"
            onPointerMove={e => { e.stopPropagation(); setRect(undefined) }} onClick={e => e.stopPropagation()}>
            Нажмите на нужный элемент
            <button ref={cancel} type="button" className={BUTTON} onClick={() => setMode('menu')}>Отмена</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function DevBadge() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return (
    <div data-feedback className="pointer-events-none fixed right-2 bottom-2 left-2 z-[60] flex flex-wrap items-center gap-2">
      <div aria-hidden className="rounded-md bg-[#e5484d] px-2 py-0.5 font-sans text-xs font-bold tracking-widest text-white">
        DEV · тестовая версия{BUILD_VERSION ? ` · ${BUILD_VERSION}` : ''}
      </div>
      {hash !== '#/screen' && (
        <>
          <TesterGuide key={`guide:${hash}`} />
          <Feedback key={hash} hash={hash} />
        </>
      )}
    </div>
  )
}
