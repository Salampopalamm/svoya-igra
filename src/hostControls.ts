import { APP_KEY } from './site'
import { useState } from 'react'
import { allQuestions } from './game'
import type { LiveState } from './live'

// Кнопки пульта. Все живут в настройках (⚙), разложенные по категориям;
// ведущий может закрепить нужные — тогда они видны в шапке пульта, на панели ведущего.

export type ControlId =
  | 'preview'
  | 'undo'
  | 'log'
  | 'teams'
  | 'reset'
  | 'rehearsal'
  | 'open-screen'
  | 'hide-screen'
  | 'hall-mouse'
  | 'how-to'
  | 'tone'
  | 'font'
  | 'grayscale'
  | 'sizes'
  | 'hall-resize'
  | 'team-view'
  | 'photos'
  | 'timer-sound'

export const CONTROL_GROUPS: { title: string; ids: ControlId[] }[] = [
  { title: 'Партия', ids: ['preview', 'rehearsal', 'undo', 'log', 'teams', 'reset'] },
  { title: 'Экран зала', ids: ['open-screen', 'hide-screen', 'hall-mouse'] },
  { title: 'Оформление зала', ids: ['tone', 'font', 'sizes', 'hall-resize', 'grayscale', 'team-view', 'photos'] },
  { title: 'Звук', ids: ['timer-sound'] },
]

const SETTINGS_CONTROLS: ControlId[] = [
  ...CONTROL_GROUPS.flatMap((group) => group.ids),
  'how-to',
]

// Названия — для кнопки «закрепить» (её подпись для экранного диктора)
export const CONTROL_NAMES: Record<ControlId, string> = {
  preview: 'Предпросмотр',
  undo: 'Отменить',
  log: 'Журнал партии',
  teams: 'Команды и игроки',
  reset: 'Начать заново',
  rehearsal: 'Репетиция',
  'open-screen': 'Открыть экран для зала',
  'hide-screen': 'Скрыть экран зала',
  'how-to': 'Как провести игру',
  'hall-mouse': 'Мышь в зале',
  tone: 'Фон зала',
  font: 'Шрифт',
  grayscale: 'Обесцветить медиа',
  sizes: 'Размеры в зале',
  'hall-resize': 'Растянуть в зале',
  'team-view': 'Вид команд',
  photos: 'Свернуть фото',
  'timer-sound': 'Звук таймера',
}

const SEARCH_WORDS: Record<ControlId, string> = {
  preview: 'показать заранее вопрос проверить просмотр',
  undo: 'вернуть назад ошибка ctrl+z',
  log: 'история события счёт баллы очки результат excel',
  teams: 'игроки участники состав список распределить',
  reset: 'сбросить обнулить счёт новая партия сначала',
  rehearsal: 'проверка репетировать прогон подготовка',
  'open-screen': 'проектор тв телевизор монитор запустить подключить окно звук',
  'hide-screen': 'показать спрятать закрыть заставка пауза',
  'hall-mouse': 'управление указатель клик нажать',
  'how-to': 'справка памятка инструкция горячие клавиши',
  tone: 'цвет тема светлый тёмный контраст',
  font: 'буквы текст заголовки',
  grayscale: 'чёрно-белый серый цвет картинки видео',
  sizes: 'проектор масштаб крупнее мельче табло текст таймер фото картинки',
  'hall-resize': 'масштаб мышь перетащить растянуть переместить',
  'team-view': 'команды вид имена номера названия фото',
  photos: 'команды показать скрыть фотографии участники',
  'timer-sound': 'таймер сигнал громкость время вышло выключить включить',
}

function searchText(text: string) {
  return text.toLowerCase().replaceAll('ё', 'е')
}

// Все слова запроса должны встретиться в названии настройки, её модуля или в подсказках для поиска.
export function searchHostControls(query: string) {
  const words = searchText(query).trim().split(/\s+/)
  return SETTINGS_CONTROLS.filter((id) => {
    const group = CONTROL_GROUPS.find(({ ids }) => ids.includes(id))?.title ?? 'Справка'
    const text = searchText(`${CONTROL_NAMES[id]} ${group} ${SEARCH_WORDS[id]}`)
    return words.every((word) => text.includes(word))
  })
}

export function quickHostControls(live: Pick<LiveState, 'game' | 'current' | 'final' | 'log' | 'rehearsal'>): ControlId[] {
  const inPlay = !live.rehearsal && (
    live.current || live.final || live.log?.length
    || live.game.teams.some((team) => team.score !== 0)
    || allQuestions(live.game).some((question) => question.played)
  )
  return inPlay ? ['hide-screen', 'log'] : ['open-screen', 'rehearsal']
}

// Без настроек на панели — самое нужное во время игры
const DEFAULT_PINNED: ControlId[] = ['preview', 'hide-screen', 'undo', 'log', 'open-screen', 'how-to']

const STORAGE_KEY = `${APP_KEY}:host-pinned`

function load(): ControlId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PINNED
    const ids = JSON.parse(raw) as string[]
    return ids.filter((id): id is ControlId => id in CONTROL_NAMES)
  } catch {
    return DEFAULT_PINNED
  }
}

// Какие кнопки закреплены на панели ведущего. Запоминается в этом браузере для всех игр.
export function usePinnedControls() {
  const [pinned, setPinned] = useState<ControlId[]>(load)

  function toggle(id: ControlId) {
    setPinned((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // хранилище недоступно — закрепление проживёт до перезагрузки
      }
      return next
    })
  }

  // В шапке кнопки стоят в порядке модулей, справка — в конце.
  const ordered = SETTINGS_CONTROLS.filter((id) => pinned.includes(id))
  return { pinned: ordered, toggle }
}
