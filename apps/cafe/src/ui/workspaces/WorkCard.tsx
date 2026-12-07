import type { SessionController } from '../../experience/session'
import type { WorkCardView } from '../../game/player-api'
import ActionButton from '../controls/ActionButton'
import ChoiceGroup from '../controls/ChoiceGroup'
import ExpiryField from '../controls/ExpiryField'
import { WorkGauge, WorkMeter } from '../controls/WorkControls'
import { useNotices } from '../use-session'

export default function WorkCard({ view, session }: { view: WorkCardView; session: SessionController }) {
  const error = useNotices(session).findLast((notice) => notice.context === view.id && notice.kind === 'error')

  return (
    <section className="grid gap-4" aria-label={view.title}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h2 data-work-heading tabIndex={-1} className="min-w-0 text-lg leading-snug font-semibold">
          {view.title}
        </h2>
        {view.reading && <p className="text-lg font-semibold tabular-nums">{view.reading}</p>}
      </header>
      {view.note && <p className="text-body leading-relaxed text-muted">{view.note}</p>}
      {view.issue && (
        <div
          role="status"
          data-fault={view.issue.fault}
          className="rounded-xl bg-control p-4 text-base data-[fault=true]:bg-danger/8 data-[fault=true]:text-danger"
        >
          <strong className="block font-semibold">{view.issue.reason}</strong>
          <p className="mt-1">{view.issue.fix}</p>
        </div>
      )}
      {!view.issue && error && (
        <p role="status" className="rounded-xl bg-danger/8 p-4 text-base text-danger">
          {error.text}
        </p>
      )}
      {view.choices.length > 0 && <ChoiceGroup choices={view.choices} context={view.id} session={session} />}
      {view.gauges.map((gauge, index) => (
        <WorkGauge key={`${gauge.label}:${index}`} {...gauge} />
      ))}
      {view.progress && (
        <WorkMeter label={view.progress.label} ratio={view.progress.ratio} valueText={view.progress.value} />
      )}
      {view.label && <ExpiryField key={view.label.id} view={view.label} session={session} />}
      {view.primary && <ActionButton action={view.primary} context={view.id} session={session} primary />}
      {view.secondary.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {view.secondary.map((action) => (
            <ActionButton key={action.id} action={action} context={view.id} session={session} compact />
          ))}
        </div>
      )}
      {!view.label && (
        <button
          type="button"
          className="min-h-11 text-left text-base font-medium text-brand underline underline-offset-4"
          onClick={() => session.openGuide(view.reference)}
        >
          제조법·업무 안내 보기
        </button>
      )}
    </section>
  )
}
