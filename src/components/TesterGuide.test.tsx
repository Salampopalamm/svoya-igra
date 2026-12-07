import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import TesterGuide from './TesterGuide'

it('показывает содержимое памятки в окне с заголовками, списками и ссылкой', () => {
  const html = renderToStaticMarkup(<TesterGuide />)
  expect(html).toContain('Памятка тестировщика «Своя игра»</h2>')
  expect(html).toContain('Проверить исправление</h3>')
  expect(html).toContain('Приложить тестовую игру</h3>')
  expect(html).toContain('<ol')
  expect(html).toContain('<ul')
  expect(html).toContain('<strong>«Запомнить момент»</strong>')
  expect(html).toContain('href="https://salampopalamm.github.io/svoya-igra/dev/"')
})
