import type JSZip from 'jszip'
import { exportFileName, exportGame, markExported, readArchive } from './gameFile'
import type { Game } from './types'
import type { StoredDraft } from './wizard'

const format = 'svoya-igra-library'
export async function packLibrary(games: Game[], drafts: StoredDraft[], progress: (text: string) => void) {
  const Zip = (await import('jszip')).default
  const zip = new Zip()
  const { exportDraft } = await import('./draftFile')
  if (!games.length && !drafts.length) throw new Error('Выберите игры или черновики.')
  const started = Date.now()
  const paths: string[] = []
  for (const item of [...games, ...drafts]) {
    const title = item.title.trim() || 'Без названия'
    progress('Добавляю в архив: ' + title)
    const game = 'rounds' in item
    const name = game ? exportFileName(item) : 'Черновик — ' + title.replace(/[\\/:*?"<>|]+/g, ' ') + '.zip'
    const path = (paths.length + 1) + '. ' + name
    paths.push(path)
    zip.file(path, game ? await exportGame(item, true) : await exportDraft(item))
  }
  zip.file('Библиотека.json', JSON.stringify({ format, version: 1, paths }))
  progress('Собираю архив…')
  const blob = await zip.generateAsync({ type: 'blob' })
  const link = document.createElement('a')
  link.download = 'Мои игры — ' + new Date().toLocaleDateString('ru-RU') + '.zip'
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  games.forEach(game => markExported(game.id, started))
}

export async function unpackLibrary(zip: JSZip, names: string[], progress: (text: string) => void,
  duplicate: (title: string) => boolean) {
  const manifest = JSON.parse(await zip.file('Библиотека.json')!.async('string'))
  const paths: unknown = manifest?.paths
  if (manifest?.format !== format || manifest.version !== 1 || !Array.isArray(paths) ||
      !paths.length || new Set(paths).size !== paths.length || !paths.every(p => typeof p === 'string' && zip.file(p))) {
    throw new Error('Не удалось прочитать список игр в архиве.')
  }
  const Zip = (await import('jszip')).default
  const known = new Set(names.map(n => n.trim().toLowerCase()))
  let added = 0
  let skipped = 0
  const errors: string[] = []
  for (const path of paths) {
    progress('Открываю: ' + path)
    try {
      const inner = await Zip.loadAsync(await zip.file(path)!.async('arraybuffer'), { checkCRC32: true })
      const data = inner.file('game.json') ?? inner.file('draft.json')
      if (!data) throw new Error('Нет описания игры или черновика.')
      const info = JSON.parse(await data.async('string'))
      const title = String((info.game ?? info.draft)?.title ?? '').trim()
      if (known.has(title.toLowerCase()) && !duplicate(title || 'Без названия')) {
        skipped++
        continue
      }
      await readArchive(inner, path, undefined, true)
      known.add(title.toLowerCase())
      added++
    } catch (e) {
      errors.push(path + ' — ' + (e instanceof Error ? e.message : 'не удалось открыть'))
    }
  }
  return { added, skipped, errors }
}
