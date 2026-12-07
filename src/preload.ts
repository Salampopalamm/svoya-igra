import { useEffect, useState } from 'react'
import { clipStart, formatClipTime } from './clip'
import { allMediaRefs } from './game'
import type { Game, MediaRef } from './types'
import { loadMediaUrl } from './useMediaUrl'

// Предзагрузка файлов игры: пульт и экран зала при открытии заранее достают все файлы из хранилища,
// картинки готовят к показу, а видео и музыку проверяют — откроет ли их браузер.
// Если браузер не смог подтвердить готовность, ведущий проверит файл на репетиции.

export type MediaProblem = { name: string; reason: 'missing' | 'broken' | 'unverified' | 'clip' }
type CheckResult = 'ready' | MediaProblem['reason']

export type PreloadProgress = {
  total: number // сколько разных файлов и стартовых позиций в них проверяем
  done: number // сколько уже проверено
  broken: MediaProblem[]
}

const checked = new Set<string>() // файлы и фрагменты, готовность которых браузер подтвердил
const decoded: HTMLImageElement[] = [] // готовые к показу картинки держим, чтобы браузер их не выбросил

const WAIT_MS = 15_000
const HAVE_FUTURE_DATA = 3

function mediaCheckKey(media: MediaRef) {
  return JSON.stringify([media.id, media.type, clipStart(media.clip)])
}

// Открывается ли файл в этом браузере
async function warmUp(media: MediaRef, url: string): Promise<CheckResult> {
  if (media.type === 'image' || media.type === 'gif') {
    const img = new Image()
    img.src = url
    try {
      await img.decode()
      decoded.push(img)
      return 'ready'
    } catch {
      return 'broken'
    }
  }
  // Проверяем, что из нужной позиции можно начать воспроизведение, без звука и показа.
  const el = document.createElement(media.type === 'video' ? 'video' : 'audio')
  el.muted = true
  el.preload = 'auto'
  const start = clipStart(media.clip)
  const result = await new Promise<CheckResult>((resolve) => {
    function finish(result: CheckResult) {
      window.clearTimeout(timeout)
      el.removeEventListener('loadedmetadata', prepareClip)
      el.removeEventListener('seeked', checkReady)
      el.removeEventListener('canplay', checkReady)
      el.removeEventListener('error', failed)
      resolve(result)
    }

    function checkReady() {
      if (!el.seeking && el.readyState >= HAVE_FUTURE_DATA && Math.abs(el.currentTime - start) < 0.1) finish('ready')
    }

    function prepareClip() {
      if (start > 0) {
        if (Number.isFinite(el.duration) && start >= el.duration) {
          finish('clip')
          return
        }
        try {
          el.currentTime = start
        } catch {
          finish('unverified')
          return
        }
      }
      checkReady()
    }

    function failed() {
      finish('broken')
    }

    const timeout = window.setTimeout(() => finish('unverified'), WAIT_MS)
    el.addEventListener('loadedmetadata', prepareClip, { once: true })
    el.addEventListener('seeked', checkReady)
    el.addEventListener('canplay', checkReady)
    el.addEventListener('error', failed, { once: true })
    el.src = url
  })
  el.removeAttribute('src') // проверили — отпускаем
  el.load()
  return result
}

// Загрузить файлы по одному; onProgress — после каждого
export async function preloadMedia(refs: MediaRef[], onProgress: (p: PreloadProgress) => void, cancelled: () => boolean) {
  const unique = new Map(refs.map((media) => [mediaCheckKey(media), media]))
  const progress: PreloadProgress = { total: unique.size, done: 0, broken: [] }
  onProgress({ ...progress })

  for (const [key, media] of unique) {
    if (cancelled()) return
    if (!checked.has(key)) {
      let result: CheckResult
      try {
        const url = await loadMediaUrl(media.id)
        if (cancelled()) return
        result = url ? await warmUp(media, url) : 'missing'
      } catch {
        result = 'unverified'
      }
      if (result === 'ready') {
        checked.add(key)
      } else {
        const start = clipStart(media.clip)
        const name = start > 0 ? `${media.name} (с ${formatClipTime(start)})` : media.name
        progress.broken.push({ name, reason: result })
      }
    }
    progress.done++
    if (!cancelled()) onProgress({ ...progress, broken: [...progress.broken] })
  }
}

// Предзагрузка начинается заново при смене игры, файлов или начала фрагмента.
export function usePreload(game: Game | undefined, mode: 'host' | 'hall' = 'host'): PreloadProgress | null {
  const [snapshot, setSnapshot] = useState<{ key: string; progress: PreloadProgress } | null>(null)
  const refs = (game ? allMediaRefs(game) : []).filter((media) => mode === 'host' || media.type !== 'audio')
  const key = JSON.stringify([game?.id, [...new Set(refs.map(mediaCheckKey))].sort()])

  useEffect(() => {
    if (!game) return
    let stop = false
    void preloadMedia(refs, (progress) => setSnapshot({ key, progress }), () => stop)
    return () => {
      stop = true
    }
    // Набор файлов и фрагментов уже входит в key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return snapshot?.key === key ? snapshot.progress : null
}
