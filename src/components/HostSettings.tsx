import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CONTROL_GROUPS, CONTROL_NAMES, searchHostControls, type ControlId } from '../hostControls'

// Значок шестерёнки (рисунок, без текста)
export function GearIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

// Значок «закрепить» (кнопка-булавка)
function PinIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  )
}

type Props = {
  render: (id: ControlId) => ReactNode // те же кнопки, что на панели ведущего
  pinned: ControlId[]
  quick: ControlId[]
  onTogglePin: (id: ControlId) => void
  onClose: () => void
}

// Настройки пульта. Поиск показывает совпадения из всех модулей.
export default function HostSettings({ render, pinned, quick, onTogglePin, onClose }: Props) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const scrollArea = useRef<HTMLDivElement>(null)
  const idPrefix = useId()
  const activeGroup = CONTROL_GROUPS[activeIndex]
  const searching = query.trim().length > 0
  const results = searching ? searchHostControls(query) : []

  useEffect(() => { search.current?.focus() }, [])

  function changeQuery(value: string) {
    setQuery(value)
    if (scrollArea.current) scrollArea.current.scrollTop = 0
  }

  function selectTab(index: number) {
    setActiveIndex(index)
    if (scrollArea.current) scrollArea.current.scrollTop = 0
  }

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    const last = CONTROL_GROUPS.length - 1
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = activeIndex === 0 ? last : activeIndex - 1; break
      case 'ArrowRight': next = activeIndex === last ? 0 : activeIndex + 1; break
      case 'Home': next = 0; break
      case 'End': next = last; break
      default: return
    }
    event.preventDefault()
    selectTab(next)
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  function controlRows(ids: ControlId[]) {
    return ids.map((id) => {
      const isPinned = pinned.includes(id)
      return (
        <div key={id} className={`flex items-start gap-3 ${id === 'reset' ? 'mt-2 border-t border-line pt-3' : ''}`}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{render(id)}</div>
          <button
            type="button"
            onClick={() => onTogglePin(id)}
            aria-pressed={isPinned}
            aria-label={`${isPinned ? 'Убрать с панели' : 'Закрепить на панели'}: ${CONTROL_NAMES[id]}`}
            title={isPinned ? 'Убрать с панели ведущего' : 'Закрепить на панели ведущего'}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${isPinned ? 'bg-white text-black' : 'border border-line text-muted hover:bg-cell hover:text-white'}`}
          >
            <PinIcon filled={isPinned} />
          </button>
        </div>
      )
    })
  }

  return (
    <>
      {/* Мимо панели можно кликнуть, чтобы закрыть её. */}
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} className="fixed inset-0 z-40 cursor-default bg-black/50" />
      <aside
        data-host-settings
        role="dialog"
        aria-labelledby={`${idPrefix}-title`}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }}
        className="fixed inset-y-0 right-0 z-50 flex w-[520px] max-w-full flex-col border-l border-line bg-bg pb-16 text-white shadow-2xl"
      >
        <div className="flex shrink-0 flex-col gap-3 border-b border-line px-4 py-4 sm:px-6">
          <header className="flex items-center justify-between gap-4">
            <h2 id={`${idPrefix}-title`} className="flex items-center gap-3 font-display text-lg">
              <GearIcon /> Настройки пульта
            </h2>
            <button type="button" onClick={onClose} className="h-11 shrink-0 rounded-lg border border-line px-3 text-sm hover:bg-cell">
              Закрыть · Esc
            </button>
          </header>
          <div className="flex gap-2">
            <input
              ref={search}
              type="search"
              aria-label="Поиск по настройкам"
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
              placeholder="Поиск по настройкам"
              className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-cell px-3 text-sm placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Очистить поиск"
                onClick={() => { changeQuery(''); search.current?.focus() }}
                className="h-11 shrink-0 rounded-lg border border-line px-3 text-sm hover:bg-cell"
              >
                Очистить
              </button>
            )}
          </div>

          {!searching && (
            <div ref={tabs} role="tablist" aria-label="Модули настроек" onKeyDown={moveTab} className="flex flex-wrap gap-2">
              {CONTROL_GROUPS.map((group, index) => (
                <button
                  key={group.title}
                  type="button"
                  role="tab"
                  id={`${idPrefix}-tab-${index}`}
                  aria-controls={`${idPrefix}-panel`}
                  aria-selected={activeIndex === index}
                  tabIndex={activeIndex === index ? 0 : -1}
                  onClick={() => selectTab(index)}
                  className={`min-h-11 rounded-lg px-3 text-sm ${activeIndex === index ? 'bg-white font-semibold text-black' : 'border border-line text-muted hover:bg-cell hover:text-white'}`}
                >
                  {group.title}
                </button>
              ))}
            </div>
          )}
        </div>

        <div ref={scrollArea} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {searching ? (
            <>
              <h3 className="text-sm font-semibold text-white">Результаты поиска</h3>
              {results.length === 0 && <p role="status" className="text-sm text-muted">Ничего не найдено. Попробуйте другое слово.</p>}
              {CONTROL_GROUPS.map((group) => {
                const matches = group.ids.filter((id) => results.includes(id))
                return matches.length > 0 && (
                  <section key={group.title} className="flex flex-col gap-2">
                    <h4 className="text-sm font-semibold text-muted">{group.title}</h4>
                    {controlRows(matches)}
                  </section>
                )
              })}
              {results.includes('how-to') && (
                <section className="flex flex-col gap-2">
                  <h4 className="text-sm font-semibold text-muted">Справка</h4>
                  {controlRows(['how-to'])}
                </section>
              )}
            </>
          ) : (
            <>
              <section aria-labelledby={`${idPrefix}-quick`} className="flex flex-col gap-2 rounded-xl border border-line bg-cell px-3 py-3">
                <h3 id={`${idPrefix}-quick`} className="text-sm font-semibold text-white">Быстрые действия</h3>
                <div className="flex flex-wrap gap-2">
                  {quick.map((id) => <Fragment key={id}>{render(id)}</Fragment>)}
                </div>
              </section>
              <div id={`${idPrefix}-panel`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-${activeIndex}`} className="flex flex-col gap-2">
                {controlRows(activeGroup.ids)}
              </div>
              <div className="mt-auto flex flex-col gap-2 border-t border-line pt-3">
                {controlRows(['how-to'])}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  )
}
