import { APP_KEY, BUILD_VERSION, feedbackScreen } from './site'
import type { HallStatus, Message, VideoState } from './live'

export type HallStamp = { host: string; number: number }
type Viewport = { width: number; height: number }
export type MediaSignal = 'ready' | 'playing' | 'waiting' | 'blocked' | 'play-failed' | 'missing' | 'error'
export type HallDiagnostic =
  | { kind: 'received'; stamp: HallStamp; viewport: Viewport }
  | { kind: 'viewport'; stamp: HallStamp; viewport: Viewport }
  | { kind: 'media'; stamp: HallStamp; signal: MediaSignal; seq?: number; code?: number }
  | { kind: 'failure'; stamp: HallStamp; detail: string }

const MEDIA_SIGNALS: Record<MediaSignal, string> = {
  ready: 'Видео готово к показу',
  playing: 'Видео играет',
  waiting: 'Видео ждёт данные',
  blocked: 'Браузер заблокировал запуск со звуком',
  'play-failed': 'Запуск видео не удался',
  missing: 'Файл видео отсутствует в браузере',
  error: 'Браузер сообщил об ошибке видео',
}
const MEDIA_CODES: Record<number, string> = {
  1: 'загрузка прервана', 2: 'сбой при чтении', 3: 'ошибка декодирования', 4: 'формат не поддерживается',
}
const HALL_STATUS: Record<HallStatus, string> = {
  ready: 'готов', 'waiting-click': 'ждёт нажатия на заставку', closed: 'закрыт',
}
const clock = (at: number) => new Date(at).toTimeString().slice(0, 8)

// На DEV подтверждаем получение каждого состояния. Номер привязан к конкретному пульту,
// поэтому ответ на чужую или более раннюю отправку не подтвердит новое состояние.
export class HallDiagnostics {
  private host: string
  private number = 0
  private sentAt = 0
  private received?: { number: number; at: number; viewport: Viewport }
  private status?: HallStatus
  private files?: { done: number; total: number; broken?: number }
  private video?: VideoState
  private events: string[] = []
  private fault?: { at: number; detail: string }

  constructor(host: string) { this.host = host }

  sent(video: VideoState | null, at: number): HallStamp {
    this.sentAt = at
    if (video && (this.video?.seq !== video.seq || this.video.mediaId !== video.mediaId)) {
      this.event(at, `Пульт · команда видео №${video.seq}: ${video.playing ? 'играть' : 'на паузе'}, с ${Math.round(video.time)} с`)
    }
    this.video = video ?? undefined
    return { host: this.host, number: ++this.number }
  }

  updateStatus(status: HallStatus) {
    this.status = status
    if (status === 'closed') {
      this.received = undefined
      this.files = undefined
    }
  }

  updateFiles(files: { done: number; total: number; broken?: number }) {
    this.files = files
  }

  accept(report: HallDiagnostic, at: number) {
    const { stamp } = report
    if (stamp.host !== this.host || stamp.number < 1 || stamp.number > this.number) return
    if (report.kind === 'received') {
      if (!this.received || stamp.number >= this.received.number) {
        this.received = { number: stamp.number, at, viewport: report.viewport }
      }
      return
    }
    if (report.kind === 'viewport') {
      if (this.received?.number === stamp.number) this.received.viewport = report.viewport
      return
    }
    if (report.kind === 'failure') {
      this.fault = { at, detail: report.detail }
      return
    }
    const reason = report.code == null ? '' : MEDIA_CODES[report.code] ?? ''
    const command = report.seq == null ? '' : ` · команда №${report.seq}`
    this.event(at, `Зал · ${MEDIA_SIGNALS[report.signal]}${command}${reason ? ` · ${reason}` : ''}`)
  }

  audio(signal: 'ready' | 'playing' | 'waiting' | 'missing' | 'error', at: number, code?: number) {
    const description = {
      ready: 'Музыка готова', playing: 'Музыка играет', waiting: 'Музыка ждёт данные',
      missing: 'Файл музыки отсутствует', error: 'Ошибка воспроизведения музыки',
    }[signal]
    const reason = code == null ? '' : MEDIA_CODES[code] ?? ''
    this.event(at, `Пульт · ${description}${reason ? ` · ${reason}` : ''}`)
  }

  private event(at: number, description: string) {
    const line = `${clock(at)}  ${description}`
    if (this.events.at(-1) === line) return
    this.events = [...this.events.slice(-7), line]
  }

  capture() {
    const lines = [`Зал · ${this.status ? HALL_STATUS[this.status] : 'окно ещё не ответило'}`]
    if (this.number) lines.push(`Пульт отправил состояние №${this.number} в ${clock(this.sentAt)}`)
    if (this.received) {
      const { number, at, viewport } = this.received
      lines.push(`Зал получил состояние №${number} в ${clock(at)} · окно ${viewport.width} × ${viewport.height}`)
    }
    if (this.number && this.received?.number !== this.number) lines.push('Последнее состояние ждёт подтверждения зала')
    if (this.files) {
      const { done, total, broken } = this.files
      lines.push(`Предзагрузка зала · проверено ${done} из ${total}${broken === undefined ? '' : ` · проблемных ${broken}`}`)
    }
    if (this.fault) lines.push(`Последний сбой экрана зала в ${clock(this.fault.at)} · ${this.fault.detail}`)
    return { hall: lines.join('\n'), media: [...lines, ...this.events].join('\n') }
  }
}

let activeHost: { hash: string; diagnostics: HallDiagnostics } | undefined
export function registerHallDiagnostics(hash: string, diagnostics: HallDiagnostics) {
  activeHost = { hash, diagnostics }
  return () => {
    if (activeHost?.diagnostics === diagnostics) activeHost = undefined
  }
}

export function hallDiagnosticsAt(hash: string) {
  return activeHost?.hash === hash ? activeHost.diagnostics.capture() : undefined
}

const FAILURE_KEY = `${APP_KEY}:last-failure`
const ERROR_NAMES = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError',
  'NetworkError', 'NotAllowedError', 'NotSupportedError', 'QuotaExceededError', 'VersionError'])
const ERROR_REASONS: [RegExp, string][] = [
  [/failed to fetch dynamically imported|loading chunk/i, 'Не загрузилась часть сайта'],
  [/cannot read properties of|undefined is not an object/i, 'В программе отсутствует ожидаемое значение'],
  [/is not a function/i, 'В программе недоступна ожидаемая операция'],
]

// Сохраняем причину в коротком виде. Сообщение и стек целиком могут содержать текст игры или адреса.
function errorDetails(error: unknown) {
  if (!(error instanceof Error)) return 'Ошибка приложения'
  const name = ERROR_NAMES.has(error.name) ? error.name : 'Ошибка приложения'
  const reason = ERROR_REASONS.find(([pattern]) => pattern.test(error.message))?.[1]
  const frames = error.stack?.split('\n').filter(line => /^\s*at\s|^[\w$.]*@/.test(line)).join('\n')
  const location = frames?.match(/[/\\]([\w-]+[.-][\w-]+\.js:\d+:\d+)(?:\)|\s|$)/)?.[1]
  return [name, reason, location].filter(Boolean).join(' · ')
}

export function failureReport(error: unknown, hash: string, at: number, version: string) {
  const header = [version && `DEV ${version}`, feedbackScreen(hash), new Date(at).toLocaleString('ru-RU')].filter(Boolean).join(' · ')
  return `${header}\n${errorDetails(error)}`
}

let lastFailure = ''
let hallStamp: HallStamp | undefined

export function setHallStamp(stamp?: HallStamp) { hallStamp = stamp }

export function rememberFailure(error: unknown) {
  const hash = window.location.hash
  lastFailure = failureReport(error, hash, Date.now(), BUILD_VERSION)
  try { sessionStorage.setItem(FAILURE_KEY, lastFailure) } catch { /* Копия остаётся в памяти вкладки. */ }
  if (hash === '#/screen' && hallStamp) {
    try {
      const channel = new BroadcastChannel(APP_KEY)
      try { channel.postMessage({ type: 'hall-diagnostic', report: {
        kind: 'failure', stamp: hallStamp, detail: errorDetails(error),
      } } satisfies Message) }
      finally { channel.close() }
    } catch { /* Пульт может быть закрыт. Локальная запись уже сохранена. */ }
  }
}

export function readLastFailure() {
  if (lastFailure) return lastFailure
  try { return sessionStorage.getItem(FAILURE_KEY) ?? '' } catch { return '' }
}

export function observeBrowserFailures() {
  window.addEventListener('error', event => rememberFailure(event.error))
  window.addEventListener('unhandledrejection', event => rememberFailure(event.reason))
}
