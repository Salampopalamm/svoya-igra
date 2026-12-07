import { useCallback, useEffect, useRef, useState } from 'react'
import { mediaClock, setHallStamp, type HallStamp } from '../feedbackDiagnostics'
import { IS_DEV_SITE } from '../site'
import Board from '../components/Board'
import ScreenQuestion from '../components/ScreenQuestion'
import Scoreboard from '../components/Scoreboard'
import { GameLogo, HallFrame } from '../components/HallFrame'
import TeamIcon from '../components/TeamIcon'
import TeamsColumn from '../components/TeamsColumn'
import FinalScreen from '../components/FinalScreen'
import HallMousePanel from '../components/HallMousePanel'
import ErrorBoundary from '../components/ErrorBoundary'
import { Resizable } from '../components/Resizable'
import { ResizeContext } from '../hallResize'
import { MediaView } from '../components/MediaView'
import { finalStateOf, remover } from '../final'
import { formatPoints, stepById, type BranchState } from '../tree'
import type { QuestionTree } from '../types'
import { roundById } from '../game'
import { CHANNEL, hallMouseOn, type HallAction, type HallStatus, type LiveState, type Message } from '../live'
import { usePreload, type PreloadProgress } from '../preload'
import { specialTitle } from '../special'
import { answerOrder } from '../catAuction'
import { answerPoints, auctionNow, catNow } from '../play'
import CatAuctionScreen from '../components/CatAuctionScreen'
import HintPopup from '../components/HintPopup'
import { hintsOf } from '../hints'
import type { Theme } from '../types'
import { VideoContext, type VideoControl } from '../videoControl'

// По залу уже щёлкнули (звук разрешён). Помним и после сбоя: зал перезапускается без заставки.
let startedBefore = false
const hallViewport = () => ({ width: window.innerWidth, height: window.innerHeight })

function reportMedia(channel: BroadcastChannel | null, gameId: string | undefined, media: PreloadProgress | null) {
  if (!gameId || !media) return
  channel?.postMessage({
    type: 'hall-media',
    gameId,
    done: media.done,
    total: media.total,
    broken: media.broken.length,
    problems: media.broken,
  } satisfies Message)
}

// Экран зала: только показывает то, что прислал пульт. Ответ виден, лишь когда ведущий его открыл.
export default function ScreenApp() {
  const [live, setLive] = useState<LiveState | null>(null)
  // Браузер разрешает звук только после клика по окну — поэтому сначала заставка «Нажмите, чтобы начать»
  const [started, setStarted] = useState(startedBefore)
  const [hallId] = useState(() => IS_DEV_SITE ? crypto.randomUUID() : undefined)
  const [barDown, setBarDown] = useState(false) // плашку «Растянуть» можно опустить вниз, чтобы не закрывала шапку
  const channelRef = useRef<BroadcastChannel | null>(null)
  const stampRef = useRef<HallStamp>(undefined)
  const startedRef = useRef(started)
  // Файлы игры проверяем заранее, ещё на заставке, и сообщаем пульту о проблемах.
  const media = usePreload(live?.game, 'hall')
  const gameId = live?.game.id
  const mediaRef = useRef({ gameId, media })

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL)
    channelRef.current = channel
    if (IS_DEV_SITE) setHallStamp()
    const report = (status: HallStatus) => channel.postMessage({ type: 'hall', status } satisfies Message)
    channel.onmessage = (e: MessageEvent<Message>) => {
      if (e.data.type !== 'state') return
      setLive(e.data.state)
      if (IS_DEV_SITE) {
        const stamp = e.data.diagnostic
        stampRef.current = stamp
        setHallStamp(stamp)
        if (stamp) channel.postMessage({ type: 'hall-diagnostic', report: {
          kind: 'received', stamp, viewport: hallViewport(), hall: hallId, at: mediaClock(),
        } } satisfies Message)
      }
      report(startedRef.current ? 'ready' : 'waiting-click') // пульт мог открыться позже зала — напоминаем о себе
      const currentMedia = mediaRef.current
      reportMedia(channel, currentMedia.gameId, currentMedia.media)
    }
    channel.postMessage({ type: 'hello' } satisfies Message) // попросить у пульта текущее состояние
    const onClose = () => report('closed')
    const onResize = () => {
      const stamp = stampRef.current
      if (stamp) channel.postMessage({ type: 'hall-diagnostic', report: {
        kind: 'viewport', stamp, viewport: hallViewport(),
      } } satisfies Message)
    }
    if (IS_DEV_SITE) window.addEventListener('resize', onResize)
    window.addEventListener('pagehide', onClose)
    return () => {
      window.removeEventListener('pagehide', onClose)
      window.removeEventListener('resize', onResize)
      channel.close()
      channelRef.current = null
    }
  }, [hallId])

  useEffect(() => {
    mediaRef.current = { gameId, media }
    reportMedia(channelRef.current, gameId, media)
  }, [gameId, media])

  const reportVideo = useCallback<NonNullable<VideoControl['onDiagnostic']>>((signal, command, code) => {
    const stamp = stampRef.current
    if (stamp) channelRef.current?.postMessage({ type: 'hall-diagnostic', report: {
      kind: 'media', stamp, signal, seq: command?.seq, code,
      attempt: command?.diagnosticAttempt, hall: hallId, at: mediaClock(),
    } } satisfies Message)
  }, [hallId])

  function start() {
    setStarted(true)
    startedRef.current = true
    startedBefore = true
    channelRef.current?.postMessage({ type: 'hall', status: 'ready' } satisfies Message)
    // Во весь экран (на проекторе это и нужно). Не получилось — не страшно, есть F11.
    document.documentElement.requestFullscreen?.().catch(() => undefined)
  }

  // Видео в зале не удалось запустить со звуком — снова просим клик
  function soundBlocked() {
    setStarted(false)
    startedRef.current = false
    startedBefore = false
    channelRef.current?.postMessage({ type: 'hall', status: 'waiting-click' } satisfies Message)
  }

  if (!started) {
    const splash = (
      <button type="button" onClick={start} className="flex min-h-screen w-full flex-col items-center justify-center gap-8">
        <Splash theme={live?.game.theme} title={live?.game.title} />
        <span className="rounded-xl bg-accent px-10 py-5 text-3xl font-semibold text-on-accent">Нажмите, чтобы начать</span>
        <span className="text-lg text-muted">Включится звук и полный экран</span>
      </button>
    )
    return live ? (
      <HallFrame theme={live.game.theme} className="">
        {splash}
      </HallFrame>
    ) : (
      <div className="min-h-screen bg-bg text-white">{splash}</div>
    )
  }

  if (!live) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-2xl text-muted">
        Ожидание пульта ведущего…
      </div>
    )
  }

  const { game, current, slideIndex, showAnswer, answeringTeamId, screenHidden } = live

  const round = roundById(game, live.roundId)
  const category = current ? round.categories.find((c) => c.id === current.categoryId) : undefined
  const question = category?.questions.find((q) => q.id === current?.questionId)
  const answeringTeam = game.teams.find((t) => t.id === answeringTeamId)
  const turnTeam = game.teams.find((t) => t.id === live.turnTeamId)
  const triedTeamIds = live.triedTeamIds ?? []
  const stealing = triedTeamIds.length > 0
  const questionOpen = !!(category && question)
  // Финал идёт своими шагами: темы → ставки → вопрос → итоги
  const final = round.kind === 'final' ? finalStateOf(live.final, round) : null
  const finalRemover = final?.phase === 'themes' ? remover(game, final) : undefined
  // «Кот в мешке» ещё не отдан или на аукционе идут торги — в зале заставка вместо вопроса
  const catState = catNow(live)
  const auctionState = auctionNow(live)
  const intro = questionOpen && !showAnswer && ((!!catState && !catState.teamId) || auctionState?.phase === 'bets')
  // Подсветка команды: на табло и на заставке кота / аукциона — чей ход, в вопросе — кто отвечает;
  // ошибившиеся — бледные; в финале — кто убирает тему
  const activeTeamId = final ? (finalRemover?.id ?? null) : questionOpen && !intro ? answeringTeamId : (turnTeam?.id ?? null)
  const activeLabel = final ? 'УБИРАЕТ' : questionOpen && !intro ? (stealing && !catState && !auctionState ? 'ПЕРЕХВАТ' : 'ОТВЕЧАЕТ') : 'ХОД'
  // Подсказка, которую ведущий сейчас вывел в зал
  const openHint = live.hint?.open != null ? hintsOf(question)[live.hint.open] : undefined
  // Над вопросом аукциона — кто отвечает и его ставка
  const auctionBet = auctionState && answeringTeam ? auctionState.bets[answeringTeam.id] : undefined
  const questionTitle = auctionBet ? `Аукцион · ${answeringTeam!.name} · ставка ${auctionBet}` : question ? specialTitle(question) : null
  // Кого можно выбрать отвечающим мышью в зале: кота отдают любой команде, на аукционе — только командам со ставкой
  const pickTeams = catState
    ? catState.teamId ? [] : game.teams
    : auctionState
      ? auctionState.phase === 'question' ? answerOrder(game, live.turnTeamId, auctionState.bets).filter((t) => !triedTeamIds.includes(t.id)) : []
      : game.teams.filter((t) => !triedTeamIds.includes(t.id))
  const outTeamIds = questionOpen ? triedTeamIds : []

  // «Мышь в зале»: нажатия на экране зала уходят на пульт, игру меняет он
  function act(action: HallAction) {
    channelRef.current?.postMessage({ type: 'hall-action', action } satisfies Message)
  }

  // «Растянуть в зале»: у объектов рамки и уголки; размеры и расстановку запоминает пульт
  const resizing = !!live.resizeHall

  // Ветвящийся вопрос: какой шаг показывать, его варианты и (в конце) итог ветки
  const branchNode = question?.tree && live.branch ? stepById(question.tree, live.branch.nodeId) : undefined
  const step =
    question?.tree && live.branch && branchNode
      ? {
          nodeId: branchNode.id,
          content: branchNode.content,
          answer: branchNode.answer,
          options: question.tree.branchBy === 'choice' && !live.branch.done ? branchNode.options.map((o) => o.label) : [],
          summary:
            live.branch.done && answeringTeam
              ? `${answeringTeam.name}: ${formatPoints(live.branch.earned)}${openedHidden(question.tree, live.branch) ? ' · открыт скрытый вопрос!' : ''}`
              : undefined,
        }
      : undefined

  // На экране слайд (или ответ) со своей расстановкой — его объекты в этом режиме можно ещё и двигать
  const placedNow =
    !!question &&
    !!(showAnswer && (step ? step.answer : question.answer)?.place
      ? true
      : (branchNode?.content ?? question.slides[slideIndex])?.place)

  const content =
    category && question && intro ? (
      <CatAuctionScreen game={game} category={category} question={question} turnTeamId={live.turnTeamId} auction={auctionState} />
    ) : category && question ? (
      <VideoContext.Provider value={{
        video: live.video ?? null, suspended: screenHidden, onBlocked: soundBlocked,
        onDiagnostic: IS_DEV_SITE ? reportVideo : undefined,
      }}>
        <ScreenQuestion
          title={final ? `Финал · ${category.title}` : (questionTitle ?? undefined)}
          question={question}
          slideIndex={slideIndex}
          showAnswer={showAnswer}
          step={step}
          timer={live.timer ?? null}
          onPlace={resizing ? (target, place) => act({ kind: 'place', questionId: question.id, target, place }) : undefined}
        />
      </VideoContext.Provider>
    ) : final ? (
      <FinalScreen game={game} round={round} final={final} />
    ) : (
      // Размер табло — ползунок «Табло» (CSS zoom увеличивает ячейки и надписи целиком);
      // в режиме «Растянуть» у каждой ячейки и категории свой уголок
      <div className="[zoom:var(--board-scale,1)]">
        <Board
          round={round}
          interactive={false}
          unlockedIds={live.unlockedIds ?? []}
          onHallClick={hallMouseOn(live) && !resizing ? (categoryId, questionId) => act({ kind: 'open', categoryId, questionId }) : undefined}
        />
      </div>
    )
  // Вопрос или табло появляются плавно (новый ключ — новая анимация)
  const main = (
    <div
      key={question ? `${question.id}-${live.branch?.nodeId ?? ''}${intro ? '-intro' : ''}` :final ? `final-${final.phase}` : `board-${round.id}`}
      className="anim-appear flex min-h-0 flex-1 flex-col"
    >
      {/* Сломался вопрос или табло — зрители видят пустое место, а не ошибку; следующее действие пульта пробует снова */}
      <ErrorBoundary resetKey={live} fallback={() => null}>
        {content}
      </ErrorBoundary>
    </div>
  )

  // Вид команд выбирает ведущий на пульте: «Имена + фото» — колонка справа, иначе — полоса снизу
  const photosView = game.theme.teamView === 'photos'

  return (
    <ResizeContext.Provider
      value={
        resizing
          ? (target, value) =>
              act('id' in target ? { kind: 'size', id: target.id, value } : { kind: 'item-size', key: target.item, value })
          : null
      }
    >
      {/* Скрытый плеер остаётся в том же месте: пауза сохраняет позицию до показа зала. */}
      <HallFrame theme={game.theme} className={screenHidden ? 'hidden' : 'flex flex-col gap-6 px-12 py-10'}>
        {/* Подсказка к вопросу: всплывает поверх вопроса, пока ведущий её не уберёт */}
        {question && !intro && openHint && <HintPopup hint={openHint} index={live.hint!.open!} />}
        {/* Правило «ЕСЛИ → ТО» показало надпись: во весь экран поверх табло, пока ведущий не уберёт */}
        {live.shownText && (
          <div key={live.shownText} className="anim-appear fixed inset-0 z-40 flex items-center justify-center bg-bg p-16 text-center">
            <p className="font-display text-[min(7rem,9vw)] leading-tight break-words whitespace-pre-line text-white">{live.shownText}</p>
          </div>
        )}
        {/* Правило «ЕСЛИ → ТО» показало картинку или видео: во весь экран поверх табло, пока ведущий не уберёт */}
        {live.shownMedia && (
          <div key={live.shownMedia.id} className="anim-appear fixed inset-0 z-40 flex items-center justify-center bg-bg p-10">
            <VideoContext.Provider
              value={{
                video: { mediaId: live.shownMedia.id, playing: true, time: 0, volume: 1, seq: 1 },
                suspended: screenHidden, onBlocked: soundBlocked, onDiagnostic: IS_DEV_SITE ? reportVideo : undefined,
              }}
            >
              <MediaView media={live.shownMedia} mode="hall" className="max-h-full max-w-full" />
            </VideoContext.Provider>
          </div>
        )}
        {resizing && (
          <div className={`fixed inset-x-0 z-40 flex justify-center px-6 ${barDown ? 'bottom-3' : 'top-3'}`}>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-line bg-cell/95 p-2 pl-5 text-lg shadow-2xl">
              <span>Тяните уголки ◢ — размер{placedNow ? ', объекты слайда — место' : ''}</span>
              <button
                type="button"
                onClick={() => act({ kind: 'resize-done' })}
                className="h-12 rounded-xl bg-accent px-6 font-semibold text-on-accent hover:opacity-90"
              >
                Готово
              </button>
              <button
                type="button"
                onClick={() => setBarDown(!barDown)}
                aria-label={barDown ? 'Поднять плашку наверх' : 'Опустить плашку вниз'}
                title={barDown ? 'Поднять плашку наверх' : 'Опустить плашку вниз'}
                className="h-12 w-12 rounded-xl border-2 border-line hover:border-white"
              >
                {barDown ? '▴' : '▾'}
              </button>
            </div>
          </div>
        )}
        {hallMouseOn(live) && !resizing && question && (
          <HallMousePanel
            question={question}
            slideIndex={slideIndex}
            showAnswer={showAnswer}
            answeringTeam={answeringTeam}
            timer={live.timer ?? null}
            scoring={!final && !question.tree && !live.viewOnly && auctionState?.phase !== 'bets'}
            plus={answerPoints(live, answeringTeamId).plus}
            minus={answerPoints(live, answeringTeamId).minus}
            pickTeams={pickTeams}
            pickLabel={catState && !catState.teamId ? 'Кому отдать кота?' : 'Кто отвечает?'}
            final={!!final}
            onAction={act}
          />
        )}
        {/* Во время вопроса шапки нет — всё место вопросу и картинкам; в репетиции метка остаётся в углу */}
        {questionOpen && live.rehearsal && (
          <span className="fixed top-3 left-3 z-20 rounded-lg border-2 border-dashed border-white px-3 py-1 text-sm font-semibold tracking-widest">
            РЕПЕТИЦИЯ
          </span>
        )}
        {!questionOpen && (
          <header className="flex items-center justify-between">
            <Resizable item="head:title" label="Название игры">
              <GameLogo
                theme={game.theme}
                className="h-14 max-w-60"
                fallback={<span className="font-display text-2xl">{game.title.toUpperCase()}</span>}
              />
            </Resizable>
            <span className="flex items-center gap-4">
              <Resizable item="head:round" label="Раунд">
                <span className="font-display text-2xl">{round.title.toUpperCase()}</span>
              </Resizable>
              {/* Репетиция: в зале видно, что это не настоящая игра */}
              {live.rehearsal && (
                <span className="rounded-lg border-2 border-dashed border-white px-3 py-1 text-lg font-semibold tracking-widest">
                  РЕПЕТИЦИЯ
                </span>
              )}
            </span>
            {!final && turnTeam ? (
              <Resizable item="head:turn" label="Чей ход">
                <span className="flex items-center gap-2.5 rounded-xl border-[3px] border-accent bg-cell px-5 py-2 text-xl font-semibold">
                  <TeamIcon team={turnTeam} size={28} />
                  Ход: {turnTeam.name}
                </span>
              </Resizable>
            ) : (
              <span className="text-sm text-muted">F11 — во весь экран</span>
            )}
          </header>
        )}

        {photosView ? (
          // Колонка команд шире или уже вместе с ползунком «Команды и счёт», внутри всё увеличено так же
          <div className="grid flex-1 gap-8" style={{ gridTemplateColumns: 'minmax(0, 1fr) calc(380px * var(--teams-scale, 1))' }}>
            <div className="flex flex-col">{main}</div>
            <div className="[zoom:var(--teams-scale,1)]">
              <TeamsColumn
                teams={game.teams}
                players={game.players}
                activeTeamId={activeTeamId}
                activeLabel={activeLabel}
                outTeamIds={outTeamIds}
                showPhotos={game.theme.showPhotos}
              />
            </div>
          </div>
        ) : (
          <>
            {main}
            <div className="[zoom:var(--teams-scale,1)]">
              <Scoreboard
                teams={game.teams}
                activeTeamId={activeTeamId}
                activeLabel={activeLabel}
                outTeamIds={outTeamIds}
              />
            </div>
          </>
        )}
      </HallFrame>
      {screenHidden && (
        <HallFrame theme={game.theme} className="anim-appear flex flex-col items-center justify-center gap-6">
          <Splash theme={game.theme} title={game.title} />
        </HallFrame>
      )}
    </ResizeContext.Provider>
  )
}

// Открыл ли пройденный путь ветки скрытый вопрос (для итога в зале)
function openedHidden(tree: QuestionTree, branch: BranchState): boolean {
  return branch.path.some((p) => !!stepById(tree, p.nodeId)?.options[p.option]?.unlockQuestionId)
}

// Заставка: логотип клиента (если есть), «СВОЯ ИГРА» и название игры
function Splash({ theme, title }: { theme?: Theme; title?: string }) {
  return (
    <div className="flex flex-col items-center gap-6">
      {theme && <GameLogo theme={theme} className="max-h-48 max-w-[60vw]" />}
      <span className="font-display text-6xl">СВОЯ ИГРА</span>
      {title && <span className="text-2xl text-muted">{title}</span>}
    </div>
  )
}
