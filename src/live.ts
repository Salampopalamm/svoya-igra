import { APP_KEY } from './site'
import type { HallDiagnostic, HallStamp } from './feedbackDiagnostics'
import type { GameProgress } from './game'
import type { MediaProblem } from './preload'
import type { LogEntry } from './log'
import type { BranchState } from './tree'
import type { AuctionState, CatState } from './catAuction'
import type { HintState } from './hints'
import type { Game, HallSizes, MediaRef, PlaceTarget, Placement } from './types'

// «Живое» состояние игры, которое пульт передаёт экрану зала.
// Предпросмотр и история отмен сюда НЕ входят — они существуют только на пульте.

export type Current = { categoryId: string; questionId: string } | null

export type LiveState = {
  game: Game
  roundId: string | null // какой раунд сейчас на табло (null — первый)
  current: Current // открытый вопрос (null — табло)
  slideIndex: number // какой слайд открытого вопроса сейчас в зале (с нуля)
  showAnswer: boolean // показан ли ответ в зале
  answeringTeamId: string | null // какая команда сейчас отвечает (подсветка)
  turnTeamId: string | null // чей ход: команда выбирает ячейку и отвечает первой; после вопроса ход идёт по кругу
  triedTeamIds: string[] // кто уже ошибся на открытом вопросе — им перехватывать нельзя
  viewOnly?: boolean // открыт уже сыгранный вопрос — только показать: счёт и ход не меняются
  screenHidden: boolean // экран зала скрыт заставкой
  hallMouse?: boolean // управлять мышью прямо на экране зала (ячейки, панель внизу); пусто — включено, false — ведущий выключил
  resizeHall?: boolean // режим «Растянуть в зале»: у объектов в зале рамки и уголки, их тянут мышью
  timer: TimerState | null // таймер открытого вопроса (null — у вопроса нет таймера)
  video: VideoState | null // видео в зале, которым управляет ведущий (null — ни одно не запускали)
  final?: FinalState | null // ход финального раунда (функции — в final.ts); в старых сохранениях его нет
  rehearsal?: boolean // идёт репетиция: в зале метка, а после неё партия вернётся как была
  branch?: BranchState | null // открыт ветвящийся вопрос: на каком он шаге (функции — в tree.ts)
  unlockedIds?: string[] // скрытые вопросы, которые уже открыли (вариантом дерева или ведущий)
  unlockedRoundIds?: string[] // скрытые раунды, которые уже открыли (правилом или ведущий)
  rulesDone?: string[] // правила, которые ведущий уже выполнил или пропустил — больше не предлагаем
  shownMedia?: MediaRef | null // картинка или видео во весь экран зала (действие правила)
  shownText?: string | null // надпись во весь экран зала (действие правила)
  log?: LogEntry[] // журнал партии: кто, за что и сколько получил (log.ts)
  cat?: CatState | null // открыт «Кот в мешке»: кому его отдали (функции — catAuction.ts)
  auction?: AuctionState | null // открыт аукцион: ставки команд, идут ли ещё торги
  turnBeforeRound?: { roundId: string; turnTeamId: string | null } | null // ход до перехода в новый раунд (вернулись, ничего не сыграв, — ход как был)
  hint?: HintState | null // подсказки открытого вопроса: сколько показали, какая сейчас в зале (hints.ts)
  marks?: Record<string, boolean> // вопрос «для всех команд»: кто ответил верно / неверно (отмечает ведущий; нет отметки — не ответили)
}

// Финальный раунд: убирание тем → ставки → вопрос → итоги.
// Ставки и отметки «верно» есть в состоянии, но зал показывает их только на итогах.
export type FinalState = {
  roundId: string // какой раунд — финал
  phase: 'themes' | 'bets' | 'question' | 'results'
  removedIds: string[] // убранные темы (id категорий)
  bets: Record<string, number> // ставки команд (id команды → ставка)
  correct: Record<string, boolean> // кто ответил верно (отмечает ведущий)
}

// Видео в зале. Со звуком оно играет в окне зала, на пульте — его копия без звука.
// seq растёт с каждой командой ведущего: зал по нему понимает, что пора перемотать и запустить / остановить.
export type VideoState = {
  diagnosticAttempt?: number // номер замера запуска или перемотки на DEV
  mediaId: string // какой ролик (остальные стоят)
  playing: boolean
  time: number // с какой секунды играть или где стоять
  volume: number // 0…1
  seq: number
}

// Что окно зала сообщает пульту
export type HallStatus = 'waiting-click' | 'ready' | 'closed'

// Таймер вопроса. Пока идёт — помним момент окончания (пульт и зал на одном компьютере, часы общие),
// на паузе — сколько осталось.
export type TimerState = {
  totalSec: number
  endsAt: number | null // идёт до этого момента (Date.now()); null — стоит
  leftMs: number // сколько осталось, пока таймер стоит
}

export function newTimer(totalSec: number | undefined): TimerState | null {
  return totalSec ? { totalSec, endsAt: null, leftMs: totalSec * 1000 } : null
}

// Сколько осталось, мс
export function timeLeft(timer: TimerState, now = Date.now()): number {
  return timer.endsAt === null ? timer.leftMs : Math.max(0, timer.endsAt - now)
}

export function startTimer(timer: TimerState, now = Date.now()): TimerState {
  const left = timeLeft(timer, now)
  // Время вышло — запускаем сначала
  return { ...timer, endsAt: now + (left > 0 ? left : timer.totalSec * 1000), leftMs: 0 }
}

export function pauseTimer(timer: TimerState, now = Date.now()): TimerState {
  return { ...timer, endsAt: null, leftMs: timeLeft(timer, now) }
}

// 75 000 мс → «1:15»; округляем вверх, чтобы «0:00» появлялось ровно в конце
export function formatTime(ms: number): string {
  const sec = Math.ceil(ms / 1000)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

export type Message =
  | { type: 'state'; state: LiveState; diagnostic?: HallStamp } // пульт → зал, номер отправки только на DEV
  | { type: 'hello' } // зал → пульт: «пришли состояние»
  | { type: 'hall'; status: HallStatus } // зал → пульт: ждёт клика / готов (звук разрешён) / закрыт
  | { type: 'hall-media'; gameId?: string; done: number; total: number; broken?: number; problems?: MediaProblem[] } // зал → пульт: результат проверки файлов
  | { type: 'hall-diagnostic'; report: HallDiagnostic } // DEV: подтверждение получения состояния и события видео
  | { type: 'hall-action'; action: HallAction } // зал → пульт: ведущий нажал мышью на экране зала
  | { type: 'host'; instance: string; reply?: boolean } // пульт → пультам: «я открыт» (два пульта сразу — предупреждение)
  | { type: 'host-bye'; instance: string } // пульт закрылся

// Включена ли «Мышь в зале» (по умолчанию — да: мышь в руке у ведущего, а не у зрителей)
export function hallMouseOn(s: Pick<LiveState, 'hallMouse'>): boolean {
  return s.hallMouse !== false
}

// Что ведущий может сделать мышью прямо на экране зала (если на пульте включено «Мышь в зале»).
// Зал только просит — решает и меняет игру пульт, как будто ведущий нажал у себя.
export type HallAction =
  | { kind: 'open'; categoryId: string; questionId: string } // открыть ячейку табло
  | { kind: 'slide'; delta: number } // слайд назад / вперёд
  | { kind: 'timer' } // запустить / остановить таймер
  | { kind: 'answer' } // показать ответ
  | { kind: 'team'; teamId: string } // эта команда отвечает (перехват)
  | { kind: 'correct' } // «Верно» отвечающей команде
  | { kind: 'wrong' } // «Неверно» отвечающей команде
  | { kind: 'close' } // закрыть вопрос, вернуться к табло
  // Режим «Растянуть в зале» (работает и без «Мыши в зале»):
  | { kind: 'size'; id: keyof HallSizes; value: number } // ведущий растянул текст, картинки или таймер — новый размер, %
  | { kind: 'item-size'; key: string; value: number } // растянул отдельную ячейку, категорию, команду или шапку
  | { kind: 'place'; questionId: string; target: PlaceTarget; place: Placement } // передвинул объект слайда со своей расстановкой
  | { kind: 'resize-done' } // «Готово» — выключить режим

// Канал связи между окнами одного браузера
export const CHANNEL = APP_KEY

// Ход партии хранится отдельно для каждой игры: открыли на пульте другую игру — счёт первой не пропадает.
// v3 — партия у каждой игры своя (в v2 была одна на весь браузер)
const STATE_PREFIX = `${APP_KEY}:live:v3:`
const OLD_STATE_KEY = `${APP_KEY}:live:v2`
const REHEARSAL_PREFIX = `${APP_KEY}:rehearsal:v2:`
const OLD_REHEARSAL_KEY = `${APP_KEY}:rehearsal`

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

// При отказе пульт предупредит ведущего. Прежние сохранения остаются на месте.
function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function remove(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    // ничего страшного
  }
}

type SavedState = Partial<Omit<LiveState, 'game'>> & { game: GameProgress }

// Старое сохранение читается и тогда, когда для его переноса пока не хватает места.
function readParty<T extends SavedState>(gameId: string, prefix: string, oldKey: string): T | null {
  const key = prefix + gameId
  const saved = readJson<T>(key)
  if (saved?.game?.id === gameId) return saved
  const old = readJson<T>(oldKey)
  if (old?.game?.id !== gameId) return null
  if (writeJson(key, old)) remove(oldKey)
  return old
}

function clearParty(gameId: string, prefix: string, oldKey: string) {
  remove(prefix + gameId)
  if (readJson<SavedState>(oldKey)?.game?.id === gameId) remove(oldKey)
}

// Сохранённая партия этой игры (на случай, если вкладку пульта случайно закрыли)
export function loadState(gameId: string): SavedState | null {
  return readParty(gameId, STATE_PREFIX, OLD_STATE_KEY)
}

// false — партия не записалась: если закрыть вкладку пульта, счёт пропадёт
export function saveState(state: LiveState): boolean {
  // Форма совместима с прошлыми версиями. Тексты и оформление пульт берёт из самой игры.
  const game: GameProgress = {
    id: state.game.id,
    teams: state.game.teams.map(({ id, score }) => ({ id, score })),
    rounds: state.game.rounds.map((r) => ({
      categories: r.categories.map((c) => ({
        questions: c.questions.filter((q) => q.played).map(({ id }) => ({ id, played: true })),
      })),
    })),
  }
  return writeJson(STATE_PREFIX + game.id, { ...state, game })
}

export function clearState(gameId: string) {
  clearParty(gameId, STATE_PREFIX, OLD_STATE_KEY)
}

// Начата ли у игры партия (для пометки в «Моих играх»)
export function partySummary(gameId: string, firstRound?: string) {
  const saved = loadState(gameId)
  if (!saved) return null
  const played = saved.game.rounds.flatMap(r => r.categories).flatMap(c => c.questions).filter(q => q.played).length
  if (!played && !saved.current && !saved.rehearsal && !saved.final && !saved.log?.length &&
      !(firstRound && saved.roundId && firstRound !== saved.roundId) &&
      !saved.game.teams.some(team => team.score !== 0)) return null
  return { played, roundId: saved.roundId, rehearsal: saved.rehearsal }
}

export function hasSavedState(gameId: string, firstRound?: string): boolean {
  return !!partySummary(gameId, firstRound)
}

// Репетиция: партия, какой она была до репетиции. Лежит отдельно — на случай перезагрузки пульта посреди репетиции.
export function saveRehearsal(state: LiveState) {
  return writeJson(REHEARSAL_PREFIX + state.game.id, state)
}

export function loadRehearsal(gameId: string): LiveState | null {
  return readParty<LiveState>(gameId, REHEARSAL_PREFIX, OLD_REHEARSAL_KEY)
}

export function clearRehearsal(gameId: string) {
  clearParty(gameId, REHEARSAL_PREFIX, OLD_REHEARSAL_KEY)
}

// Если восстановление сорвётся, оставляем исходную партию для следующей попытки.
export function restoreRehearsal(gameId: string): LiveState | null {
  const original = loadRehearsal(gameId)
  if (!original) return null
  const restored = { ...original, rehearsal: false, video: null }
  if (!saveState(restored)) return null
  clearRehearsal(gameId)
  return restored
}

// Пульт сломался на открытом вопросе: закрыть его в сохранённой партии (счёт и сыгранные ячейки остаются)
export function closeSavedQuestion(gameId: string) {
  const saved = loadState(gameId)
  if (!saved) return
  writeJson(STATE_PREFIX + gameId, {
    ...saved,
    current: null,
    slideIndex: 0,
    showAnswer: false,
    answeringTeamId: null,
    triedTeamIds: [],
    viewOnly: false,
    timer: null,
    video: null,
    branch: null,
    shownMedia: null,
    shownText: null,
    resizeHall: false,
  } satisfies SavedState)
}
