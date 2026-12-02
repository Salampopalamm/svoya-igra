import { describe, expect, it } from 'vitest'
import { failureReport, HallDiagnostics } from './feedbackDiagnostics'

describe('диагностика пульта и зала', () => {
  it('чужое и старое подтверждения не подменяют последнюю отправку', () => {
    const host = new HallDiagnostics('наш пульт')
    const first = host.sent(null, 1000)
    const second = host.sent(null, 2000)
    const viewport = { width: 1280, height: 720 }
    host.accept({ kind: 'received', stamp: { ...second, host: 'другой пульт' }, viewport }, 2000)
    host.accept({ kind: 'received', stamp: first, viewport }, 3000)
    expect(host.capture().hall).toContain('Последнее состояние ждёт подтверждения')
    host.accept({ kind: 'received', stamp: second, viewport }, 4000)
    host.accept({ kind: 'received', stamp: first, viewport }, 5000)
    host.accept({ kind: 'viewport', stamp: second, viewport: { width: 1920, height: 1080 } }, 6000)
    expect(host.capture().hall).toContain('Зал получил состояние №2')
    expect(host.capture().hall).toContain('1920 × 1080')
    expect(host.capture().hall).not.toContain('ждёт подтверждения')
  })

  it('показывает результат проверки файлов, сбой и события медиа в соответствующих отчётах', () => {
    const host = new HallDiagnostics('наш пульт')
    const stamp = host.sent({ mediaId: 'идентификатор', seq: 2, volume: 1, time: 0, playing: true }, 1000)
    host.updateStatus('ready')
    host.updateFiles({ done: 4, total: 5, broken: 1 })
    host.accept({ kind: 'media', stamp, seq: 2, signal: 'error', code: 3 }, 2000)
    host.accept({ kind: 'failure', stamp, detail: 'TypeError' }, 2000)
    host.audio('waiting', 3000)
    const { hall, media } = host.capture()
    expect(hall).toContain('проверено 4 из 5 · проблемных 1')
    expect(hall).toContain('Последний сбой экрана зала')
    expect(hall).not.toContain('ошибка декодирования')
    expect(media).toContain('команда видео №2')
    expect(media).toContain('команда №2 · ошибка декодирования')
    expect(media).toContain('Музыка ждёт данные')
    expect(media).not.toContain('идентификатор')
    host.updateStatus('closed')
    expect(host.capture().hall).toContain('Зал · закрыт')
    expect(host.capture().hall).not.toContain('проверено')
  })
})

it('сведения о сбое содержат экран, версию и причину без текста ошибки и полного адреса', () => {
  const error = new TypeError('Cannot read properties of undefined (личное название)')
  error.stack = 'TypeError: личное название\n    at fn (https://example.com/private/index-abc.js:22:4)'
  const report = failureReport(error, '#/play/secret', 1000, '02.12 · abc')
  expect(report).toContain('DEV 02.12 · abc · Пульт ведущего')
  expect(report).toContain('отсутствует ожидаемое значение')
  expect(report).toContain('index-abc.js:22:4')
  for (const privateValue of ['secret', 'личное название', 'example.com']) expect(report).not.toContain(privateValue)
})
