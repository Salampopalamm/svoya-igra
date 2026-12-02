import { useId, useRef, type ReactNode } from 'react'
import guide from '../../docs/TESTER.md?raw'

// Памятка использует заголовки, списки, выделение и ссылки. React выводит их без вставки HTML.
function inlineText(text: string) {
  const markup = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g
  const content: ReactNode[] = []
  let start = 0
  for (const match of text.matchAll(markup)) {
    const [source, bold, label, href] = match
    const position = match.index
    content.push(text.slice(start, position))
    content.push(bold ? <strong key={position}>{bold}</strong> : (
      <a key={position} href={href} target="_blank" rel="noopener noreferrer" className="underline">{label}</a>
    ))
    start = position + source.length
  }
  content.push(text.slice(start))
  return content
}

function guideBlock(block: string, key: number) {
  if (block.startsWith('## ')) {
    return <h3 key={key} className="mt-6 text-base font-bold text-white">{inlineText(block.slice(3))}</h3>
  }
  const ordered = /^\d+\. /.test(block)
  if (ordered || block.startsWith('- ')) {
    const List = ordered ? 'ol' : 'ul'
    return (
      <List key={key} className={`space-y-2 pl-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>
        {block.split(/\n(?:\d+\.|-) /).map((item, index) => (
          <li key={index}>{inlineText(item.replace(/^(?:\d+\.|-) /, ''))}</li>
        ))}
      </List>
    )
  }
  return <p key={key}>{inlineText(block)}</p>
}

const [title, ...blocks] = guide.trim().split(/\r?\n\s*\r?\n/).map(block => block.replace(/\r/g, ''))

export default function TesterGuide() {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  return (
    <div className="pointer-events-auto">
      <button
        type="button"
        aria-haspopup="dialog"
        className="min-h-11 rounded-lg border border-line bg-bg px-3 text-sm text-white hover:bg-cell"
        onClick={() => dialog.current?.showModal()}
      >
        Памятка тестировщика
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onKeyDown={event => event.stopPropagation()}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[38rem] max-w-[calc(100%-2rem)] overflow-y-auto rounded-xl border border-line bg-bg p-5 text-white shadow-xl backdrop:bg-black/50"
      >
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id={titleId} className="text-lg font-bold">{title.replace(/^# /, '')}</h2>
          <form method="dialog">
            <button className="min-h-11 rounded-lg border border-line px-3 text-sm hover:bg-cell">Закрыть</button>
          </form>
        </header>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted">
          {blocks.map(guideBlock)}
        </div>
      </dialog>
    </div>
  )
}
