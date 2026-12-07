import { APP_KEY, BUILD_VERSION, feedbackScreen } from './site'
import type { HallStatus, Message, VideoState } from './live'

export type HallStamp = { host: string; number: number; videoAttempt?: number }
type Viewport = { width: number; height: number }
type PlaybackSignal = 'ready' | 'playing' | 'waiting' | 'seeking' | 'seeked' | 'pause' | 'ended' | 'missing' | 'error'
export type MediaSignal = PlaybackSignal | 'blocked' | 'play-failed'
export type AudioSignal = PlaybackSignal | 'play'
export type HallDiagnostic =
  | { kind: 'received'; stamp: HallStamp; viewport: Viewport; at?: number; hall?: string }
  | { kind: 'viewport'; stamp: HallStamp; viewport: Viewport }
  | { kind: 'media'; stamp: HallStamp; signal: MediaSignal; seq?: number; code?: number; at?: number; hall?: string; attempt?: number }
  | { kind: 'failure'; stamp: HallStamp; detail: string }

const MEDIA_SIGNALS: Record<MediaSignal, string> = {
  ready: 'Видео готово к показу',
  playing: 'Видео играет',
  waiting: 'Видео ждёт данные',
  seeking: 'Началась перемотка видео',
  seeked: 'Перемотка видео завершилась',
  pause: 'Видео на паузе',
  ended: 'Видео закончилось',
  blocked: 'Браузер заблокировал запуск со звуком',
  'play-failed': 'Запуск видео не удался',
  missing: 'Файл видео отсутствует в браузере',
  error: 'Браузер сообщил об ошибке видео',
}
const AUDIO_SIGNALS: Record<AudioSignal, string> = {
  ready: 'Музыка готова', play: 'Запуск музыки', playing: 'Музыка играет', waiting: 'Музыка ждёт данные',
  seeking: 'Началась перемотка музыки', seeked: 'Перемотка музыки завершилась', pause: 'Музыка на паузе',
  ended: 'Музыка закончилась', missing: 'Файл музыки отсутствует', error: 'Ошибка воспроизведения музыки',
}
const MEDIA_CODES: Record<number, string> = {
  1: 'загрузка прервана', 2: 'сбой при чтении', 3: 'ошибка декодирования', 4: 'формат не поддерживается',
}
const HALL_STATUS: Record<HallStatus, string> = {
  ready: 'готов', 'waiting-click': 'ждёт нажатия на заставку', closed: 'закрыт',
}
const clock = (at: number) => new Date(at).toTimeString().slice(0, 8)

// Время отсчитывается от общей шкалы, чтобы сравнить метки из разных окон без поправки на доставку ответа.
export function mediaClock() { return performance.timeOrigin + performance.now() }

const TIMING_LIMIT = 4
type VideoAction = 'start' | 'seek'
type PlaybackPhase = 'starting' | 'playing' | 'paused' | 'ended' | 'interrupted' | 'failed'
type PlaybackTiming = {
  startedAt: number
  playingAt?: number
  waitAt?: number
  waitMs: number
  waits: number
  seekAt?: number
  seekMs: number
  seeks: number
  afterSeek?: boolean
  phase: PlaybackPhase
  problem?: string
  blocked?: boolean
}
type VideoTiming = PlaybackTiming & {
  action: VideoAction
  sentAt?: number
  expectsPlaying?: boolean
  received?: { hall: string; at: number }
}
type AudioTiming = PlaybackTiming & { mediaId?: string }

function newTiming(startedAt: number): PlaybackTiming {
  return { startedAt, waitMs: 0, waits: 0, seekMs: 0, seeks: 0, phase: 'starting' }
}

function stopTiming(timing: PlaybackTiming, phase: 'paused' | 'ended' | 'interrupted' | 'failed') {
  if (timing.phase === 'ended' || timing.phase === 'failed') return
  timing.phase = phase
  timing.waitAt = undefined
  timing.seekAt = undefined
  timing.afterSeek = false
}

function trackPlayback(timing: PlaybackTiming, signal: MediaSignal, at: number, reason: string) {
  if (!(at >= timing.startedAt) || timing.phase === 'ended' || timing.phase === 'failed') return
  switch (signal) {
    case 'ready': break
    case 'playing':
      timing.playingAt ??= at
      if (timing.waitAt !== undefined) {
        timing.waitMs += Math.max(0, at - timing.waitAt)
        timing.waits++
        timing.waitAt = undefined
      }
      timing.afterSeek = false
      timing.phase = 'playing'
      break
    case 'waiting':
      if (timing.phase === 'playing' && timing.seekAt === undefined && !timing.afterSeek) timing.waitAt ??= at
      break
    case 'seeking':
      timing.seekAt ??= at
      timing.waitAt = undefined
      break
    case 'seeked':
      if (timing.seekAt === undefined) break
      timing.seekMs += Math.max(0, at - timing.seekAt)
      timing.seeks++
      timing.seekAt = undefined
      timing.afterSeek = true
      break
    case 'pause': stopTiming(timing, 'paused'); break
    case 'ended': stopTiming(timing, 'ended'); break
    case 'blocked': timing.blocked = true; break
    case 'play-failed':
    case 'missing':
    case 'error':
      timing.problem = reason || MEDIA_SIGNALS[signal].toLowerCase()
      stopTiming(timing, 'failed')
      break
  }
}

function duration(from: number, to: number) { return `${Math.max(0, Math.round(to - from))} мс` }
function elapsed(from: number, at?: number) { return at === undefined ? '' : ` (прошло ${duration(from, at)})` }

function playbackSummary(timing: PlaybackTiming, expectsPlaying: boolean, at?: number) {
  const parts: string[] = []
  if (timing.playingAt !== undefined) parts.push(`воспроизведение началось через ${duration(timing.startedAt, timing.playingAt)}`)
  if (timing.problem) {
    if (!expectsPlaying || timing.playingAt !== undefined) parts.push(`ошибка: ${timing.problem}`)
    else parts.push(`воспроизведение не началось: ${timing.problem}`)
  } else if (expectsPlaying && timing.playingAt === undefined) {
    if (timing.phase === 'starting') parts.push(`начало воспроизведения ещё не зафиксировано${elapsed(timing.startedAt, at)}`)
    else parts.push('попытка прервана до начала воспроизведения')
  }
  if (timing.blocked) parts.push('браузер заблокировал запуск со звуком')
  if (timing.seeks) parts.push(`перемотка: ${timing.seeks}, всего ${duration(0, timing.seekMs)}`)
  if (timing.seekAt !== undefined) parts.push(`перемотка ещё не завершилась${elapsed(timing.seekAt, at)}`)
  if (timing.waits) parts.push(`остановки на загрузку: ${timing.waits}, всего ${duration(0, timing.waitMs)}`)
  if (timing.waitAt !== undefined) parts.push(`плеер ещё ждёт данные${elapsed(timing.waitAt, at)}`)
  return parts
}

function videoSummary(timing: VideoTiming, at?: number) {
  const parts: string[] = []
  if (timing.sentAt === undefined) parts.push('команда не отправлена')
  else if (timing.received) parts.push(`команда дошла до зала за ${duration(timing.sentAt, timing.received.at)}`)
  else parts.push('зал не подтвердил команду')
  if (timing.action === 'seek' && !timing.seeks && timing.seekAt === undefined && !timing.problem) {
    parts.push('перемотка не зафиксирована')
  }
  parts.push(...playbackSummary(timing, timing.expectsPlaying ?? timing.action === 'start', at))
  return `Видео · ${timing.action === 'start' ? 'запуск' : 'перемотка'} — ${parts.join(' · ')}`
}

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
  private nextVideoAttempt = 0
  private videoTimings = new Map<number, VideoTiming>()
  private audioTimings: AudioTiming[] = []
  private events: string[] = []
  private fault?: { at: number; detail: string }

  constructor(host: string) { this.host = host }

  startVideo(at: number, action: VideoAction) {
    const previous = this.videoTimings.get(this.nextVideoAttempt)
    if (previous && previous.sentAt === undefined) stopTiming(previous, 'interrupted')
    const id = ++this.nextVideoAttempt
    this.videoTimings.set(id, { ...newTiming(at), action })
    if (this.videoTimings.size > TIMING_LIMIT) this.videoTimings.delete(id - TIMING_LIMIT)
    return id
  }

  sent(video: VideoState | null, at: number): HallStamp {
    this.sentAt = at
    const id = video?.diagnosticAttempt
    const previous = this.video?.diagnosticAttempt
    if (previous !== undefined && previous !== id) {
      const timing = this.videoTimings.get(previous)
      if (timing) stopTiming(timing, 'interrupted')
    }
    const timing = id === undefined ? undefined : this.videoTimings.get(id)
    if (timing) {
      timing.sentAt ??= at
      timing.expectsPlaying ??= video?.playing
    }
    if (video && (this.video?.seq !== video.seq || this.video.mediaId !== video.mediaId)) {
      this.event(at, `Пульт · команда видео №${video.seq}: ${video.playing ? 'играть' : 'на паузе'}, с ${Math.round(video.time)} с`)
    }
    this.video = video ?? undefined
    return { host: this.host, number: ++this.number, ...(timing ? { videoAttempt: id } : {}) }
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
    const timing = stamp.videoAttempt !== undefined && stamp.videoAttempt === this.video?.diagnosticAttempt
      ? this.videoTimings.get(stamp.videoAttempt) : undefined
    if (report.kind === 'received') {
      if (!this.received || stamp.number >= this.received.number) {
        this.received = { number: stamp.number, at, viewport: report.viewport }
      }
      if (timing && report.hall && !timing.received) {
        timing.received = { hall: report.hall, at: report.at ?? at }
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
    if (report.attempt !== undefined) {
      const eventAt = report.at ?? at
      if (!timing?.received || report.attempt !== stamp.videoAttempt || report.hall !== timing.received.hall
        || eventAt < timing.received.at) return
      trackPlayback(timing, report.signal, eventAt, reason)
    }
    const command = report.seq == null ? '' : ` · команда №${report.seq}`
    this.event(at, `Зал · ${MEDIA_SIGNALS[report.signal]}${command}${reason ? ` · ${reason}` : ''}`)
  }

  audio(signal: AudioSignal, at: number, code?: number, mediaId?: string) {
    const reason = code == null ? '' : MEDIA_CODES[code] ?? ''
    const current = this.audioTimings.at(-1)
    if (signal === 'play') {
      if (current) stopTiming(current, 'interrupted')
      this.audioTimings = [...this.audioTimings.slice(1 - TIMING_LIMIT), { ...newTiming(at), mediaId }]
    } else if (current && current.mediaId === mediaId) {
      trackPlayback(current, signal, at, reason || (signal === 'error' || signal === 'missing' ? AUDIO_SIGNALS[signal].toLowerCase() : ''))
    }
    this.event(at, `Пульт · ${AUDIO_SIGNALS[signal]}${reason ? ` · ${reason}` : ''}`)
  }

  private event(at: number, description: string) {
    const line = `${clock(at)}  ${description}`
    if (this.events.at(-1) === line) return
    this.events = [...this.events.slice(-7), line]
  }

  capture(at?: number) {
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
    const timings = [...this.videoTimings.values()].map(timing => ({ at: timing.startedAt, summary: videoSummary(timing, at) }))
    timings.push(...this.audioTimings.map(timing => ({
      at: timing.startedAt, summary: `Музыка · запуск — ${playbackSummary(timing, true, at).join(' · ')}`,
    })))
    timings.sort((a, b) => a.at - b.at)
    return { hall: lines.join('\n'), media: [...lines, ...timings.map(timing => timing.summary), ...this.events].join('\n') }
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
  return activeHost?.hash === hash ? activeHost.diagnostics.capture(mediaClock()) : undefined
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
