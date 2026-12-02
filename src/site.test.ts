import { describe, expect, it } from 'vitest'
import { buildVersion, feedbackScreen, issueUrl } from './site'

describe('ссылка на анкету замечания', () => {
  it('шаблон и версия, версия закодирована', () => {
    expect(issueUrl('bug.yml', '27.11 · 96da391')).toBe(
      'https://github.com/Salampopalamm/svoya-igra/issues/new?template=bug.yml&version=27.11%20%C2%B7%2096da391',
    )
  })
  it('нет версии — без поля версии', () => {
    expect(issueUrl('idea.yml', '')).toBe('https://github.com/Salampopalamm/svoya-igra/issues/new?template=idea.yml')
  })
  it.each(['bug.yml', 'improvement.yml', 'idea.yml'] as const)('открывает %s с выбранным элементом', (template) => {
    const context = 'Редактор игры · Цены ×2 / ÷2 & «Кот»'
    const { searchParams } = new URL(issueUrl(template, '01.12 · abc', context))
    expect(searchParams.get('template')).toBe(template)
    expect(searchParams.get('context')).toBe(context)
    expect(searchParams.get('version')).toBe('01.12 · abc')
  })
})

describe('экран в замечании', () => {
  it.each([
    ['', 'Мои игры'], ['#/', 'Мои игры'], ['#/play/123', 'Пульт ведущего'],
    ['#/edit/123', 'Редактор игры'], ['#/teams/123', 'Команды и игроки'],
    ['#/new', 'Создать игру'], ['#/draft/123', 'Создать игру'], ['#/screen', 'Экран зала'],
  ])('%s → %s', (hash, name) => expect(feedbackScreen(hash)).toBe(name))
})

describe('версия сайта в метке DEV', () => {
  it('дата дд.мм и номер коммита', () => {
    expect(buildVersion('96da391', '2026-11-27')).toBe('27.11 · 96da391')
  })
  it('нет git — пусто, нет даты — только номер', () => {
    expect(buildVersion('', '')).toBe('')
    expect(buildVersion('96da391', '')).toBe('96da391')
  })
})
