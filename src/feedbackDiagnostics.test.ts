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

  it('меряет команду и запуск видео по одному окну зала и первой отправке', () => {
    const host = new HallDiagnostics('наш пульт')
    const attempt = host.startVideo(1000, 'start')
    const video = { mediaId: 'скрытый файл.mp4', seq: 1, volume: 1, time: 0, playing: true, diagnosticAttempt: attempt }
    const stamp = host.sent(video, 1010)
    const repeat = host.sent({ ...video, volume: 0.5 }, 1020)
    const viewport = { width: 1280, height: 720 }
    expect(stamp.videoAttempt).toBe(attempt)
    expect(repeat.videoAttempt).toBe(attempt)

    host.accept({ kind: 'received', stamp, viewport, hall: 'первый зал', at: 1035 }, 1050)
    host.accept({ kind: 'received', stamp: repeat, viewport, hall: 'второй зал', at: 1040 }, 1060)
    host.accept({ kind: 'media', stamp, signal: 'playing', hall: 'первый зал', at: 1060 }, 1070)
    host.accept({ kind: 'media', stamp, signal: 'playing', attempt, hall: 'второй зал', at: 1070 }, 1080)
    host.accept({ kind: 'received', stamp: repeat, viewport, hall: 'первый зал', at: 1080 }, 1090)
    host.accept({ kind: 'media', stamp: repeat, signal: 'playing', attempt, hall: 'первый зал', at: 1140 }, 1200)
    host.accept({ kind: 'media', stamp: repeat, signal: 'error', attempt, hall: 'второй зал', at: 1150, code: 3 }, 1210)

    const { media, hall } = host.capture()
    expect(media).toContain('команда дошла до зала за 25 мс')
    expect(media).toContain('воспроизведение началось через 140 мс')
    expect(media).not.toContain('ошибка декодирования')
    expect(hall).not.toContain('мс')
    for (const privateValue of ['скрытый файл.mp4', 'первый зал', 'второй зал', 'наш пульт']) {
      expect(media).not.toContain(privateValue)
    }
  })

  it('не относит старую команду к новой, даже если у них совпал номер видео', () => {
    const host = new HallDiagnostics('наш пульт')
    const first = host.startVideo(1000, 'start')
    const video = { mediaId: 'видео', seq: 1, volume: 1, time: 0, playing: true, diagnosticAttempt: first }
    const firstStamp = host.sent(video, 1010)
    const viewport = { width: 1280, height: 720 }
    host.accept({ kind: 'received', stamp: firstStamp, viewport, hall: 'зал', at: 1020 }, 1030)
    const second = host.startVideo(1100, 'start')
    const secondStamp = host.sent({ ...video, diagnosticAttempt: second }, 1110)
    host.accept({ kind: 'received', stamp: secondStamp, viewport, hall: 'зал', at: 1120 }, 1130)
    host.accept({ kind: 'media', stamp: secondStamp, signal: 'playing', attempt: first, hall: 'зал', at: 1140 }, 1150)

    expect(first).not.toBe(second)
    expect(host.capture().media).toContain('попытка прервана до начала воспроизведения')
    expect(host.capture().media).toContain('начало воспроизведения ещё не зафиксировано')
    expect(host.capture().media).not.toContain('воспроизведение началось через')

    host.accept({ kind: 'media', stamp: secondStamp, signal: 'error', attempt: second, hall: 'зал', at: 1160, code: 4 }, 1170)
    expect(host.capture().media).toContain('воспроизведение не началось: формат не поддерживается')
    expect(host.capture().media).not.toContain('начало воспроизведения ещё не зафиксировано')
  })

  it('отдельно считает перемотку и остановки на загрузку, исключая паузу и стартовое ожидание', () => {
    const host = new HallDiagnostics('наш пульт')
    const attempt = host.startVideo(1000, 'start')
    const stamp = host.sent({ mediaId: 'видео', seq: 2, volume: 1, time: 0, playing: true, diagnosticAttempt: attempt }, 1010)
    host.accept({ kind: 'received', stamp, viewport: { width: 1280, height: 720 }, hall: 'зал', at: 1020 }, 1030)
    const videoSignal = (signal: 'playing' | 'waiting' | 'seeking' | 'seeked' | 'pause', at: number) => {
      host.accept({ kind: 'media', stamp, signal, attempt, hall: 'зал', at }, at + 10)
    }
    videoSignal('waiting', 1030)
    videoSignal('playing', 1120)
    videoSignal('waiting', 1200)
    videoSignal('waiting', 1210)
    videoSignal('playing', 1245)
    videoSignal('seeking', 1300)
    videoSignal('waiting', 1310)
    videoSignal('seeked', 1380)
    videoSignal('waiting', 1390)
    videoSignal('playing', 1400)
    videoSignal('waiting', 1510)
    videoSignal('pause', 1520)
    videoSignal('waiting', 1530)
    videoSignal('playing', 1630)

    const { media } = host.capture()
    expect(media).toContain('воспроизведение началось через 120 мс')
    expect(media).toContain('перемотка: 1, всего 80 мс')
    expect(media).toContain('остановки на загрузку: 1, всего 45 мс')
  })

  it('меряет перемотку видео на паузе без ожидания запуска', () => {
    const host = new HallDiagnostics('наш пульт')
    const attempt = host.startVideo(1000, 'seek')
    const stamp = host.sent({ mediaId: 'видео', seq: 1, volume: 1, time: 10, playing: false, diagnosticAttempt: attempt }, 1010)
    host.accept({ kind: 'received', stamp, viewport: { width: 1280, height: 720 }, hall: 'зал', at: 1020 }, 1030)
    host.accept({ kind: 'media', stamp, signal: 'seeking', attempt, hall: 'зал', at: 1060 }, 1070)
    host.accept({ kind: 'media', stamp, signal: 'seeked', attempt, hall: 'зал', at: 1100 }, 1110)
    expect(host.capture().media).toContain('перемотка: 1, всего 40 мс')
    expect(host.capture().media).not.toContain('начало воспроизведения ещё не зафиксировано')
  })

  it('показывает время зависания на момент снимка и сбрасывает его после команды паузы', () => {
    const host = new HallDiagnostics('наш пульт')
    const attempt = host.startVideo(1000, 'start')
    const video = { mediaId: 'видео', seq: 1, volume: 1, time: 0, playing: true, diagnosticAttempt: attempt }
    const stamp = host.sent(video, 1010)
    host.accept({ kind: 'received', stamp, viewport: { width: 1280, height: 720 }, hall: 'зал', at: 1020 }, 1030)
    expect(host.capture(1100).media).toContain('начало воспроизведения ещё не зафиксировано (прошло 100 мс)')
    host.accept({ kind: 'media', stamp, signal: 'playing', attempt, hall: 'зал', at: 1150 }, 1160)
    host.accept({ kind: 'media', stamp, signal: 'waiting', attempt, hall: 'зал', at: 1200 }, 1210)
    expect(host.capture(1450).media).toContain('плеер ещё ждёт данные (прошло 250 мс)')

    host.sent({ ...video, seq: 2, playing: false, diagnosticAttempt: undefined }, 1500)
    expect(host.capture(1600).media).not.toMatch(/ждёт данные \(прошло|остановки на загрузку/)

    const seek = host.startVideo(1700, 'seek')
    const nextStamp = host.sent({ ...video, seq: 3, playing: false, diagnosticAttempt: seek }, 1710)
    host.accept({ kind: 'received', stamp: nextStamp, viewport: { width: 1280, height: 720 }, hall: 'зал', at: 1720 }, 1730)
    host.accept({ kind: 'media', stamp: nextStamp, signal: 'seeking', attempt: seek, hall: 'зал', at: 1750 }, 1760)
    expect(host.capture(1900).media).toContain('перемотка ещё не завершилась (прошло 150 мс)')
  })

  it('отмечает блокировку звука, когда видео всё же запустилось без него', () => {
    const host = new HallDiagnostics('наш пульт')
    const attempt = host.startVideo(1000, 'start')
    const stamp = host.sent({ mediaId: 'видео', seq: 1, volume: 1, time: 0, playing: true, diagnosticAttempt: attempt }, 1010)
    host.accept({ kind: 'received', stamp, viewport: { width: 1280, height: 720 }, hall: 'зал', at: 1020 }, 1030)
    host.accept({ kind: 'media', stamp, signal: 'blocked', attempt, hall: 'зал', at: 1040 }, 1050)
    host.accept({ kind: 'media', stamp, signal: 'playing', attempt, hall: 'зал', at: 1060 }, 1070)
    expect(host.capture().media).toContain('воспроизведение началось через 60 мс')
    expect(host.capture().media).toContain('браузер заблокировал запуск со звуком')
  })

  it('считает запуск музыки от play, отделяет повторы и скрывает сведения о файле', () => {
    const host = new HallDiagnostics('наш пульт')
    const file = 'скрытая песня.mp3'
    host.audio('ready', 900, undefined, file)
    host.audio('play', 1000, undefined, file)
    host.audio('playing', 1050, undefined, 'другой файл')
    host.audio('waiting', 1060, undefined, file)
    host.audio('playing', 1170, undefined, file)
    host.audio('waiting', 1300, undefined, file)
    host.audio('playing', 1335, undefined, file)
    host.audio('pause', 1500, undefined, file)
    host.audio('play', 1600, undefined, file)
    host.audio('error', 1700, 3, file)

    const { media } = host.capture()
    expect(media).toContain('Музыка · запуск — воспроизведение началось через 170 мс')
    expect(media).toContain('остановки на загрузку: 1, всего 35 мс')
    expect(media).toContain('Музыка · запуск — воспроизведение не началось: ошибка декодирования')
    expect(media).not.toContain(file)
  })

  it('ограничивает число попыток в отчёте', () => {
    const host = new HallDiagnostics('наш пульт')
    for (let index = 0; index < 12; index++) {
      host.audio('play', index * 1000)
      host.audio('playing', index * 1000 + 100 + index)
    }
    const { media } = host.capture()
    expect(media).toContain('111 мс')
    expect(media).not.toContain('100 мс')
    expect(media.match(/Музыка · запуск/g)?.length).toBeLessThan(12)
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
