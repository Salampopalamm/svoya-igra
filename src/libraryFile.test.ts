import { it, expect, vi } from 'vitest'
import JSZip from 'jszip'
import { unpackLibrary } from './libraryFile'
import { readArchive } from './gameFile'

vi.mock('./gameFile', () => ({ readArchive: vi.fn() }))

function library(paths: string[]) {
  return new JSZip().file('Библиотека.json', JSON.stringify({ format: 'svoya-igra-library', version: 1, paths }))
}

it('проверяет все пути до начала импорта', async () => {
  const zip = library(['игра.zip', 'нет.zip']).file('игра.zip', 'тест')
  await expect(unpackLibrary(zip, [], vi.fn(), vi.fn())).rejects.toThrow('список игр')
  expect(readArchive).not.toHaveBeenCalled()
})

it('пропускает дубликат, сообщает о повреждении и открывает следующий файл', async () => {
  const file = (title: string) => new JSZip().file('game.json', JSON.stringify({ game: { title } }))
    .generateAsync({ type: 'uint8array' })
  const zip = library(['1.zip', '2.zip', '3.zip'])
    .file('1.zip', await file('Друзья')).file('2.zip', 'сломано').file('3.zip', await file('Коллеги'))
  const ask = vi.fn(() => false)
  const result = await unpackLibrary(zip, ['друзья'], vi.fn(), ask)
  expect(ask).toHaveBeenCalledWith('Друзья')
  expect(result).toMatchObject({ added: 1, skipped: 1 })
  expect(result.errors[0]).toContain('2.zip')
  expect(readArchive).toHaveBeenCalledTimes(1)
})
