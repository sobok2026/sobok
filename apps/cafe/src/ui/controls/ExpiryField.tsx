import { useId, useState } from 'react'
import type { SessionController } from '../../experience/session'
import { actionView, type LabelView } from '../../game/player-api'
import { useNotices } from '../use-session'
import ActionButton from './ActionButton'
import ChoiceGroup from './ChoiceGroup'

function initialDate(time: number) {
  const date = new Date(time * 1000)

  return {
    month: String(date.getUTCMonth() + 1),
    day: String(date.getUTCDate()),
    hour: String(date.getUTCHours()).padStart(2, '0'),
    minute: String(date.getUTCMinutes()).padStart(2, '0'),
  }
}

export default function ExpiryField({ view, session }: { view: LabelView; session: SessionController }) {
  const id = useId()
  const [draft, setDraft] = useState(() => initialDate(view.startedAt))

  const start = new Date(view.startedAt * 1000)
  const month = Number(draft.month),
    day = Number(draft.day),
    hour = Number(draft.hour),
    minute = Number(draft.minute)
  const year = start.getUTCFullYear() + (month < start.getUTCMonth() + 1 ? 1 : 0)
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const validDate = !!draft.month && !!draft.day && month >= 1 && month <= 12 && day >= 1 && day <= days
  const validTime =
    view.format === 'date' ||
    (!!draft.hour &&
      !!draft.minute &&
      hour >= 0 &&
      hour <= 24 &&
      minute >= 0 &&
      minute <= 59 &&
      (hour !== 24 || minute === 0))
  const valid = validDate && validTime
  const until = Date.UTC(year, month - 1, day) / 1000 + (view.format === 'date' ? 86400 : hour * 3600 + minute * 60)
  const attach = actionView({ type: 'label-batch', id: view.id, station: view.station, until }, '라벨 붙이기', {
    shortcut: 'F',
    unavailable: valid ? null : '월·일과 시각을 올바른 형식으로 입력하세요.',
  })
  const error = useNotices(session).findLast((notice) => notice.kind === 'error' && notice.context === view.id)

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) session.input.press(attach, view.id)
      }}
    >
      {view.storageChoices && <ChoiceGroup choices={[view.storageChoices]} context={view.id} session={session} />}
      <section className="rounded-xl border border-label-line bg-label p-4" aria-label="기한 라벨">
        <h3 className="mb-3 text-lg font-semibold">{view.name}</h3>
        <p className="mb-3 text-base">
          {view.startedLabel} · {view.startedText}
        </p>
        <fieldset aria-describedby={error ? `${id}-error` : undefined}>
          <legend className="mb-2 text-base font-semibold">사용 기한</legend>
          <div className="flex flex-wrap items-end gap-2">
            {(['month', 'day', ...(view.format === 'time' ? (['hour', 'minute'] as const) : [])] as const).map(
              (field) => (
                <label key={field} className="grid gap-1 text-sm text-muted">
                  <span>{{ month: '월', day: '일', hour: '시', minute: '분' }[field]}</span>
                  <input
                    aria-invalid={!!error || !valid}
                    inputMode="numeric"
                    autoComplete="off"
                    value={draft[field]}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => {
                      const value = event.target.value.replace(/\D/g, '').slice(-2)
                      setDraft((previous) => ({ ...previous, [field]: value }))
                      session.clearAssessment(view.id)
                    }}
                    className="min-h-11 w-15 rounded-lg border border-label-line bg-white px-2 text-center text-lg font-semibold text-ink tabular-nums"
                  />
                </label>
              ),
            )}
          </div>
        </fieldset>
      </section>
      {view.inputsUntil && (
        <p className="text-body text-muted">
          넣은 원재료 중 가장 이른 기한 · <strong className="font-medium text-ink">{view.inputsUntil}</strong>
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="status" className="rounded-xl bg-danger/8 p-3 text-base text-danger">
          {error.text}
        </p>
      )}
      <ActionButton action={attach} context={view.id} session={session} primary submit />
      <button
        type="button"
        className="min-h-11 text-left text-base font-medium text-brand underline underline-offset-4"
        onClick={() => session.openGuide({ kind: 'storage', batchId: view.id })}
      >
        기한표·보관 기준 보기
      </button>
    </form>
  )
}
