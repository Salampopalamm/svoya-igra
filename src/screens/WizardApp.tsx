import { useCallback, useEffect, useRef, useState } from 'react'
import { addMediaFile, deleteUnusedMedia, DraftChangedError, finishDraft, getDraft, saveDraft } from '../db'
import { locatePreparation, notePreparation, preparationMedia } from '../feedbackPreparation'
import { MAX_QUESTIONS, MAX_TEAMS } from '../game'
import { canAddPicture, contentMedia, MAX_PICTURES } from '../pictures'
import { plural } from '../plural'
import ThemeEditor from '../components/ThemeEditor'
import {
  DRAFT_STEPS,
  draftMedia,
  draftStep,
  draftTheme,
  emptyRow,
  gameFromDraft,
  hasDraftChanges,
  isRowEmpty,
  newDraft,
  parseTable,
  problemText,
  rowProblems,
  templateCsv,
  type Draft,
  type Row,
  type StoredDraft,
} from '../wizard'

const field =
  'h-11 min-w-0 rounded-lg border border-line bg-bg px-3 text-sm text-white placeholder:text-muted/60 focus:border-white focus:outline-none'
const ghostButton = 'h-11 rounded-lg border border-line px-4 text-sm hover:bg-cell disabled:opacity-40'
const bigButton = 'h-12 rounded-lg px-5'

// Мастер «Создать игру» (#/new): название → вопросы таблицей (макет «Wizard») → команды.
// Черновик сохраняется в браузере, пока игра не создана.
export default function WizardApp({ draftId }: { draftId: string }) {
  const [draft, setDraft] = useState<StoredDraft | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    getDraft(draftId).then(
      (saved) => { if (active) setDraft(saved ?? null) },
      () => {
        if (!active) return
        notePreparation('Не удалось открыть черновик', `#/draft/${encodeURIComponent(draftId)}`)
        setFailed(true)
      },
    )
    return () => { active = false }
  }, [draftId])

  if (draft !== undefined) return <Wizard draftId={draftId} storedDraft={draft} />
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg text-white">
      <p role={failed ? 'alert' : 'status'}>{failed ? 'Не удалось открыть черновик. Попробуйте обновить страницу.' : 'Открываю черновик…'}</p>
      <a href="#/" className="text-muted hover:text-white">← Мои игры</a>
    </div>
  )
}

function Wizard({ draftId, storedDraft }: { draftId: string; storedDraft: StoredDraft | null }) {
  const [draft, setDraft] = useState<Draft>(() => storedDraft ?? newDraft())
  const [draftError, setDraftError] = useState<'storage' | 'changed' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [action, setAction] = useState<'exit' | 'create' | 'download' | null>(null)
  const [uploads, setUploads] = useState(0)
  const [savedDraft, setSavedDraft] = useState(draft)
  const lastSaved = useRef(draft)
  const savedAt = useRef(storedDraft?.updatedAt)
  const pending = useRef(Promise.resolve(true))
  const busy = action !== null || uploads > 0
  const step = draftStep(draft)
  const hash = `#/draft/${encodeURIComponent(draftId)}`
  useEffect(() => {
    const place = `Шаг ${step + 1} → ${DRAFT_STEPS[step]}`
    locatePreparation(hash, String(step), place, `Открыт шаг мастера · ${DRAFT_STEPS[step]}`)
  }, [hash, step])

  const persistDraft = useCallback((snapshot: Draft) => {
    const write = pending.current.then(async () => {
      if (snapshot === lastSaved.current) return true
      try {
        savedAt.current = await saveDraft(draftId, snapshot, savedAt.current)
      } catch (error) {
        notePreparation(error instanceof DraftChangedError ? 'Черновик изменён в другой вкладке' : 'Браузер не смог сохранить черновик', hash)
        setDraftError(error instanceof DraftChangedError ? 'changed' : 'storage')
        return false
      }
      const currentIds = new Set(draftMedia(snapshot).map((m) => m.id))
      // Старые файлы ещё нужны, пока браузер не записал новую версию черновика.
      const removed = draftMedia(lastSaved.current).map((m) => m.id).filter((id) => !currentIds.has(id))
      if (removed.length) void deleteUnusedMedia(removed).catch(() => undefined)
      lastSaved.current = snapshot
      setSavedDraft(snapshot)
      setDraftError(null)
      notePreparation('Черновик сохранён', hash)
      return true
    })
    pending.current = write
    return write
  }, [draftId, hash])

  useEffect(() => {
    if (draft !== lastSaved.current) void persistDraft(draft)
  }, [draft, persistDraft])

  useEffect(() => {
    if (draft === savedDraft && !busy) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft, savedDraft, busy])

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const setStep = (next: number) => update({ step: next })
  const filledRows = draft.rows.filter((r) => !isRowEmpty(r))

  function uploadChanged(active: boolean) {
    setUploads((count) => count + (active ? 1 : -1))
  }

  async function saveAndExit() {
    if (busy) return
    setAction('exit')
    if (await persistDraft(draft)) window.location.hash = '#/'
    setAction(null)
  }

  async function create(next: 'play' | 'teams' | 'edit') {
    notePreparation('Создание игры из черновика', hash)
    setAction('create')
    setActionError(null)
    try {
      await pending.current
      const game = gameFromDraft(draft)
      await finishDraft(draftId, game, savedAt.current)
      window.location.replace(`#/${next}/${encodeURIComponent(game.id)}`)
    } catch (error) {
      notePreparation('Не удалось создать игру из черновика', hash)
      if (error instanceof DraftChangedError) setDraftError('changed')
      else setActionError('Не получилось создать игру. Попробуйте ещё раз.')
    } finally {
      setAction(null)
    }
  }

  async function download() {
    setAction('download')
    setActionError(null)
    try {
      const { downloadDraft } = await import('../draftFile')
      await downloadDraft(draft)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Не получилось скачать черновик.')
    } finally {
      setAction(null)
    }
  }

  function startOver() {
    if (!window.confirm('Начать с чистого листа? Всё, что вы ввели в мастере, пропадёт.')) return
    setActionError(null)
    setDraft(newDraft())
  }

  return (
    <div className="flex min-h-screen flex-col gap-6 bg-bg px-12 py-8 text-white">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-4 bg-bg py-2">
        <div className="flex items-baseline gap-4">
          <button type="button" onClick={saveAndExit} disabled={busy} className="text-sm text-muted hover:text-white disabled:opacity-40">
            ← Мои игры
          </button>
          <h1 className="font-display text-2xl">Создать игру</h1>
        </div>
        <ol className="flex flex-wrap gap-2 text-sm">
          {DRAFT_STEPS.map((title, i) => (
            <li key={title}>
              <button
                type="button"
                onClick={() => setStep(i)}
                disabled={busy || i > step}
                aria-current={i === step ? 'step' : undefined}
                className={`flex h-11 items-center gap-2 rounded-full px-4 ${i === step ? 'bg-white font-semibold text-black' : 'border border-line text-muted enabled:hover:text-white'}`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${i === step ? 'bg-black text-white' : 'bg-cell'}`}
                >
                  {i < step ? '✓' : i + 1}
                </span>
                {title}
              </button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" className="text-sm text-muted">
            {uploads > 0 ? 'Добавляю файлы…' : action === 'create' ? 'Создаю игру…' : action === 'download' ? 'Собираю файл…' : draft !== savedDraft && !draftError ? 'Сохраняю черновик…' : draft === savedDraft && hasDraftChanges(draft) ? 'Черновик сохранён' : ''}
          </span>
          <button type="button" onClick={() => void download()} disabled={busy || !hasDraftChanges(draft)} className={ghostButton}>
            Скачать черновик
          </button>
          <button type="button" onClick={saveAndExit} disabled={busy} className={ghostButton}>
            Сохранить и выйти
          </button>
        </div>
      </header>

      {draftError === 'storage' && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white px-4 py-3">
          <p role="alert">Черновик не сохранился. Проверьте свободное место и разрешение браузера хранить данные сайта.</p>
          <button type="button" className={ghostButton} onClick={() => void persistDraft(draft)} disabled={busy}>Попробовать снова</button>
        </div>
      )}
      {draftError === 'changed' && (
        <p role="alert" className="rounded-lg border border-white px-4 py-3">
          Черновик изменился в другой вкладке. Скачайте текущую версию файлом, чтобы сохранить свои правки.
        </p>
      )}
      {actionError && (
        <p role="alert" className="rounded-lg border border-white px-4 py-3">
          {actionError}
        </p>
      )}

      <fieldset disabled={busy} className="contents">
        {step === 0 && <TitleStep draft={draft} update={update} onUploadChange={uploadChanged} />}
        {step === 1 && <QuestionsStep draft={draft} setDraft={setDraft} busy={busy} onUploadChange={uploadChanged} />}
        {step === 2 && <TeamsStep draft={draft} update={update} />}
      </fieldset>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} disabled={busy} className={`${bigButton} border border-line hover:bg-cell disabled:opacity-40`}>
              ← Назад
            </button>
          )}
          <button type="button" onClick={startOver} disabled={busy} className={`${bigButton} text-sm text-muted hover:text-white disabled:opacity-40`}>
            Начать с чистого листа
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {step === 0 && (
            <>
              {!draft.title.trim() && <span className="text-sm text-muted">Впишите название, чтобы продолжить</span>}
              <button
                type="button"
                onClick={() => setStep(1)}
                disabled={busy || !draft.title.trim()}
                className={`${bigButton} bg-white font-bold text-black hover:opacity-90 disabled:opacity-40`}
              >
                Далее: вопросы →
              </button>
            </>
          )}
          {step === 1 && (
            <>
              {filledRows.length === 0 && <span className="text-sm text-muted">Добавьте хотя бы один вопрос</span>}
              <button
                type="button"
                onClick={() => create('play')}
                disabled={busy || filledRows.length === 0}
                className={`${bigButton} border border-white hover:bg-white hover:text-black disabled:opacity-40`}
              >
                Пропустить команды и играть
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                disabled={busy || filledRows.length === 0}
                className={`${bigButton} bg-white font-bold text-black hover:opacity-90 disabled:opacity-40`}
              >
                Далее: команды →
              </button>
            </>
          )}
          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => create('edit')}
                disabled={busy}
                className={`${bigButton} border border-white hover:bg-white hover:text-black disabled:opacity-40`}
              >
                Создать и открыть редактор
              </button>
              <button
                type="button"
                onClick={() => create('teams')}
                disabled={busy}
                className={`${bigButton} border border-white hover:bg-white hover:text-black disabled:opacity-40`}
              >
                Создать и добавить участников
              </button>
              <button
                type="button"
                onClick={() => create('play')}
                disabled={busy}
                className={`${bigButton} bg-white font-bold text-black hover:opacity-90 disabled:opacity-40`}
              >
                Создать и играть
              </button>
            </>
          )}
        </div>
      </footer>
    </div>
  )
}

// ---- Шаг 1: название и оформление ----

function TitleStep({ draft, update, onUploadChange }: {
  draft: Draft
  update: (patch: Partial<Draft>) => void
  onUploadChange: (active: boolean) => void
}) {
  const theme = draftTheme(draft)
  return (
    <div className="flex flex-col gap-6">
      <section className="flex max-w-2xl flex-col gap-5">
        <label className="flex flex-col gap-2 text-sm text-muted">
          Название игры
          <input
            autoFocus
            value={draft.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Например: Новогодний корпоратив"
            className="h-14 rounded-lg border border-line bg-bg px-4 text-xl font-semibold text-white placeholder:text-muted/60 focus:border-white focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-2 text-sm text-muted">
          Для кого (необязательно)
          <input
            value={draft.client}
            onChange={(e) => update({ client: e.target.value })}
            placeholder="Компания или повод"
            className={`${field} text-base`}
          />
        </label>
      </section>
      <p className="text-sm text-muted">
        Оформление меняет только экран зала. Можно ничего не выбирать — будет строгий тёмный стиль; поменять всё это
        можно и потом, в редакторе игры.
      </p>
      <ThemeEditor
        theme={theme}
        onChange={(patch) => update({ theme: { ...theme, ...patch } })}
        onUploadChange={onUploadChange}
      />
    </div>
  )
}

// ---- Шаг 2: вопросы таблицей (макет «Wizard») ----

const mediaKinds = { image: 'фото', gif: 'GIF', video: 'видео', audio: 'аудио' }

function QuestionsStep({ draft, setDraft, busy, onUploadChange }: {
  draft: Draft
  setDraft: (f: (d: Draft) => Draft) => void
  busy: boolean
  onUploadChange: (active: boolean) => void
}) {
  const [error, setError] = useState<string | null>(null)
  const rows = draft.rows
  const problems = rowProblems(rows)
  const filled = rows.filter((r) => !isRowEmpty(r))
  const categories = new Set(filled.map((r) => r.category.trim() || 'Без категории'))
  const [resumeRowId] = useState(draft.lastRowId)
  const resumeRow = useRef<HTMLDivElement>(null)

  useEffect(() => {
    resumeRow.current?.scrollIntoView({ block: 'center' })
  }, [])

  const setRows = (f: (rows: Row[]) => Row[]) => setDraft((d) => {
    const rows = f(d.rows)
    return { ...d, rows, lastRowId: rows.find((row) => row.id === d.lastRowId)?.id }
  })
  const changeRow = (id: string, patch: Partial<Row>) =>
    setDraft((d) => ({
      ...d,
      rows: d.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      lastRowId: id,
    }))

  // Ctrl+V в любом месте страницы: если скопированы ячейки таблицы — заполняем таблицу.
  // Обычный текст в одно поле вставляется как обычно.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if (busy || e.defaultPrevented || (e.target instanceof Element && e.target.closest('[data-feedback]'))) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!text.includes('\t') && !text.trim().includes('\n')) return
      const pasted = parseTable(text)
      if (pasted.length === 0) return
      e.preventDefault()
      notePreparation(`Вставлена таблица · строк: ${pasted.length}`)
      // Таблица ещё пустая — заменяем её целиком, иначе дописываем в конец
      setRows((rs) => (rs.every(isRowEmpty) ? pasted : [...rs.filter((r) => !isRowEmpty(r)), ...pasted]))
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  function downloadTemplate() {
    const url = URL.createObjectURL(templateCsv())
    const link = document.createElement('a')
    link.href = url
    link.download = 'вопросы-шаблон.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  function addCategory() {
    const title = `Категория ${categories.size + 1}`
    setRows((rs) => [
      ...rs,
      ...Array.from({ length: MAX_QUESTIONS }, (_, i) => emptyRow(title, String((i + 1) * 100))),
    ])
  }

  function addQuestion() {
    setRows((rs) => {
      const category = rs.at(-1)?.category ?? 'Категория 1'
      const values = rs.filter((r) => r.category === category).map((r) => Number(r.value) || 0)
      return [...rs, emptyRow(category, String(Math.max(0, ...values) + 100))]
    })
  }

  // Файлы строки. Пустая строка: первый файл — любой (картинка, музыка, видео), остальные — картинки рядом с ним.
  // У строки уже есть картинка: новые картинки встают рядом (до 8 на слайде, как в редакторе).
  async function attach(row: Row, files: File[]) {
    if (files.length === 0) return
    const hash = window.location.hash
    const kind = preparationMedia(files[0].type)
    notePreparation(`Добавление к вопросу · ${kind}`, hash)
    setError(null)
    onUploadChange(true)
    try {
      let media = row.media
      let rest = files
      if (media) {
        if (!canAddPicture(row)) {
          notePreparation('Добавление отменено · строка не принимает ещё один файл', hash)
          return
        }
      } else {
        media = await addMediaFile(files[0])
        rest = files.slice(1)
      }
      const room = MAX_PICTURES - 1 - (row.more?.length ?? 0)
      const pictures = media.type === 'image' || media.type === 'gif' ? rest.filter((f) => f.type.startsWith('image/')) : []
      if (pictures.length < rest.length) setError('Рядом с картинкой можно ставить только картинки — остальные файлы пропущены.')
      if (pictures.length > room) setError(`На одном слайде помещается до ${MAX_PICTURES} картинок — лишние пропущены.`)
      const more = [...(row.more ?? [])]
      for (const f of pictures.slice(0, Math.max(0, room))) more.push(await addMediaFile(f))
      changeRow(row.id, { media, more: more.length > 0 ? more : undefined })
      notePreparation(`Файл добавлен к вопросу · ${kind}`, hash)
    } catch (e) {
      notePreparation(`Не удалось добавить файл к вопросу · ${kind}`, hash)
      setError(e instanceof Error ? e.message : 'Не получилось сохранить файл.')
    } finally {
      onUploadChange(false)
    }
  }

  // Убрать все файлы строки
  function detach(row: Row) {
    changeRow(row.id, { media: undefined, more: undefined })
  }

  function removeRow(row: Row) {
    setRows((rs) => rs.filter((r) => r.id !== row.id))
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-white px-5 py-4">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <rect x="4" y="5" width="20" height="18" rx="2" stroke="currentColor" strokeWidth="2" />
          <path d="M4 11h20M11 5v18" stroke="currentColor" strokeWidth="2" />
        </svg>
        <div className="min-w-72 flex-1">
          <div className="font-semibold">Вопросы уже в Excel или Google Таблице?</div>
          <div className="text-sm text-muted">
            Скопируйте колонки «Категория, Стоимость, Вопрос, Ответ» и нажмите Ctrl+V в любом месте страницы — таблица
            заполнится сама.
          </div>
        </div>
        <button type="button" onClick={downloadTemplate} className={ghostButton}>
          Скачать пустой шаблон
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted">
          {categories.size} {plural(categories.size, 'категория', 'категории', 'категорий')} · {filled.length}{' '}
          {plural(filled.length, 'вопрос', 'вопроса', 'вопросов')}
          {problems.size > 0 && (
            <>
              {' · '}
              <span className="font-semibold text-white">
                {problems.size} {plural(problems.size, 'недочёт', 'недочёта', 'недочётов')}
              </span>
            </>
          )}
        </span>
        <div className="flex gap-2">
          <button type="button" onClick={addCategory} className={ghostButton}>
            + Категория
          </button>
          <button type="button" onClick={addQuestion} className={ghostButton}>
            + Вопрос
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-white px-3 py-2 text-sm">
          {error}
        </p>
      )}

      <div className="flex flex-col overflow-hidden rounded-xl border border-line">
        <div
          className="grid bg-cell text-xs font-semibold tracking-wider text-muted"
          style={{ gridTemplateColumns: columns }}
        >
          <span className="px-3 py-3">КАТЕГОРИЯ</span>
          <span className="px-3 py-3">СТОИМОСТЬ</span>
          <span className="px-3 py-3">ВОПРОС</span>
          <span className="px-3 py-3">ОТВЕТ</span>
          <span className="px-3 py-3">МЕДИА</span>
          <span />
        </div>

        {rows.map((row, i) => {
          const problem = problems.get(row.id)
          const sameCategory = i > 0 && rows[i - 1].category === row.category
          const newCategory = i > 0 && !sameCategory
          return (
            <div
              key={row.id}
              ref={row.id === resumeRowId ? resumeRow : undefined}
              onFocusCapture={() => setDraft((d) => d.lastRowId === row.id ? d : { ...d, lastRowId: row.id })}
              className={`${newCategory ? 'border-t-2' : 'border-t'} border-line ${problem || row.id === draft.lastRowId ? 'outline-2 -outline-offset-2 outline-white' : ''} ${row.id === draft.lastRowId ? 'bg-cell' : ''}`}
            >
              <div className="grid items-center gap-2 px-1.5 py-1.5" style={{ gridTemplateColumns: columns }}>
                <input
                  value={row.category}
                  onChange={(e) => changeRow(row.id, { category: e.target.value })}
                  aria-label={`Категория, строка ${i + 1}`}
                  className={`${field} ${sameCategory ? 'text-muted' : 'font-semibold'}`}
                />
                <input
                  value={row.value}
                  inputMode="numeric"
                  onChange={(e) => changeRow(row.id, { value: e.target.value })}
                  aria-label={`Стоимость, строка ${i + 1}`}
                  className={field}
                />
                <input
                  value={row.question}
                  onChange={(e) => changeRow(row.id, { question: e.target.value })}
                  aria-label={`Вопрос, строка ${i + 1}`}
                  placeholder={problem === 'no-question' ? '⚠ впишите вопрос' : 'Текст вопроса'}
                  className={field}
                />
                <input
                  value={row.answer}
                  onChange={(e) => changeRow(row.id, { answer: e.target.value })}
                  aria-label={`Ответ, строка ${i + 1}`}
                  placeholder={problem === 'no-answer' ? '⚠ впишите ответ' : 'Ответ'}
                  className={`${field} ${problem === 'no-answer' ? 'placeholder:font-semibold placeholder:text-white' : ''}`}
                />
                {row.media ? (
                  <span className="flex items-center gap-1">
                    <span
                      title={contentMedia(row).map((m) => m.name).join(', ')}
                      className="flex h-9 min-w-12 items-center justify-center rounded-md bg-cell px-2 text-xs whitespace-nowrap text-muted"
                    >
                      {row.more?.length ? `${row.more.length + 1} фото` : mediaKinds[row.media.type]}
                    </span>
                    {canAddPicture(row) && (
                      <label
                        title="Добавить ещё картинки на тот же слайд"
                        className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-dashed border-muted text-muted hover:border-white hover:text-white focus-within:border-white"
                      >
                        +
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          aria-label={`Добавить ещё картинки, строка ${i + 1}`}
                          className="sr-only"
                          onChange={(e) => {
                            void attach(row, [...(e.target.files ?? [])])
                            e.target.value = ''
                          }}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => detach(row)}
                      aria-label={`Убрать ${row.more?.length ? 'все файлы' : `файл «${row.media.name}»`}, строка ${i + 1}`}
                      className="h-11 w-11 shrink-0 rounded-lg text-muted hover:text-white"
                    >
                      ×
                    </button>
                  </span>
                ) : (
                  <label
                    title="Картинка, музыка или видео: покажется вторым слайдом после текста вопроса. Можно выбрать сразу несколько картинок"
                    className="flex h-11 w-14 cursor-pointer items-center justify-center rounded-md border border-dashed border-muted text-muted hover:border-white hover:text-white focus-within:border-white"
                  >
                    +
                    <input
                      type="file"
                      accept="image/*,audio/*,video/*"
                      multiple
                      aria-label={`Добавить медиа, строка ${i + 1}`}
                      className="sr-only"
                      onChange={(e) => {
                        void attach(row, [...(e.target.files ?? [])])
                        e.target.value = ''
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => removeRow(row)}
                  aria-label={`Удалить строку ${i + 1}`}
                  className="h-11 w-11 rounded-lg text-lg text-muted hover:bg-cell hover:text-white"
                >
                  ×
                </button>
              </div>
              {problem && problem !== 'no-answer' && problem !== 'no-question' && (
                <p className="px-3 pb-2 text-xs font-semibold">⚠ {problemText[problem]}</p>
              )}
            </div>
          )
        })}

        {rows.length === 0 && (
          <p className="border-t border-line px-4 py-6 text-center text-muted">
            Таблица пуста. Вставьте вопросы через Ctrl+V или нажмите «+ Категория».
          </p>
        )}
      </div>

      <p className="text-sm text-muted">
        Пустые строки не попадут в игру. Файл в строке покажется вторым слайдом после текста вопроса. Остальное — несколько
        слайдов, файл в ответе — можно доделать потом в редакторе.
      </p>
    </section>
  )
}

const columns = '180px 100px minmax(0, 1fr) 240px 156px 44px'

// ---- Шаг 3: команды ----

function TeamsStep({ draft, update }: { draft: Draft; update: (patch: Partial<Draft>) => void }) {
  const names = draft.teamNames

  function setCount(count: number) {
    const next = Array.from({ length: count }, (_, i) => names[i] ?? `Команда ${i + 1}`)
    update({ teamNames: next })
  }

  return (
    <section className="flex max-w-3xl flex-col gap-5">
      <div role="group" aria-label="Сколько команд" className="flex flex-wrap items-center gap-2">
        <span className="mr-2 text-sm text-muted">Сколько команд:</span>
        {Array.from({ length: MAX_TEAMS }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setCount(n)}
            aria-pressed={names.length === n}
            className={`h-11 w-11 rounded-lg font-display ${names.length === n ? 'bg-white text-black' : 'border border-line hover:bg-cell'}`}
          >
            {n}
          </button>
        ))}
      </div>

      <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
        {names.map((name, i) => (
          <label key={i} className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-white font-display">
              {i === 9 ? 0 : i + 1}
            </span>
            <input
              value={name}
              onChange={(e) => update({ teamNames: names.map((n, j) => (j === i ? e.target.value : n)) })}
              aria-label={`Название команды ${i + 1}`}
              className={`${field} flex-1 font-semibold`}
            />
          </label>
        ))}
      </div>

      <p className="text-sm text-muted">
        Участников с фото, капитанов и случайное распределение можно добавить после создания — на экране «Команды и
        игроки». Его можно открыть и во время игры.
      </p>
    </section>
  )
}
