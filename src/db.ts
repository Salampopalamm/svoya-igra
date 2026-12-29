import { expired, pruneVersions, sameContent, type Snapshot, type TrashItem } from './history'
import { clearState, clearRehearsal } from './live'
import { allMediaIds } from './game'
import { APP_KEY } from './site'
import Dexie, { liveQuery, type EntityTable } from 'dexie'
import { demoGame } from './data/demoGame'
import { demoMediaFiles } from './data/demoMedia'
import { repairGame } from './repairGame'
import { BIG_FILE, shrinkImage } from './shrinkImage'
import { DRAFT_KEY, draftMedia, hasDraftChanges, parseDraft, type Draft, type StoredDraft } from './wizard'
import type { Content, Game, MediaFile, MediaRef, MediaType, Question } from './types'

// Хранилище в браузере (IndexedDB через библиотеку Dexie):
//   games — игры (вопросы, команды, оформление); файлы в них — только ссылками MediaRef;
//   drafts — незаконченные игры из мастера, со своими шагами и ссылками на файлы;
//   media — сами файлы: картинки, музыка, видео.
// Так замена картинки не трогает игру, а игра не раздувается от тяжёлых файлов.

const db = new Dexie(APP_KEY) as Dexie & {
  versions: EntityTable<Snapshot, 'id'>
  trash: EntityTable<TrashItem, 'id'>
  settings: EntityTable<{ id: string; enabled: boolean }, 'id'>
  games: EntityTable<Game, 'id'>
  drafts: EntityTable<StoredDraft, 'id'>
  media: EntityTable<MediaFile, 'id'>
}

db.version(1).stores({
  games: 'id, updatedAt', // ключ — id, сортируем по дате изменения
})

// Версия 2: таблица файлов; вопрос теперь состоит из слайдов (раньше — одно поле prompt)
db.version(2)
  .stores({
    games: 'id, updatedAt',
    media: 'id',
  })
  .upgrade(async (tx) => {
    await tx
      .table('games')
      .toCollection()
      .modify((game: Game, ref: { value: Game }) => {
        // Тестовую игру просто заменяем новой — в ней появились вопросы с картинкой и музыкой
        ref.value = game.id === demoGame.id ? { ...demoGame, updatedAt: game.updatedAt } : upgradeGame(game)
      })
    await tx.table('media').bulkPut(demoMediaFiles())
  })

// Версия 3: несколько черновиков. Старый черновик читаем из localStorage при открытии «Моих игр».
db.version(3).stores({ drafts: 'id, updatedAt' })

db.version(4).stores({ versions: 'id, gameId', trash: 'id, date', settings: 'id' })

// Старые игры: вопрос с полем prompt превращаем в вопрос с одним слайдом
type LegacyQuestion = Question & { prompt?: Content }

export function upgradeGame(game: Game): Game {
  return {
    ...game,
    rounds: game.rounds.map((round) => ({
      ...round,
      categories: round.categories.map((category) => ({
        ...category,
        questions: category.questions.map((q: LegacyQuestion) => {
          if (q.slides?.length) return q
          const { prompt, ...rest } = q
          return { ...rest, slides: [prompt ?? {}] }
        }),
      })),
    })),
  }
}

// Все игры, новые сверху. Если игр нет — кладём тестовую, чтобы было с чем попробовать.
export async function listGames(): Promise<Game[]> {
  await db.transaction('rw', [db.games, db.settings, db.media], async () => {
    if (await db.settings.get('initialized')) return
    if (!(await db.games.count())) {
      await db.media.bulkPut(demoMediaFiles())
      await db.games.put({ ...demoGame, updatedAt: Date.now() })
    }
    await db.settings.put({ id: 'initialized', enabled: true })
  })
  const games = await db.games.orderBy('updatedAt').reverse().toArray()
  return games.map(repairGame).filter((g): g is Game => !!g)
}

// Игру из хранилища всегда чиним (repairGame.ts): испорченное поле не уронит пульт или редактор
export async function getGame(id: string): Promise<Game | undefined> {
  const game = await db.games.get(id)
  return (game && repairGame(game)) || undefined
}

export async function saveGame(game: Game) {
  const id = await db.games.put({ ...game, updatedAt: Date.now() })
  tellOtherWindows(game.id)
  return id
}

// Поменять в сохранённой игре только часть (например, оформление), не трогая остальное.
// Пульт так запоминает вид команд, не записывая в хранилище счёт текущей партии.
export async function updateStoredGame(id: string, change: (g: Game) => Game) {
  await db.transaction('rw', db.games, async () => {
    const game = await db.games.get(id)
    if (!game) return
    const next = change(repairGame(game) ?? game)
    if (!sameContent(game, next)) await db.games.put({ ...next, updatedAt: Date.now() })
  })
  tellOtherWindows(id)
}

export function versionsFor(gameId: string) {
  return db.versions.where({ gameId }).reverse().sortBy('date')
}

async function snapshot(game: Game, label = '', id: string = crypto.randomUUID()) {
  const versions = await versionsFor(game.id)
  const date = Math.max(Date.now(), (versions[0]?.date ?? 0) + 1)
  const entry = { id, game, gameId: game.id, date, label }
  await db.versions.add(entry)
  await db.versions.bulkDelete(pruneVersions([entry, ...versions]).map(v => v.id))
}

// Первая правка за сеанс сохраняет исходник в той же транзакции, что и правку.
export async function saveEdit(game: Game, session: string, first: boolean) {
  await db.transaction('rw', [db.games, db.versions], async () => {
    const current = await db.games.get(game.id)
    if (!current) throw new Error('Игра удалена. Проверьте корзину.')
    if (sameContent(current, game)) return
    if (first && !(await db.versions.get(session))) await snapshot(current, '', session)
    await db.games.put({ ...game, updatedAt: Date.now() })
  })
  tellOtherWindows(game.id)
}

export function nameVersion(id: string, label: string) {
  return db.transaction('rw', [db.games, db.versions], async () => {
    const game = await db.games.get(id)
    if (!game || !label.trim()) throw new Error('Нужны игра и название версии.')
    await snapshot(game, label.trim())
  })
}

export async function restoreVersion(id: string) {
  const gameId = await db.transaction('rw', [db.games, db.versions], async () => {
    const version = await db.versions.get(id)
    const current = version && await db.games.get(version.gameId)
    if (!version || !current) throw new Error('Версия или игра уже удалена.')
    await snapshot(current)
    await db.games.put({ ...version.game, updatedAt: Date.now() })
    return current.id
  })
  clearState(gameId)
  clearRehearsal(gameId)
  tellOtherWindows(gameId)
}

export async function dropVersion(id: string) {
  await db.transaction('rw', db.tables, async () => {
    const version = await db.versions.get(id)
    if (!version) return
    await db.versions.delete(id)
    await deleteUnusedMedia(allMediaIds(version.game))
  })
}

export function moveToTrash(id: string) {
  return db.transaction('rw', [db.games, db.trash], async () => {
    const game = await db.games.get(id)
    if (!game) return
    await db.trash.add({ id, game, date: Date.now() })
    await db.games.delete(id)
  })
}

export function undelete(id: string) {
  return db.transaction('rw', [db.games, db.trash], async () => {
    const item = await db.trash.get(id)
    if (!item) throw new Error('Игра уже удалена.')
    await db.games.add(item.game)
    await db.trash.delete(id)
  })
}

export async function setCleanup(enabled: boolean) {
  await db.settings.put({ id: 'cleanup', enabled })
}

export async function trashInfo() {
  const items = await db.trash.orderBy('date').reverse().toArray()
  const enabled = !!(await db.settings.get('cleanup'))?.enabled
  const versions = await db.versions.where('gameId').anyOf(items.map(i => i.id)).toArray()
  const bytes = await mediaBytes([...items, ...versions].flatMap(i => allMediaIds(i.game)))
  return { items, enabled, bytes }
}

// Без списка удаляем только просроченные записи и только при явном согласии.
export async function purgeTrash(selected?: TrashItem[]) {
  const ids = await db.transaction('rw', db.tables, async () => {
    const items = await db.trash.toArray()
    const targets = selected
      ? items.filter(i => selected.some(s => s.id === i.id && s.date === i.date))
      : expired(items, !!(await db.settings.get('cleanup'))?.enabled, Date.now())
    const ids = targets.map(t => t.id)
    if (!ids.length) return ids
    const versions = await db.versions.where('gameId').anyOf(ids).toArray()
    await db.versions.bulkDelete(versions.map(v => v.id))
    await db.trash.bulkDelete(ids)
    const media = [...targets, ...versions].flatMap(i => allMediaIds(i.game))
    await deleteUnusedMedia([...new Set(media)])
    return ids
  })
  for (const id of ids) {
    clearState(id)
    clearRehearsal(id)
  }
}

// ---- Черновики мастера ----

export async function migrateLegacyDraft() {
  const raw = legacyDraft()
  if (!raw) return
  let draft: Draft | null
  try {
    draft = parseDraft(JSON.parse(raw))
  } catch {
    return
  }
  if (!draft) return
  if (hasDraftChanges(draft)) {
    const previous = draft
    await db.transaction('rw', db.drafts, async () => {
      const id = 'legacy'
      if (legacyDraft() === raw && !(await db.drafts.get(id))) {
        await db.drafts.add({ ...previous, id, updatedAt: Date.now() })
      }
    })
  }
  // Убираем старую запись только после того, как новый черновик записался.
  if (legacyDraft() === raw) {
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {
      // Копия уже в базе. Если браузер не удалил старую запись, повторный перенос её не заменит.
    }
  }
}

export function watchDrafts(listener: (drafts: StoredDraft[]) => void, onError: () => void) {
  const subscription = liveQuery(() => db.drafts.orderBy('updatedAt').reverse().toArray()).subscribe({
    next: listener,
    error: onError,
  })
  return () => subscription.unsubscribe()
}

export function getDraft(id: string) {
  return db.drafts.get(id)
}

export class DraftChangedError extends Error {}

async function checkDraftVersion(id: string, savedAt: number | undefined) {
  const current = await db.drafts.get(id)
  if (current?.updatedAt !== savedAt) throw new DraftChangedError()
}

export function saveDraft(id: string, draft: Draft, savedAt: number | undefined) {
  return db.transaction('rw', db.drafts, async () => {
    await checkDraftVersion(id, savedAt)
    const updatedAt = Math.max(Date.now(), (savedAt ?? 0) + 1)
    await db.drafts.put({ ...draft, id, updatedAt })
    return updatedAt
  })
}

export async function deleteDraft(id: string) {
  const draft = await db.transaction('rw', db.drafts, async () => {
    const saved = await db.drafts.get(id)
    await db.drafts.delete(id)
    return saved
  })
  if (draft) await deleteUnusedMedia(draftMedia(draft).map(({ id }) => id)).catch(() => undefined)
}

export async function finishDraft(id: string, game: Game, savedAt: number | undefined) {
  await db.transaction('rw', [db.games, db.drafts], async () => {
    await checkDraftVersion(id, savedAt)
    await db.games.add({ ...game, updatedAt: Date.now() })
    await db.drafts.delete(id)
  })
  tellOtherWindows(game.id)
}

export function saveImportedDraft(draft: StoredDraft, files: MediaFile[]) {
  return db.transaction('rw', [db.drafts, db.media], async () => {
    await db.media.bulkAdd(files)
    await db.drafts.add(draft)
  })
}

// ---- Другие окна ----
// Игру могут менять сразу два окна (редактор и пульт, две вкладки редактора). Сохранили — сообщаем остальным,
// чтобы они взяли свежую игру и при следующей правке не вернули старое.

const WINDOW_ID = crypto.randomUUID() // это окно: свои же сообщения не слушаем
const GAMES_CHANNEL = `${APP_KEY}:games`
type GameSaved = { gameId: string; from: string }
let sender: BroadcastChannel | null = null

function tellOtherWindows(gameId: string) {
  try {
    sender ??= new BroadcastChannel(GAMES_CHANNEL)
    sender.postMessage({ gameId, from: WINDOW_ID } satisfies GameSaved)
  } catch {
    // старый браузер без BroadcastChannel — просто не сообщим
  }
}

// Слушать: игру сохранило другое окно. Возвращает «перестать слушать».
export function onGameSavedElsewhere(listener: (gameId: string) => void): () => void {
  const channel = new BroadcastChannel(GAMES_CHANNEL)
  channel.onmessage = (e: MessageEvent<GameSaved>) => {
    if (e.data.from !== WINDOW_ID) listener(e.data.gameId)
  }
  return () => channel.close()
}

// ---- Файлы ----

export function getMedia(id: string) {
  return db.media.get(id)
}

export function addImportedGame(game: Game, files: MediaFile[]) {
  return db.transaction('rw', [db.games, db.media], async () => {
    await db.media.bulkAdd(files)
    await db.games.add({ ...game, updatedAt: Date.now() })
  })
}

export const MAX_FILE_MB = 200

// Какой это файл — по его типу, а если браузер тип не определил, то по расширению
function mediaTypeOf(file: File): MediaType | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (file.type === 'image/gif' || ext === 'gif') return 'gif'
  if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(ext)) return 'image'
  if (file.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'audio'
  if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)) return 'video'
  return null
}

// Положить файл с компьютера в хранилище. Возвращает ссылку, которую сохраняем в игре.
// Если файл не подходит — ошибка с понятным текстом для пользователя.
// Большие картинки сначала уменьшаем (shrinkImage.ts) — так и огромное фото с телефона поместится в лимит.
export async function addMediaFile(original: File): Promise<MediaRef> {
  const type = mediaTypeOf(original)
  if (!type) throw new Error(`«${original.name}» — не картинка, не музыка и не видео. Такой файл добавить нельзя.`)
  const file = type === 'image' ? await shrinkImage(original) : original
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new Error(
      `«${file.name}» больше ${MAX_FILE_MB} МБ. Сожмите файл (для видео подойдёт программа HandBrake) и попробуйте снова.`,
    )
  }
  const ref: MediaRef = { id: crypto.randomUUID(), type, name: file.name }
  await db.media.put({ ...ref, blob: file })
  return ref
}

// Повторно проверяем ссылки при удалении: список ненужных файлов мог устареть.
export function deleteUnusedMedia(ids: string[]) {
  return db.transaction('rw', [db.games, db.drafts, db.media, db.trash, db.versions], async () => {
    const used = await usedMediaRefs()
    if (used !== null) await db.media.bulkDelete(ids.filter((id) => !used.includes(id)))
  })
}

export function deleteMediaIfUnused(id: string) {
  return deleteUnusedMedia([id])
}

function legacyDraft() {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? ''
  } catch {
    return null // браузер не дал проверить старое хранилище
  }
}

async function usedMediaRefs() {
  const records = await Promise.all([db.games.toArray(), db.drafts.toArray(), db.trash.toArray(), db.versions.toArray()])
  const legacy = legacyDraft()
  return legacy === null ? null : JSON.stringify(records) + legacy
}

// Ненужные файлы: на них не ссылается ни одна игра и ни один черновик мастера.
// Так бывает, если черновик бросили или браузер закрыли посреди правки. Место они занимают зря.
export async function findUnusedMedia(): Promise<{ ids: string[]; bytes: number }> {
  const used = await usedMediaRefs()
  if (used === null) return { ids: [], bytes: 0 }
  const ids: string[] = []
  let bytes = 0
  await db.media.each((file) => {
    if (used.includes(file.id)) return
    ids.push(file.id)
    bytes += file.blob?.size ?? 0
  })
  return { ids, bytes }
}

export function deleteMediaFiles(ids: string[]) {
  return db.media.bulkDelete(ids)
}

// Фото, которые кнопка уже уменьшала (или пробовала), — чтобы не предлагать их снова
const SHRINK_TRIED_KEY = `${APP_KEY}:shrink-tried`

function shrinkTried(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SHRINK_TRIED_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

// Большие фото, добавленные до того, как программа стала их уменьшать (25.11.2026), — их можно уменьшить кнопкой
export async function findBigImages(): Promise<{ ids: string[]; bytes: number }> {
  const tried = new Set(shrinkTried())
  const ids: string[] = []
  let bytes = 0
  await db.media.each((file) => {
    if (file.type !== 'image' || !file.blob || file.blob.size <= BIG_FILE || tried.has(file.id)) return
    ids.push(file.id)
    bytes += file.blob.size
  })
  return { ids, bytes }
}

// Уменьшить сохранённые фото (shrinkImage.ts). Ссылки в играх не меняются — id файла тот же.
// Возвращает, сколько байт освободилось. onProgress(готово, всего) — для строки «Уменьшаю фото: 3 из 12».
export async function shrinkStoredImages(ids: string[], onProgress?: (done: number, total: number) => void) {
  let saved = 0
  const tried: string[] = []
  for (const [i, id] of ids.entries()) {
    onProgress?.(i, ids.length)
    const stored = await db.media.get(id)
    if (!stored || stored.type !== 'image') continue
    const original = new File([stored.blob], stored.name, { type: stored.blob.type })
    const smaller = await shrinkImage(original)
    // Больше не предлагаем: повторное сжатие только портит картинку
    tried.push(id)
    if (smaller === original) continue // уменьшать не нужно или не вышло — оставляем как было
    await db.media.put({ ...stored, name: smaller.name, blob: smaller })
    saved += original.size - smaller.size
  }
  onProgress?.(ids.length, ids.length)
  try {
    if (tried.length) localStorage.setItem(SHRINK_TRIED_KEY, JSON.stringify([...shrinkTried(), ...tried]))
  } catch {
    // хранилище недоступно — кнопка просто предложит их ещё раз
  }
  return saved
}

// Сколько весят все файлы игры, байт (столько примерно и будет файл .zip)
export async function mediaBytes(ids: string[]): Promise<number> {
  const files = await db.media.bulkGet([...new Set(ids)])
  return files.reduce((sum, f) => sum + (f?.blob?.size ?? 0), 0)
}

// ---- Сохранность хранилища ----

// Попросить браузер не стирать игры сам, когда на диске мало места. true — браузер обещал не стирать.
// Chrome решает сам и молча, Firefox может спросить разрешение.
export async function protectStorage(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

// Сколько места занимают игры и файлы этого сайта, байт (null — браузер не говорит)
export async function storageUsed(): Promise<number | null> {
  try {
    return (await navigator.storage?.estimate?.())?.usage ?? null
  } catch {
    return null
  }
}
