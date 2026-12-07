import { roundById } from './game'
import { formatTime, type LiveState } from './live'
import { KIND_NAMES } from './log'
import { APP_KEY } from './site'
import { specialParts } from './special'
import { questionPlace } from './feedbackPreparation'

type Section = { title: string; lines: string[]; roundId: string | null; openId: string | null; place?: string }
export type MomentTrace = { report: string; previous: string; place?: string }

function heading(s: LiveState) {
  const round = roundById(s.game, s.roundId)
  const category = round?.categories.find(c => c.id === s.current?.categoryId)
  const q = category?.questions.find(q => q.id === s.current?.questionId)
  const title = [s.rehearsal && 'Репетиция', round?.title, category?.title, q?.value].filter(v => v || v === 0)
  if (q) {
    title.push(...specialParts(q))
    if (q.hintCost) title.push(`подсказка −${q.hintCost}`)
    title.push(s.game.playRules?.steal === 'half' ? 'правило перехвата ½' : 'правило перехвата за полную цену')
  }
  return title.join(' · ') || 'Табло'
}

const asText = (s?: Section) => s ? [s.title, ...s.lines].join('\n') : ''
const teamName = (s: LiveState, id: string) => s.game.teams.find(t => t.id === id)?.name ?? 'Команда'

// Каждое открытие вопроса образует новый раздел, даже если повторно открыли ту же ячейку.
// После ответа раздел остаётся текущим: ошибку начисления часто замечают уже на табло.
export class FeedbackTrace {
  sections: Section[]
  last?: LiveState

  constructor(sections: Section[] = []) { this.sections = sections }

  record(next: LiveState, at: number, boundary = '') {
    const old = this.last
    if (old === next && !boundary) return false
    this.last = next
    const opened = !!next.current && next.current.questionId !== old?.current?.questionId
    const previous = this.sections.at(-1)
    const resumed = !old && previous?.roundId === next.roundId && previous.openId === (next.current?.questionId ?? null)
    const sectionStart = !resumed && (!old || opened || next.roundId !== old.roundId || !!boundary)
    if (sectionStart) {
      this.sections.push({ title: heading(next), lines: [], roundId: next.roundId, openId: null })
      if (this.sections.length > 200) this.sections.shift()
    }
    const section = this.sections.at(-1)!
    section.openId = next.current?.questionId ?? null
    if (next.current || !section.place) {
      const round = roundById(next.game, next.roundId)
      const category = round?.categories.find(c => c.id === next.current?.categoryId)
      const question = category?.questions.find(q => q.id === next.current?.questionId)
      section.place = round && (question ? questionPlace(round.title, category?.title, question.value,
        next.branch ? undefined : next.slideIndex) : questionPlace(round.title, 'Табло'))
    }
    const lines: string[] = []
    if (boundary) lines.push(boundary)
    if (!old) lines.push(next.current ? 'Пульт открыт на вопросе' : 'Пульт открыт на табло')
    else if (opened) lines.push(next.viewOnly ? 'Открыт сыгранный вопрос для просмотра' : 'Открыт вопрос')
    else if (next.roundId !== old.roundId) lines.push('Переход в раунд')

    // Журнал игры уже содержит реальные изменения счёта. При восстановлении старого
    // состояния (отмена, выход из репетиции) его старые записи заново не проигрываем.
    if (old && !boundary && old.log !== next.log && next.log?.length) {
      const tail = old.log?.at(-1)
      const lastIndex = tail ? next.log.lastIndexOf(tail) : -1
      if (!tail || lastIndex >= 0) {
        const scores = new Map(old.game.teams.map(t => [t.id, t.score]))
        for (const entry of next.log.slice(lastIndex + 1)) {
          const fields = [KIND_NAMES[entry.kind]]
          if (entry.teamId) {
            const before = scores.get(entry.teamId) ?? 0
            const after = before + entry.points
            fields.push(teamName(next, entry.teamId), `${before} → ${after} (${entry.points > 0 ? '+' : ''}${entry.points})`)
            scores.set(entry.teamId, after)
          }
          if (entry.note) fields.push(entry.note)
          lines.push(fields.join(' · '))
        }
        for (const team of next.game.teams) {
          if (scores.get(team.id) !== team.score) lines.push(`Фактический счёт · ${team.name} · ${team.score}`)
        }
      }
    }
    if (next.current) {
      if (next.answeringTeamId && (sectionStart || old?.answeringTeamId !== next.answeringTeamId)) {
        lines.push(`${next.triedTeamIds.length ? 'Перехват' : 'Отвечает'} · ${teamName(next, next.answeringTeamId)}`)
      }
      if (next.slideIndex !== (sectionStart ? 0 : old?.slideIndex)) lines.push(`Слайд ${next.slideIndex + 1}`)
      if (next.showAnswer && (sectionStart || !old?.showAnswer)) lines.push('Показан ответ')
      if (next.hint?.open != null && (sectionStart || old?.hint?.open !== next.hint.open)) lines.push(`Подсказка ${next.hint.open + 1}`)
      if (next.auction?.phase === 'question' && old?.auction?.phase === 'bets') {
        lines.push('Ставки · ' + Object.entries(next.auction.bets).map(([id, bet]) => `${teamName(next, id)}: ${bet ?? 'пас'}`).join(', '))
      }
      if (next.cat?.teamId && next.cat.teamId !== old?.cat?.teamId) lines.push(`Кот передан · ${teamName(next, next.cat.teamId)}`)
      const timer = next.timer
      if (timer && timer !== old?.timer) {
        if (timer.endsAt !== null) lines.push(timer.endsAt <= at ? 'Время вышло' : `Таймер запущен · ${formatTime(timer.endsAt - at)}`)
        else if (old?.timer?.endsAt != null && timer.leftMs > 0) lines.push(`Таймер остановлен · ${formatTime(timer.leftMs)}`)
        else if (sectionStart || timer.leftMs !== old?.timer?.leftMs) lines.push(`Таймер · ${formatTime(timer.leftMs)}`)
      }
    } else if (old?.current && !boundary) lines.push('Вопрос закрыт')
    if (boundary && old) {
      lines.push('Счёт · ' + next.game.teams.map(t => `${t.name} ${t.score}`).join(', '))
    }
    for (const line of lines) this.write(line, at)
    return sectionStart || lines.length > 0
  }

  write(line: string, at: number) {
    const rows = this.sections.at(-1)?.lines
    if (!rows) return
    // Сохраняем начало вопроса и последние события даже при очень долгом показе.
    if (rows.length >= 200) rows.splice(1, 2, '…')
    rows.push(`${new Date(at).toTimeString().slice(0, 8)}  ${line.replace(/\s+/g, ' ').slice(0, 240)}`)
  }

  capture(): MomentTrace {
    const latest = this.sections.at(-1)
    return { report: asText(latest), previous: asText(this.sections.at(-2)), place: latest?.place }
  }

  fullText() { return this.sections.map(asText).join('\n\n') }
}

let active: { gameId: string; trace: FeedbackTrace } | undefined
let mounted = false
const key = (id: string) => `${APP_KEY}:feedback-trace:${id}`

export function observeHost(s: LiveState, boundary?: string) {
  if (active?.gameId !== s.game.id || (!mounted && active.trace.last !== s)) {
    let trace = new FeedbackTrace()
    try {
      const sections: unknown = JSON.parse(sessionStorage.getItem(key(s.game.id)) ?? '[]')
      if (Array.isArray(sections) && sections.every(v => typeof v?.title === 'string' && (v.place == null || typeof v.place === 'string') &&
        Array.isArray(v.lines) && v.lines.every((l: unknown) => typeof l === 'string'))) trace = new FeedbackTrace(sections.slice(-200))
    } catch { /* Партия работает и при недоступном хранилище. */ }
    active = { gameId: s.game.id, trace }
  }
  mounted = true
  if (active.trace.record(s, Date.now(), boundary)) persistTrace()
}

function persistTrace() {
  if (!active) return
  try { sessionStorage.setItem(key(active.gameId), JSON.stringify(active.trace.sections)) } catch { /* До закрытия пульта журнал остаётся в памяти. */ }
}

export function timerExpired(at: number) {
  active?.trace.write('Время вышло', at)
  persistTrace()
}

export function hostTrace(hash: string) {
  return mounted && active && hash === `#/play/${encodeURIComponent(active.gameId)}` ? active.trace : undefined
}

export function releaseHostTrace() { mounted = false }
