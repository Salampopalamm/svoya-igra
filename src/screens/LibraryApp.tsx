import { useEffect, useState } from 'react'
import { locatePreparation, notePreparation } from '../feedbackPreparation'
import {
  deleteDraft,
  moveToTrash,
  purgeTrash,
  deleteUnusedMedia,
  findBigImages,
  findUnusedMedia,
  listGames,
  mediaBytes,
  migrateLegacyDraft,
  protectStorage,
  saveGame,
  shrinkStoredImages,
  storageUsed,
  watchDrafts,
} from '../db'
import { allMediaIds, copyGame } from '../game'
import { exportedAt, exportFileName, exportGame, openArchive, readArchive, markExported } from '../gameFile'
import LibraryTools, { type Panel } from '../components/LibraryTools'
import { unpackLibrary } from '../libraryFile'
import { hasSavedState } from '../live'
import type { Game } from '../types'
import { DRAFT_STEPS, draftHref, draftStep, hasDraftChanges, type StoredDraft } from '../wizard'

const BIG_ZIP = 500 * 1024 * 1024 // файл игры больше — предупреждаем: собирается и открывается целиком в памяти
const draftDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })

// Стартовый экран «Мои игры»: создать игру, открыть файл, список своих игр.
export default function LibraryApp() {
  const [games, setGames] = useState<Game[] | null>(null)
  const [drafts, setDrafts] = useState<StoredDraft[]>([])
  const [draftLoadError, setDraftLoadError] = useState(false)

  useEffect(() => {
    const stop = watchDrafts((saved) => setDrafts(saved.filter(hasDraftChanges)), () => setDraftLoadError(true))
    void migrateLegacyDraft().catch(() => setDraftLoadError(true))
    return stop
  }, [])

  function reload() {
    listGames().then(setGames) // испорченные игры listGames чинит сам
  }

  const [message, setMessage] = useState<{ text: string; error?: boolean; details?: string[] } | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  useEffect(() => {
    void purgeTrash().catch(() => setMessage({ text: 'Не удалось проверить сроки хранения в корзине.', error: true })).finally(reload)
  }, [])

  // Сохранность: просим браузер не стирать игры и показываем, сколько места они занимают
  const [safe, setSafe] = useState<boolean | null>(null)
  const [used, setUsed] = useState<number | null>(null)
  useEffect(() => {
    void protectStorage().then(setSafe)
  }, [])
  // Ненужные файлы — можно убрать одной кнопкой
  const [unused, setUnused] = useState<{ ids: string[]; bytes: number } | null>(null)
  // Большие фото, добавленные до того, как программа стала их уменьшать, — тоже одной кнопкой
  const [bigImages, setBigImages] = useState<{ ids: string[]; bytes: number } | null>(null)
  useEffect(() => {
    void storageUsed().then(setUsed)
    void findUnusedMedia().then(setUnused)
    void findBigImages().then(setBigImages)
  }, [games])

  async function removeUnused() {
    if (!unused?.ids.length) return
    const text = `Убрать ${unused.ids.length} файл(ов), ${formatSize(unused.bytes)}? Они не используются ни в играх, ни в черновиках.`
    if (!window.confirm(text)) return
    await deleteUnusedMedia(unused.ids)
    setMessage({ text: 'Ненужные файлы убраны.' })
    reload()
  }

  async function shrinkBig() {
    if (!bigImages?.ids.length) return
    setMessage(null)
    try {
      const saved = await shrinkStoredImages(bigImages.ids, (done, total) => setBusy(`Уменьшаю фото: ${done} из ${total}…`))
      setMessage({
        text:
          saved > 0
            ? `Фото уменьшены, освободилось ${formatSize(saved)}. На экране разницы не видно.`
            : 'Эти фото уже сжаты — уменьшать нечего.',
      })
    } catch (e) {
      setMessage({ text: `Не получилось уменьшить фото: ${e instanceof Error ? e.message : String(e)}`, error: true })
    } finally {
      setBusy(null)
      reload()
    }
  }
  const [exported, setExported] = useState(exportedAt) // когда какую игру сохраняли файлом

  async function remove(game: Game) {
    if (!window.confirm(`Переместить «${game.title}» в корзину вместе с версиями? Игру можно восстановить.`)) return
    try {
      await moveToTrash(game.id)
      setMessage({ text: 'Игра в корзине. Восстановить её можно в разделе «Корзина».' })
      reload()
    } catch {
      setMessage({ text: 'Не удалось переместить игру в корзину.', error: true })
    }
  }

  // Копия игры: удобно начать новую игру с готовой и поменять вопросы
  async function duplicate(game: Game) {
    await saveGame(copyGame(game))
    reload()
  }

  const [busy, setBusy] = useState<string | null>(null) // что сейчас делается: «Открываю…», «Собираю файл…»

  async function sendDraft(draft: StoredDraft) {
    setMessage(null)
    setBusy('Собираю файл черновика…')
    try {
      const { downloadDraft } = await import('../draftFile')
      await downloadDraft(draft)
      setMessage({ text: 'Черновик скачан.' })
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Не получилось скачать черновик.', error: true })
    } finally {
      setBusy(null)
    }
  }

  async function removeDraft(draft: StoredDraft) {
    if (!window.confirm(`Удалить черновик «${draft.title.trim() || 'Игра без названия'}»? Это нельзя отменить.`)) return
    setMessage(null)
    setBusy('Удаляю черновик…')
    try {
      await deleteDraft(draft.id)
      setMessage({ text: 'Черновик удалён.' })
      reload()
    } catch {
      setMessage({ text: 'Не получилось удалить черновик. Попробуйте ещё раз.', error: true })
    } finally {
      setBusy(null)
    }
  }

  // Открыть файл игры или черновика (.zip) либо пакет SIGame (.siq)
  async function openFile(file: File | undefined) {
    if (!file) return
    const hash = window.location.hash
    const extension = file.name.toLowerCase().split('.').at(-1)
    const format = extension === 'siq' ? 'Пакет SIGame' : extension === 'zip' ? 'Архив ZIP' : 'Другой формат'
    locatePreparation(hash, 'import', 'Открыть файл игры', 'Открыт импорт')
    notePreparation(`Начат импорт · ${format}`, hash)
    setMessage(null)
    // Файл открывается целиком в памяти: большой — открываем всё равно, но предупреждаем, что это долго
    const big = file.size > BIG_ZIP
    const opening = `Открываю «${file.name}» (${formatSize(file.size)})…${big ? ' Файл большой — это может занять несколько минут.' : ''}`
    setBusy(opening)
    try {
      const archive = await openArchive(file)
      if (archive.file('Библиотека.json')) {
        const { added, skipped, errors } = await unpackLibrary(archive, [...(games ?? []), ...drafts].map(g => g.title),
          setBusy, title => confirm('«' + title + '» уже есть в библиотеке. ОК — добавить отдельную копию, Отмена — пропустить.'))
        setMessage({ text: 'Добавлено: ' + added + '. Пропущено: ' + skipped + '. Ошибок: ' + errors.length + '.', error: !!errors.length, details: errors })
        reload()
        return
      }
      const opened = await readArchive(archive, file.name, (done, total) => setBusy(`${opening} Файлы: ${done} из ${total}.`))
      if ('draft' in opened) {
        notePreparation('Черновик добавлен в «Мои игры»', hash)
        setMessage({ text: `Черновик «${opened.draft.title.trim() || 'Игра без названия'}» добавлен.` })
        reload()
        return
      }
      const { game, notes } = opened
      notePreparation(notes.length ? `Игра добавлена · замечаний при импорте: ${notes.length}` : 'Игра добавлена', hash)
      const siq = file.name.toLowerCase().endsWith('.siq')
      setMessage({
        text: siq
          ? `Пакет SIGame открыт как игра «${game.title}». Команды — «Команда 1…3», поменяйте их на экране «Команды».${notes.length ? ' Что пришлось заменить:' : ''}`
          : `Игра «${game.title}» добавлена.`,
        details: notes,
      })
      reload()
    } catch (e) {
      notePreparation('Импорт не завершился', hash)
      const text = e instanceof Error ? e.message : 'Не получилось открыть файл.'
      setMessage({ text: big ? `${text} Файл очень большой — попробуйте на компьютере помощнее или закройте другие вкладки.` : text, error: true })
    } finally {
      setBusy(null)
    }
  }

  // Отправить файлом: скачать .zip со всей игрой, чтобы открыть его на другом ноутбуке
  async function sendFile(game: Game) {
    setMessage(null)
    // Файл собирается целиком в памяти. Сохранение не останавливаем — только предупреждаем, что большой файл соберётся не сразу
    const size = await mediaBytes(allMediaIds(game))
    const big = size > BIG_ZIP
    setBusy(`Собираю файл «${game.title}» (около ${formatSize(size)})…${big ? ' Файл большой — это может занять несколько минут.' : ''}`)
    try {
      const started = Date.now()
      const zip = await exportGame(game)
      const url = URL.createObjectURL(zip)
      const link = document.createElement('a')
      link.href = url
      link.download = exportFileName(game)
      link.click()
      markExported(game.id, started)
      setExported(exportedAt())
      setMessage({ text: `Файл «${exportFileName(game)}» (${formatSize(zip.size)}) отправлен на скачивание. Проверьте папку загрузок.` })
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      const hint = big
        ? ` Файл получается около ${formatSize(size)} — закройте другие вкладки и попробуйте снова или сожмите видео (программа HandBrake).`
        : ''
      setMessage({ text: `Не получилось собрать файл игры.${hint}`, error: true })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex min-h-screen flex-col gap-8 bg-bg px-12 py-10 text-white">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl">СВОЯ ИГРА</h1>
        <p className="text-muted">Соберите игру для своей компании или друзей. Ничего не нужно устанавливать.</p>
      </div>

      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <a href="#/new" className="flex flex-col gap-2 rounded-2xl bg-white p-6 text-black hover:opacity-90">
          <span className="text-xl font-bold">Создать игру</span>
          <span className="text-sm text-neutral-700">
            3 шага: название, вопросы, команды. Около 5 минут, если вопросы уже есть в таблице.
          </span>
        </a>
        <div className="flex flex-col gap-2 rounded-2xl border border-line bg-cell p-6 opacity-60">
          <span className="text-xl font-bold">Из шаблона</span>
          <span className="text-sm text-muted">Скоро</span>
        </div>
        <label className="flex cursor-pointer flex-col gap-2 rounded-2xl border border-line bg-cell p-6 hover:border-white focus-within:border-white">
          <span className="text-xl font-bold">Открыть файл игры</span>
          <span className="text-sm text-muted">Игра, черновик или архив библиотеки (.zip), либо пакет SIGame (.siq).</span>
          <input
            type="file"
            accept=".zip,.siq,application/zip"
            disabled={!!busy}
            className="sr-only"
            onChange={(e) => {
              void openFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      </div>

      {(busy || message) && (
        <p
          role={message?.error ? 'alert' : 'status'}
          className={`rounded-lg px-4 py-3 text-sm ${message?.error ? 'border border-white' : 'bg-cell'}`}
        >
          {busy ?? message?.text}
          {!busy && !!message?.details?.length && (
            <span className="mt-2 flex flex-col gap-1">
              {message.details.map((d) => (
                <span key={d}>• {d}</span>
              ))}
            </span>
          )}
        </p>
      )}

      {draftLoadError && (
        <p role="alert" className="rounded-lg border border-white px-4 py-3 text-sm">
          Не получилось загрузить все черновики. Попробуйте обновить страницу.
        </p>
      )}
      {drafts.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="drafts-title">
          <h2 id="drafts-title" className="text-xs font-semibold tracking-widest text-muted">ЧЕРНОВИКИ · {drafts.length}</h2>
          {drafts.map((draft) => {
            const step = draftStep(draft)
            return (
              <article key={draft.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                <div className="min-w-0">
                  <h3 className="break-words text-lg font-semibold">{draft.title.trim() || 'Игра без названия'}</h3>
                  <p className="text-sm text-muted">
                    Шаг {step + 1} из {DRAFT_STEPS.length} — {DRAFT_STEPS[step]} · {draftDate.format(draft.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={draftHref(draft.id)} className="flex h-11 items-center rounded-lg bg-white px-4 font-semibold text-black hover:opacity-90">
                    Продолжить черновик
                  </a>
                  <button type="button" disabled={!!busy} onClick={() => void sendDraft(draft)} className="h-11 rounded-lg border border-line px-4 hover:bg-cell disabled:opacity-40">
                    Скачать черновик
                  </button>
                  <button type="button" disabled={!!busy} onClick={() => void removeDraft(draft)} className="h-11 rounded-lg px-4 text-muted hover:text-white disabled:opacity-40">
                    Удалить
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-widest text-muted">
          МОИ ИГРЫ{games ? ` · ${games.length}` : ''}
        </h2>

        <div className="flex flex-wrap gap-3">
          <button className="min-h-11 rounded-lg border border-line px-4 hover:bg-cell" disabled={!!busy || !games}
            onClick={() => setPanel('archive')}>Сохранить архив</button>
          <button className="min-h-11 rounded-lg border border-line px-4 hover:bg-cell" disabled={!!busy || !games}
            onClick={() => setPanel('trash')}>Корзина</button>
        </div>
        {panel && games && <LibraryTools panel={typeof panel === 'object' ? games.find(g => g.id === panel.id) ?? panel : panel} games={games} drafts={drafts} close={() => setPanel(null)}
          refresh={() => { reload(); setExported(exportedAt()) }} />}
        {games === null && <span className="text-muted">Загрузка…</span>}

        {games?.map((game) => {
          const categories = game.rounds.reduce((n, r) => n + r.categories.length, 0)
          const questions = game.rounds.reduce(
            (n, r) => n + r.categories.reduce((m, c) => m + c.questions.length, 0),
            0,
          )
          const date = game.updatedAt ? new Date(game.updatedAt).toLocaleDateString('ru-RU') : ''
          const copyAt = exported[game.id]
          // Есть ли свежая копия файлом: после неё игру не меняли
          const copy = !copyAt
            ? '○ Нет копии'
            : copyAt >= (game.updatedAt ?? 0)
              ? `✓ Копия актуальна · ${new Date(copyAt).toLocaleDateString('ru-RU')}`
              : `↻ Есть изменения после экспорта · ${new Date(copyAt).toLocaleDateString('ru-RU')}`
          const freshCopy = !!copyAt && copyAt >= (game.updatedAt ?? 0)

          return (
            <div
              key={game.id}
              className="flex flex-wrap items-center gap-4 rounded-xl border border-line px-5 py-4"
            >
              <div className="min-w-60 flex-1">
                <div className="text-lg font-semibold">{game.title}</div>
                <div className="text-sm text-muted">
                  {categories} категорий · {questions} вопросов{date ? ` · изменена ${date}` : ''}
                </div>
                <div className="text-sm text-muted">
                  {hasSavedState(game.id, game.rounds[0]?.id) && <span className="font-semibold text-white">▶ партия идёт, счёт сохранён · </span>}
                  <span title="Учитывается запуск скачивания. Проверьте, что файл сохранился." className={freshCopy ? 'text-muted' : 'font-semibold text-white'}>{copy}</span>
                </div>
              </div>
              <a
                href={`#/play/${encodeURIComponent(game.id)}`}
                className="flex h-11 items-center rounded-lg bg-white px-5 font-semibold text-black hover:opacity-90"
              >
                Играть
              </a>
              <a
                href={`#/edit/${encodeURIComponent(game.id)}`}
                className="flex h-11 items-center rounded-lg border border-line px-4 hover:bg-cell"
              >
                Изменить
              </a>
              <a
                href={`#/teams/${encodeURIComponent(game.id)}`}
                className="flex h-11 items-center rounded-lg border border-line px-4 hover:bg-cell"
              >
                Команды · {game.teams.length}
              </a>
              <button
                type="button"
                onClick={() => sendFile(game)}
                disabled={!!busy}
                className="h-11 rounded-lg border border-line px-4 hover:bg-cell disabled:opacity-40"
              >
                Отправить файлом
              </button>
              <button
                type="button"
                onClick={() => duplicate(game)}
                className="h-11 rounded-lg border border-line px-4 hover:bg-cell"
              >
                Дублировать
              </button>
              <button className="min-h-11 rounded-lg border border-line px-4 hover:bg-cell" onClick={() => setPanel(game)}>Версии</button>
              <button
                type="button"
                onClick={() => remove(game)}
                className="h-11 rounded-lg border border-line px-4 hover:bg-cell"
              >
                В корзину
              </button>
            </div>
          )
        })}

        <p className="text-sm text-muted">
          {used !== null && `Игры и файлы занимают ${formatSize(used)}. `}
          {safe === true && 'Браузер обещал не стирать их сам. '}
          {safe === false && 'Браузер может стереть их сам, если на диске мало места, — перед важной игрой сохраните копию файлом. '}
          Игры хранятся в этом браузере. Чтобы перенести игру на другой ноутбук, нажмите «Отправить файлом» и откройте
          этот файл там.
        </p>
        {unused && unused.ids.length > 0 && (
          <button
            type="button"
            onClick={removeUnused}
            className="h-11 self-start rounded-lg border border-line px-4 text-sm hover:bg-cell"
          >
            Убрать ненужные файлы · {unused.ids.length} · {formatSize(unused.bytes)}
          </button>
        )}
        {bigImages && bigImages.ids.length > 0 && (
          <button
            type="button"
            onClick={shrinkBig}
            disabled={!!busy}
            title="Фото уменьшатся до 2560 точек по длинной стороне: на проекторе разницы не видно, а игра станет легче"
            className="h-11 self-start rounded-lg border border-line px-4 text-sm hover:bg-cell disabled:opacity-50"
          >
            Уменьшить большие фото · {bigImages.ids.length} · {formatSize(bigImages.bytes)}
          </button>
        )}
      </section>
    </div>
  )
}

// 123 456 789 байт → «118 МБ»
function formatSize(bytes: number) {
  const mb = bytes / 1024 / 1024
  if (mb < 1) return 'меньше 1 МБ'
  if (mb < 1024) return `${Math.round(mb)} МБ`
  return `${(mb / 1024).toFixed(1).replace('.', ',')} ГБ`
}
