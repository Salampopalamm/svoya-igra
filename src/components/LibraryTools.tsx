import { useEffect, useRef, useState } from 'react'
import { dropVersion, nameVersion, purgeTrash, restoreVersion, setCleanup, trashInfo, undelete, versionsFor } from '../db'
import { lifetime, type Snapshot } from '../history'
import { packLibrary } from '../libraryFile'
import type { Game } from '../types'
import type { StoredDraft } from '../wizard'

export type Panel = 'archive' | 'trash' | Game
const button = 'min-h-11 rounded-lg border border-line px-4 hover:bg-cell disabled:opacity-40'
const primary = 'min-h-11 rounded-lg bg-white px-5 font-semibold text-black disabled:opacity-40'
const row = 'flex flex-wrap items-center gap-3 border-t border-line py-3'
const date = (ms: number) => new Date(ms).toLocaleString('ru-RU')

export default function LibraryTools({ panel, games, drafts, close, refresh }: {
  panel: Panel; games: Game[]; drafts: StoredDraft[]; close: () => void; refresh: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [trash, setTrash] = useState<Awaited<ReturnType<typeof trashInfo>>>()
  const [history, setHistory] = useState<Snapshot[]>([])
  const [label, setLabel] = useState('')
  const [selected, setSelected] = useState(games.map(g => g.id))
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const game = typeof panel === 'object' ? panel : null

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useEffect(() => {
    const fail = () => setError('Не удалось прочитать данные браузера.')
    if (game) versionsFor(game.id).then(setHistory, fail)
    if (panel === 'trash') trashInfo().then(setTrash, fail)
  }, [game, panel])

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy('Подождите…')
    setError('')
    setNotice('')
    try {
      await action()
      if (game) setHistory(await versionsFor(game.id))
      if (panel === 'trash') setTrash(await trashInfo())
      refresh()
      setNotice(message)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Операция не удалась. Проверьте свободное место.')
    } finally {
      setBusy('')
    }
  }

  function options(items: (Game | StoredDraft)[], ids: string[], change: (ids: string[]) => void) {
    return items.map(item => <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" checked={ids.includes(item.id)} onChange={e =>
        change(e.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} />
      {item.title || 'Без названия'}
    </label>)
  }

  return <dialog ref={dialog} aria-labelledby="tools-heading" onCancel={e => { e.preventDefault(); if (!busy) close() }}
    className="m-auto max-h-[88vh] w-[min(94vw,680px)] overflow-auto rounded-2xl border border-line bg-bg p-6 text-white backdrop:bg-black/70">
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 id="tools-heading" className="text-xl font-bold">{game ? 'Версии · ' + game.title : panel === 'trash' ? 'Корзина' : 'Сохранить архив'}</h2>
      <button className={button} disabled={!!busy} onClick={close}>Закрыть</button>
    </div>
    <fieldset disabled={!!busy} className="min-w-0 space-y-3">
      {panel === 'archive' && <>
        <p className="text-muted">Каждая игра и черновик будут в отдельном ZIP внутри архива. История, корзина и ход партий не входят. Для больших видео выбирайте игры небольшими группами.</p>
        <div className={row}>
          <strong className="mr-auto">Игры · {selected.length} из {games.length}</strong>
          <button className={button} onClick={() => setSelected(games.map(g => g.id))}>Выбрать все</button>
          <button className={button} onClick={() => setSelected([])}>Снять выбор</button>
        </div>
        <div>{options(games, selected, setSelected)}</div>
        {!!drafts.length && <><strong>Черновики · {chosen.length}</strong><div>{options(drafts, chosen, setChosen)}</div></>}
        <button className={primary} disabled={!selected.length && !chosen.length}
          onClick={() => run(() => packLibrary(games.filter(g => selected.includes(g.id)), drafts.filter(d => chosen.includes(d.id)), setBusy),
            'Скачивание началось. Проверьте папку загрузок.')}>Скачать ZIP · {selected.length + chosen.length}</button>
      </>}
      {game && <>
        <p className="text-muted">Храним пять последних автоматических версий. Именованные версии остаются, пока вы их не удалите.</p>
        <div className="flex flex-wrap gap-2">
          <input className="min-h-11 min-w-0 flex-1 rounded-lg bg-cell px-3" aria-label="Название версии" placeholder="Название версии" maxLength={100}
            value={label} onChange={e => setLabel(e.target.value)} />
          <button className={primary} disabled={!label.trim()} onClick={() => run(async () => {
            await nameVersion(game.id, label)
            setLabel('')
          }, 'Версия сохранена.')}>Сохранить версию</button>
        </div>
        {!history.length && <p>Пока нет предыдущих версий.</p>}
        {history.map(v => <div key={v.id} className={row}>
          <details className="min-w-44 flex-1">
            <summary className="min-h-11 cursor-pointer break-words">{v.label || 'Автоматическая'} · {date(v.date)}</summary>
            <strong>{v.game.title}</strong>
            {v.game.rounds.map(r => <div key={r.id}>
              <p className="mt-2 font-semibold">{r.title}</p>
              {r.categories.map(c => <details key={c.id}>
                <summary className="min-h-11 cursor-pointer py-2">{c.title}</summary>
                {c.questions.map(q => <div key={q.id} className="mb-3 text-sm">
                  <p>{q.value} · {q.slides.map(s => s.text || s.media?.name).join(' · ')}</p>
                  <p className="text-muted">Ответ · {q.answer.text || q.answer.media?.name || '—'}</p>
                </div>)}
              </details>)}
            </div>)}
          </details>
          <button className={button} onClick={() => {
            if (confirm('Восстановить версию? Текущая игра сохранится в истории. Ход партии и репетиции будет сброшен.'))
              void run(() => restoreVersion(v.id), 'Версия восстановлена. Предыдущий вариант сохранён.')
          }}>Восстановить</button>
          <button className={button} onClick={() => {
            if (confirm('Удалить эту версию навсегда?')) void run(() => dropVersion(v.id), 'Версия удалена.')
          }}>Удалить</button>
        </div>)}
      </>}
      {trash && <>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={trash.enabled} onChange={e => {
            const enabled = e.target.checked
            if (enabled && !confirm('Разрешить окончательное удаление через 30 дней с момента помещения в корзину? Игры старше 30 дней будут удалены сразу.')) return
            void run(async () => {
              await setCleanup(enabled)
              if (enabled) await purgeTrash()
            }, enabled ? 'Автоочистка включена.' : 'Автоочистка выключена.')
          }}/> Автоматически удалять через 30 дней
        </label>
        <p className="text-muted">{trash.enabled ? 'Срок проверяется при открытии библиотеки.' : 'Игры остаются в корзине до ручного удаления.'} Медиа с учётом общих файлов · {(trash.bytes / 1048576).toFixed(1)} МБ</p>
        {!trash.items.length && <p>Корзина пуста.</p>}
        {trash.items.map(item => <div key={item.id} className={row}>
          <div className="min-w-40 flex-1">{item.game.title}
            <p className="text-sm text-muted">Удалена {date(item.date)}</p>
            {trash.enabled && <p className="text-sm">Очистка с {date(item.date + lifetime)}</p>}
          </div>
          <button className={button} onClick={() => run(() => undelete(item.id), 'Игра восстановлена.')}>Восстановить</button>
          <button className={button} onClick={() => {
            if (confirm('Удалить «' + item.game.title + '» со всеми версиями безвозвратно?'))
              void run(() => purgeTrash([item]), 'Игра удалена навсегда.')
          }}>Удалить навсегда</button>
        </div>)}
        {!!trash.items.length && <button className={button} onClick={() => {
          if (confirm('Безвозвратно удалить все игры из корзины и их версии?'))
            void run(() => purgeTrash(trash.items), 'Корзина очищена.')
        }}>Очистить корзину</button>}
      </>}
    </fieldset>
    {error && <p className="mt-4" role="alert">{error}</p>}
    <p className="mt-3" role="status">{busy || notice}</p>
  </dialog>
}
