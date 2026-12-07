import { createContext, useContext, useEffect, useRef, type RefObject } from 'react'
import type { VideoState } from './live'
import type { AudioSignal, MediaSignal } from './feedbackDiagnostics'

export type VideoCommand = { playing?: boolean; time?: number; volume?: number }

// Видео в партии: что сейчас велел ведущий, и (только на пульте) как отдать новую команду
export type VideoControl = {
  video: VideoState | null
  suspended?: boolean // плеер остаётся на месте, пока зал скрыт заставкой
  send?: (mediaId: string, command: VideoCommand) => void
  onBlocked?: () => void // в зале: браузер не дал включить звук
  onDiagnostic?: (signal: MediaSignal, command?: Pick<VideoState, 'seq' | 'diagnosticAttempt'>, code?: number) => void
  onAudioDiagnostic?: (signal: AudioSignal, mediaId: string, code?: number) => void
  freePlay?: boolean // предпросмотр в редакторе: видео «как в зале», но с обычными кнопками плеера
}

export const VideoContext = createContext<VideoControl>({ video: null })

export function useVideoControl() {
  return useContext(VideoContext)
}

type AppliedVideo = Pick<VideoState, 'mediaId' | 'seq' | 'playing' | 'time' | 'diagnosticAttempt'> & {
  element: HTMLVideoElement
  suspended: boolean
  resume: boolean
}

// Видео на странице слушается команд ведущего: перематывает, запускает, останавливает, меняет громкость.
// onBlocked — браузер не дал играть со звуком (окно зала ещё не кликали).
export function useFollowVideo(
  ref: RefObject<HTMLVideoElement | null>,
  state: VideoState | null,
  { suspended = false, onBlocked, onDiagnostic }: Pick<VideoControl, 'suspended' | 'onBlocked' | 'onDiagnostic'> = {},
) {
  const { mediaId, seq, playing, time, diagnosticAttempt } = state ?? {}
  const volume = state?.volume ?? 1
  const last = useRef<AppliedVideo | null>(null)

  useEffect(() => {
    const el = ref.current
    const previous = last.current
    if (!el || mediaId === undefined || seq === undefined || time === undefined || playing === undefined) {
      previous?.element.pause()
      last.current = null
      return
    }

    const commandChanged = previous?.element !== el || previous.mediaId !== mediaId
      || previous.seq !== seq || previous.playing !== playing || previous.time !== time
      || previous.diagnosticAttempt !== diagnosticAttempt
    if (!commandChanged && previous.suspended === suspended) return
    // Заставка меняет паузу, но не позицию. Перематываем только по команде пульта.
    if (commandChanged && Math.abs(el.currentTime - time) > 0.5) el.currentTime = time
    const shouldPlay = commandChanged ? playing : suspended ? !el.paused && !el.ended : previous.resume
    const applied = { element: el, mediaId, seq, playing, time, diagnosticAttempt, suspended, resume: suspended && shouldPlay }
    last.current = applied

    if (suspended || !shouldPlay) {
      el.pause()
      return
    }

    el.play().catch((error: unknown) => {
      if (last.current !== applied || ref.current !== el) return
      const name = error instanceof Error ? error.name : ''
      if (name === 'AbortError') return // отмена запуска при намеренной паузе
      const blocked = name === 'NotAllowedError'
      onDiagnostic?.(blocked ? 'blocked' : 'play-failed', applied)
      // Без клика по окну браузер разрешает видео только без звука — играем так, чтобы картинка не встала
      if (!blocked || el.muted) return
      el.muted = true
      void el.play().catch(() => undefined)
      onBlocked?.()
    })
  }, [ref, mediaId, seq, playing, time, diagnosticAttempt, suspended, onBlocked, onDiagnostic])

  useEffect(() => {
    if (ref.current) ref.current.volume = volume
  }, [ref, volume])
}
