import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preloadMedia, type PreloadProgress } from './preload'
import { loadMediaUrl } from './useMediaUrl'

vi.mock('./useMediaUrl', () => ({ loadMediaUrl: vi.fn() }))

class MediaProbe extends EventTarget {
  readyState = 0
  currentTime = 0
  duration = 60
  seeking = false
  removeAttribute = vi.fn()
  load = vi.fn()
}

describe('проверка воспроизведения', () => {
  let probe: MediaProbe
  const music = { id: 'песня', type: 'audio' as const, name: 'Песня.mp3' }
  const disabled = () => false

  beforeEach(() => {
    vi.useFakeTimers()
    probe = new MediaProbe()
    vi.stubGlobal('document', { createElement: () => probe })
    vi.stubGlobal('window', { setTimeout, clearTimeout })
    vi.mocked(loadMediaUrl).mockResolvedValue('blob:песня')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('проверяет нужный фрагмент и ждёт окончания перемотки', async () => {
    const report = vi.fn<(p: PreloadProgress) => void>()
    const checking = preloadMedia([{ ...music, clip: { start: 5 } }], report, disabled)
    await Promise.resolve()
    probe.seeking = true
    probe.readyState = 1
    probe.dispatchEvent(new Event('loadedmetadata'))
    expect(probe.currentTime).toBe(5)
    probe.readyState = 3
    probe.dispatchEvent(new Event('canplay'))
    expect(report).toHaveBeenLastCalledWith({ done: 0, total: 1, broken: [] })
    probe.seeking = false
    probe.dispatchEvent(new Event('seeked'))
    await checking
    expect(report).toHaveBeenLastCalledWith({ done: 1, total: 1, broken: [] })
  })

  it('после тайм-аута сообщает о неподтверждённой готовности', async () => {
    const report = vi.fn<(p: PreloadProgress) => void>()
    const checking = preloadMedia([{ ...music, id: 'долго' }], report, disabled)
    await vi.advanceTimersByTimeAsync(15_000)
    await checking
    expect(report).toHaveBeenLastCalledWith({ done: 1, total: 1, broken: [{ name: music.name, reason: 'unverified' }] })
    expect(probe.removeAttribute).toHaveBeenCalledWith('src')
  })

  it('отдельно сообщает о перемотке за конец файла', async () => {
    const report = vi.fn<(p: PreloadProgress) => void>()
    const checking = preloadMedia([{ ...music, clip: { start: 80 } }], report, disabled)
    await Promise.resolve()
    probe.readyState = 1
    probe.dispatchEvent(new Event('loadedmetadata'))
    await checking
    expect(report).toHaveBeenLastCalledWith({
      done: 1, total: 1, broken: [{ name: 'Песня.mp3 (с 1:20)', reason: 'clip' }],
    })
  })
})
