import type JSZipType from 'jszip'
import { getMedia, saveImportedDraft } from './db'
import type { MediaFile } from './types'
import { draftMedia, parseDraft, remapDraftMedia, type Draft, type StoredDraft } from './wizard'

const FORMAT = 'svoya-igra-draft'
const VERSION = 1

export async function exportDraft(draft: Draft): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const media = new Map(draftMedia(draft).map((ref) => [ref.id, ref]))
  const manifestMedia: { id: string; mime: string }[] = []

  for (const ref of media.values()) {
    const file = await getMedia(ref.id)
    if (!file) throw new Error(`Файл «${ref.name}» не найден в браузере. Добавьте его заново и повторите скачивание.`)
    zip.file(`media/${manifestMedia.length}`, file.blob)
    manifestMedia.push({ id: ref.id, mime: file.blob.type })
  }

  zip.file('draft.json', JSON.stringify({ format: FORMAT, version: VERSION, draft, media: manifestMedia }, null, 2))
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}

export async function downloadDraft(draft: Draft) {
  const blob = await exportDraft(draft)
  const title = draft.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'игра'
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `Черновик — ${title}.zip`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function importDraftArchive(zip: JSZipType): Promise<StoredDraft> {
  let manifest: { format?: unknown; version?: number; draft?: unknown; media?: unknown } | null
  try {
    manifest = JSON.parse(await zip.file('draft.json')!.async('string'))
  } catch {
    throw new Error('Описание черновика в архиве повреждено.')
  }
  if (manifest?.format !== FORMAT) throw new Error('Это не файл черновика «Своей игры».')
  if (manifest.version !== VERSION) throw new Error('Эта версия файла черновика не поддерживается. Попробуйте обновить сайт.')
  const draft = parseDraft(manifest.draft)
  if (!draft || !Array.isArray(manifest.media)) throw new Error('Описание черновика в архиве повреждено.')

  const entries = new Map<string, { index: number; mime: string }>()
  for (const [index, entry] of manifest.media.entries()) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.mime !== 'string' || entries.has(entry.id)) {
      throw new Error('Список вложений черновика повреждён.')
    }
    entries.set(entry.id, { index, mime: entry.mime })
  }

  const ids = new Map<string, string>()
  const files: MediaFile[] = []
  for (const ref of draftMedia(draft)) {
    if (ids.has(ref.id)) continue
    const entry = entries.get(ref.id)
    const file = entry && zip.file(`media/${entry.index}`)
    if (!file) throw new Error(`В архиве черновика нет файла «${ref.name}».`)
    const blob = new Blob([await file.async('arraybuffer')], { type: entry.mime })
    const id = crypto.randomUUID()
    files.push({ id, name: ref.name, type: ref.type, blob })
    ids.set(ref.id, id)
  }
  const copy = { ...remapDraftMedia(draft, ids), id: crypto.randomUUID(), updatedAt: Date.now() }
  try {
    await saveImportedDraft(copy, files)
  } catch {
    throw new Error('Браузер не смог сохранить черновик. Проверьте свободное место и попробуйте снова.')
  }
  return copy
}
