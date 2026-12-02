import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { liveQuery } from 'dexie'
import { downloadFile, images } from '../feedbackDrafts'

const BTN = 'min-h-11 rounded border border-line px-2 text-sm'
type Point = { x: number; y: number }
type Box = { start: Point; end: Point }

// Рамку рисуем поверх снимка. Для GitHub скачивается уже отмеченная картинка.
export default function FeedbackImage({ id, save, onError }: {
  id: string; save: (blob: Blob) => Promise<void>; onError: (text: string) => void
}) {
  const [blob, setBlob] = useState<Blob>()
  const [box, setBox] = useState<Box>()
  const [drawn, setDrawn] = useState<Blob>()
  const ready = !!blob && drawn === blob
  const [busy, setBusy] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const start = useRef<Point | null>(null)
  useEffect(() => {
    const sub = liveQuery(() => images.get(id)).subscribe({
      next: row => setBlob(row?.blob), error: () => onError('Не удалось прочитать снимок.'),
    })
    return () => sub.unsubscribe()
  }, [id, onError])
  useEffect(() => {
    if (!blob) return
    let alive = true
    createImageBitmap(blob).then(image => {
      if (alive && canvas.current) {
        canvas.current.width = image.width
        canvas.current.height = image.height
        canvas.current.getContext('2d')?.drawImage(image, 0, 0)
        setDrawn(blob)
      }
      image.close()
    }).catch(() => onError('Не удалось открыть снимок. Выберите PNG или JPEG.'))
    return () => { alive = false }
  }, [blob, onError])

  async function attach(file?: Blob) {
    if (!file || busy) return
    setBusy(true)
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error()
      await save(file)
    } catch { onError('Не удалось сохранить снимок. Проверьте формат и свободное место.') }
    finally { setBusy(false) }
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }
  }
  async function finish(e: PointerEvent<HTMLCanvasElement>) {
    const first = start.current
    start.current = null
    setBox(undefined)
    const c = canvas.current
    if (!first || !blob || !c || !ready) return
    const end = point(e)
    if (Math.abs(first.x - end.x) * c.width < 4 || Math.abs(first.y - end.y) * c.height < 4) return
    setBusy(true)
    try {
      const marked = document.createElement('canvas')
      marked.width = c.width
      marked.height = c.height
      const ctx = marked.getContext('2d')!
      ctx.drawImage(c, 0, 0)
      ctx.strokeStyle = '#ff354c'
      ctx.lineWidth = Math.max(3, c.width / 350)
      ctx.strokeRect(first.x * c.width, first.y * c.height, (end.x - first.x) * c.width, (end.y - first.y) * c.height)
      const result = await new Promise<Blob | null>(resolve => marked.toBlob(resolve, 'image/png'))
      if (!result) throw new Error()
      await save(result)
    } catch { onError('Не удалось записать рамку на снимок.') }
    finally { setBusy(false) }
  }

  return <details className="my-2 rounded border border-line p-2">
    <summary className="min-h-11 cursor-pointer py-2">Снимок экрана{blob ? ' · приложен к черновику' : ''}</summary>
    <div tabIndex={0} onPaste={e => { const file = Array.from(e.clipboardData.files)[0]; if (file) { e.preventDefault(); void attach(file) } }}>
      <label className="block text-sm">Выберите снимок или нажмите здесь и вставьте его по Ctrl+V
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} className="block min-h-11 max-w-full py-2"
          onChange={e => { void attach(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {blob && <>
        <p className="mb-2 text-sm text-muted">Протяните рамку по снимку. Скачайте его и перетащите в анкету GitHub.</p>
        <div className="relative w-fit max-w-full">
          <canvas ref={canvas} aria-label="Снимок для разметки" className="block h-auto max-h-72 max-w-full touch-none cursor-crosshair"
            onPointerDown={e => { if (!ready || busy) return; start.current = point(e); e.currentTarget.setPointerCapture(e.pointerId) }}
            onPointerMove={e => { if (start.current) setBox({ start: start.current, end: point(e) }) }}
            onPointerUp={finish} onPointerCancel={() => { start.current = null; setBox(undefined) }} />
          {box && <span className="pointer-events-none absolute border-2 border-red-500" style={{
            left: Math.min(box.start.x, box.end.x) * 100 + '%', top: Math.min(box.start.y, box.end.y) * 100 + '%',
            width: Math.abs(box.start.x - box.end.x) * 100 + '%', height: Math.abs(box.start.y - box.end.y) * 100 + '%',
          }} />}
        </div>
        <button type="button" disabled={busy} className={BTN} onClick={() => downloadFile(blob,
          'замечание.' + (blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1]))}>Скачать снимок</button>
      </>}
    </div>
  </details>
}
