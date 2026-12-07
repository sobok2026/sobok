import clsx from 'clsx'
import { useEffect, useId, useRef, useState } from 'react'
import type { SessionController } from '../../experience/session'
import type { CupOptionView, WorkspaceView } from '../../game/player-api'
import { useNotices } from '../use-session'
import { CupIcon } from './CupIcon'

const rows = {
  'hot-mug': { name: '머그', temperature: 'hot' },
  'hot-paper': { name: '종이컵', temperature: 'hot' },
  'iced-glass': { name: '트라이탄 컵', temperature: 'iced' },
  'iced-plastic': { name: '플라스틱 컵', temperature: 'iced' },
  'dine-in-vessel': { name: '전용 잔', temperature: null },
  'takeout-vessel': { name: '전용 컵', temperature: null },
} satisfies Record<string, { name: string; temperature: CupOptionView['temperature'] | null }>

export default function CupWorkspace({ view, session }: { view: WorkspaceView; session: SessionController }) {
  const [selected, setSelected] = useState<string | null>(null)
  const error = useNotices(session).findLast((notice) => notice.context === view.id && notice.kind === 'error')

  const choose = (cup: CupOptionView) => {
    setSelected(cup.id)
    if (cup.empty) session.clearAssessment(view.id)
    if (cup.action) session.input.press(cup.action, view.id)
  }

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-5 @[46rem]:grid-cols-2">
        {(['dine-in', 'takeout'] as const).map((service) => (
          <section key={service} className="min-w-0">
            <h3 className="mb-3 px-3 text-lg font-semibold">{service === 'dine-in' ? '매장' : '포장'}</h3>
            <div className="grid gap-3">
              {Object.entries(rows)
                .map(([row, detail]) => ({
                  ...detail,
                  id: row,
                  cups: view.cups.filter((cup) => cup.row === row && cup.service === service),
                }))
                .filter((row) => row.cups.length > 0)
                .map((row) => (
                  <CupGroup key={row.id} row={row} selected={selected} error={!!error} onChoose={choose} />
                ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

function CupGroup({
  row,
  selected,
  error,
  onChoose,
}: {
  row: { name: string; temperature: CupOptionView['temperature'] | null; cups: CupOptionView[] }
  selected: string | null
  error: boolean
  onChoose: (cup: CupOptionView) => void
}) {
  const id = useId()
  const helpRef = useRef<HTMLParagraphElement>(null)

  const { name, temperature, cups } = row
  const help = cups.find((cup) => cup.id === selected)?.emptyHelp

  useEffect(() => {
    if (help) helpRef.current?.scrollIntoView({ block: 'nearest' })
  }, [help])

  return (
    <section aria-labelledby={`${id}-title`} className="@container/cup-row min-w-0 rounded-3xl bg-control p-3">
      <h4 id={`${id}-title`} className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-lg font-semibold">
        {name}
        {temperature && (
          <span
            data-temperature={temperature}
            className="data-[temperature=hot]:text-hot data-[temperature=iced]:text-iced"
          >
            {temperature.toUpperCase()}
          </span>
        )}
      </h4>
      <div
        className={clsx(
          'grid items-start gap-1',
          temperature ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))]',
          temperature && (cups.length === 3 ? '@[20rem]/cup-row:grid-cols-3' : '@[20rem]/cup-row:grid-cols-4'),
        )}
      >
        {cups.map((cup) => (
          <CupTile
            key={cup.id}
            cup={cup}
            selected={selected === cup.id}
            error={selected === cup.id && error}
            helpId={help ? `${id}-help` : undefined}
            onChoose={onChoose}
          />
        ))}
      </div>
      {help && (
        <p
          ref={helpRef}
          id={`${id}-help`}
          role="status"
          className="mt-3 rounded-xl bg-surface p-3 text-base leading-relaxed"
        >
          {help}
        </p>
      )}
    </section>
  )
}

function CupTile({
  cup,
  selected,
  error,
  helpId,
  onChoose,
}: {
  cup: CupOptionView
  selected: boolean
  error: boolean
  helpId?: string
  onChoose: (cup: CupOptionView) => void
}) {
  const name = cup.count === null ? cup.name : `${cup.name} · ${cup.count}개`

  return (
    <button
      type="button"
      disabled={!cup.action && !cup.empty}
      aria-label={cup.empty ? `${name} · 보충 안내` : name}
      aria-describedby={selected && cup.empty ? helpId : undefined}
      data-empty={cup.empty}
      data-selected={selected && !error}
      data-error={error}
      className={clsx(
        'grid min-h-24 min-w-11 grid-rows-[3rem_auto] content-start justify-items-center gap-1',
        'rounded-xl border border-transparent px-1 py-2 text-lg leading-snug',
        'enabled:hover:bg-surface focus-visible:bg-surface enabled:active:border-control-line enabled:active:bg-surface',
        'data-[selected=true]:border-control-line data-[selected=true]:bg-surface data-[empty=true]:text-muted',
        'data-[error=true]:border-danger data-[error=true]:bg-danger/8',
        'disabled:cursor-default disabled:opacity-100 [&[data-empty=true]_svg]:opacity-45',
      )}
      onClick={() => onChoose(cup)}
    >
      <CupIcon cup={cup} />
      <span className="w-full text-center font-medium break-words">{cup.label}</span>
      {cup.count !== null && <span className="text-base text-muted">{cup.count}개</span>}
      {cup.empty && <span className="text-sm">보충 안내</span>}
    </button>
  )
}
