import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import MediaStatus from './MediaStatus'

describe('предупреждения о файлах игры', () => {
  it('ничего не показывает во время проверки и после её успеха', () => {
    for (const done of [0, 1]) {
      const html = renderToStaticMarkup(
        <MediaStatus own={{ done, total: 1, broken: [] }} hall={[]} gameId="игра" />,
      )
      expect(html).toBe('')
    }
  })

  it('предупреждает, когда браузер не подтвердил готовность файла', () => {
    const html = renderToStaticMarkup(
      <MediaStatus
        own={{ done: 1, total: 1, broken: [{ name: 'Фрагмент.mp3', reason: 'unverified' }] }}
        hall={null}
        gameId="игра"
      />,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain('Не удалось проверить некоторые файлы')
    expect(html).toContain('Браузер не подтвердил готовность:')
    expect(html).toContain('Фрагмент.mp3')
  })

  it('показывает проблему в зале при успешной проверке на пульте', () => {
    const html = renderToStaticMarkup(
      <MediaStatus
        own={{ done: 1, total: 1, broken: [] }}
        hall={[{ name: 'Ролик.mp4', reason: 'missing' }]}
        gameId="игра"
      />,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain('В зале')
    expect(html).toContain('Нет в хранилище браузера:')
    expect(html).toContain('Ролик.mp4')
  })
})
