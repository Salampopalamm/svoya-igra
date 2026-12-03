import JSZip from 'jszip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveImportedDraft } from './db'
import { importDraftArchive } from './draftFile'
import { picture } from './testing'
import { newDraft } from './wizard'

vi.mock('./db', () => ({ saveImportedDraft: vi.fn() }))

describe('открытие файла черновика', () => {
  const draft = { ...newDraft(), title: 'Незаконченная игра', step: 1 }
  const photo = picture('фото.png')
  const row = draft.rows[4]
  row.media = photo
  row.question = 'Вопрос без ответа'

  function archive({ withPhoto = true, version = 1 } = {}) {
    const zip = new JSZip()
    zip.file('draft.json', JSON.stringify({
      format: 'svoya-igra-draft',
      version,
      draft: { ...draft, lastRowId: row.id },
      media: [{ id: photo.id, mime: 'image/png' }],
    }))
    if (withPhoto) zip.file('media/0', new Uint8Array([1, 2, 3]))
    return zip
  }

  beforeEach(() => vi.mocked(saveImportedDraft).mockClear())

  it('сохраняет незаконченный вопрос и связывает его с отдельной копией файла', async () => {
    const copy = await importDraftArchive(archive())
    const media = copy.rows[4].media!
    expect(copy).toMatchObject({ title: draft.title, step: 1, lastRowId: row.id })
    expect(copy.rows[4]).toMatchObject({ question: row.question, answer: '' })
    expect(media).toMatchObject({ name: photo.name, type: photo.type })
    expect(media.id).not.toBe(photo.id)

    const [saved, files] = vi.mocked(saveImportedDraft).mock.calls[0]
    expect(saved).toEqual(copy)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatchObject({ id: media.id, name: photo.name })
    expect(files[0].blob.type).toBe('image/png')
    expect(new Uint8Array(await files[0].blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('показывает, какого вложения не хватает, и ничего не записывает', async () => {
    await expect(importDraftArchive(archive({ withPhoto: false }))).rejects.toThrow('фото.png')
    expect(saveImportedDraft).not.toHaveBeenCalled()
  })

  it('отклоняет неизвестную версию файла', async () => {
    await expect(importDraftArchive(archive({ version: 2 }))).rejects.toThrow('версия файла черновика')
    expect(saveImportedDraft).not.toHaveBeenCalled()
  })
})
