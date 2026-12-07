import clsx from 'clsx'
import type { SessionController } from '../../experience/session'
import type { OrderSummaryView } from '../../game/player-api'

export default function OrderContext({
  view,
  session,
  progress = false,
}: {
  view: OrderSummaryView
  session: SessionController
  progress?: boolean
}) {
  return (
    <section aria-label="현재 주문" className="min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h2 className="min-w-0 text-lg leading-snug font-semibold">{view.name}</h2>
        {view.hasLabel && (
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 text-base font-medium text-brand"
            aria-haspopup="dialog"
            onClick={session.openLabel}
          >
            <kbd className="rounded border border-line px-1 text-sm">L</kbd>주문 라벨
          </button>
        )}
      </header>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
        {view.temperature && (
          <span
            data-temperature={view.temperature}
            className={clsx(
              'rounded-md px-2 py-0.5 text-sm font-bold text-white',
              'data-[temperature=HOT]:bg-hot data-[temperature=ICED]:bg-iced',
            )}
          >
            {view.temperature}
          </span>
        )}
        {view.variant && <span>{view.variant}</span>}
        <span>
          {view.size} · {view.service}
        </span>
        {view.customCount > 0 && <span className="text-sm text-muted">커스텀 {view.customCount}개</span>}
      </p>
      {progress && view.totalSteps > 0 && (
        <p className="mt-3 text-sm text-muted tabular-nums">
          제조 {view.completedSteps}/{view.totalSteps}단계
          {view.remainingDrinks > 0 && ` · 이어서 만들 음료 ${view.remainingDrinks}잔`}
        </p>
      )}
    </section>
  )
}
