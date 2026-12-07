import { IS_DEV_SITE } from './site'

type Preparation = { place?: string; section?: string; events: string[]; lastAction?: string }
type PreparationLocation = { place: string; section: string }

// Короткий журнал по экрану и открытому черновику. Содержимое полей и имена файлов сюда не передаются.
export class PreparationTrace {
  private screens = new Map<string, Preparation>()

  record(hash: string, event: string, at: number, location?: PreparationLocation) {
    const key = hash || '#/'
    const previous = this.screens.get(key) ?? { events: [] }
    if (location && location.section === previous.section) {
      previous.place = location.place
      return
    }
    const line = `${new Date(at).toTimeString().slice(0, 8)}  ${event}`
    const events = previous.events.slice(event === previous.lastAction && !location ? -12 : -11)
    if (event === previous.lastAction && !location) events.pop()
    this.screens.delete(key)
    this.screens.set(key, { ...previous, ...location, events: [...events, line], lastAction: event })
    if (this.screens.size > 20) this.screens.delete(this.screens.keys().next().value!)
  }

  capture(hash: string) {
    const screen = this.screens.get(hash || '#/')
    return { place: screen?.place, report: screen?.events.join('\n') ?? '' }
  }
}

const journal = new PreparationTrace()

export function notePreparation(event: string, hash?: string) {
  if (IS_DEV_SITE) journal.record(hash ?? window.location.hash, event, Date.now())
}

export function locatePreparation(hash: string, section: string, place: string, event: string) {
  if (IS_DEV_SITE) journal.record(hash, event, Date.now(), { place, section })
}

export function preparationAt(hash: string) { return journal.capture(hash) }

export function questionPlace(round: string, category?: string, value?: number, slideIndex?: number) {
  return [round, category, value, slideIndex === undefined ? undefined : `Слайд ${slideIndex + 1}`]
    .filter(part => part != null)
    .map(part => Array.from(String(part).replace(/\s+/g, ' ').trim()).slice(0, 60).join(''))
    .filter(Boolean)
    .join(' → ')
}

export function preparationMedia(type: string) {
  if (type.startsWith('video/')) return 'видео'
  if (type.startsWith('audio/')) return 'аудио'
  if (type.startsWith('image/')) return 'изображение'
  return 'файл'
}
