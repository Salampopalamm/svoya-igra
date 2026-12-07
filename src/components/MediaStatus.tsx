import type { MediaProblem, PreloadProgress } from '../preload'

type Props = {
  own: PreloadProgress | null
  hall: MediaProblem[] | null
  gameId: string
}

const problemLabels: Record<MediaProblem['reason'], string> = {
  missing: 'Нет в хранилище браузера',
  broken: 'Браузер не смог открыть',
  unverified: 'Браузер не подтвердил готовность',
  clip: 'Начало фрагмента находится за концом файла',
}

function ProblemList({ title, files }: { title: string; files: MediaProblem[] }) {
  if (files.length === 0) return null
  return (
    <div className="text-sm">
      <p className="font-semibold">{title}</p>
      {Object.entries(problemLabels).map(([reason, label]) => {
        const names = [...new Set(files.filter((file) => file.reason === reason).map((file) => `«${file.name}»`))]
        return names.length > 0 && <p key={reason}>{label}: {names.join(', ')}.</p>
      })}
    </div>
  )
}

// На пульте видны только файлы, для которых проверка завершилась предупреждением.
export default function MediaStatus({ own, hall, gameId }: Props) {
  const hostProblems = own?.broken ?? []
  const hallProblems = hall ?? []
  if (hostProblems.length === 0 && hallProblems.length === 0) return null

  return (
    <div role="alert" className="flex flex-col gap-1 rounded-xl border-2 border-white bg-cell px-5 py-3">
      <p className="font-semibold">⚠ Не удалось проверить некоторые файлы</p>
      <ProblemList title="На пульте" files={hostProblems} />
      <ProblemList title="В зале" files={hallProblems} />
      <p className="text-sm text-muted">
        Проверьте эти файлы в репетиции. При необходимости поправьте фрагмент или замените файл в{' '}
        <a href={`#/edit/${encodeURIComponent(gameId)}`} className="underline hover:text-white">редакторе</a>.
      </p>
    </div>
  )
}
