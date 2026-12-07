import clsx from 'clsx'
import { useEffect, useId, useRef } from 'react'
import type { SessionController } from '../../experience/session'
import type { ChoiceView } from '../../game/player-api'

export default function ChoiceGroup({
  choices,
  session,
  context,
}: {
  choices: ChoiceView[]
  session: SessionController
  context: string
}) {
  const id = useId()

  let index = 0

  return (
    <div className="grid gap-4">
      {choices.map((choice) => (
        <fieldset key={choice.id} disabled={choice.locked} className="min-w-0">
          <legend className="mb-2 text-base font-semibold">{choice.label}</legend>
          <div className="flex flex-wrap gap-2">
            {choice.options.map((option) => (
              <ChoiceOption
                key={option.value}
                option={option}
                choice={choice}
                group={`${id}-${choice.id}`}
                shortcut={++index}
                session={session}
                context={context}
              />
            ))}
          </div>
          {choice.locked && <p className="mt-2 text-sm text-muted">진행 중에는 설정을 바꿀 수 없어요.</p>}
        </fieldset>
      ))}
    </div>
  )
}

function ChoiceOption({
  option,
  choice,
  group,
  shortcut,
  session,
  context,
}: {
  option: ChoiceView['options'][number]
  choice: ChoiceView
  group: string
  shortcut: number
  session: SessionController
  context: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(option.action)

  latest.current = {
    ...option.action,
    unavailable: choice.locked ? '진행 중에는 설정을 바꿀 수 없어요.' : option.action.unavailable,
  }
  useEffect(() => {
    if (!input.current || shortcut > 9) return

    return session.input.register({
      element: input.current,
      action: () => latest.current,
      context,
      shortcut: String(shortcut),
    })
  }, [session, option.action.id, context, shortcut])

  return (
    <label className="relative min-w-0 cursor-pointer">
      <input
        ref={input}
        className="peer sr-only"
        type="radio"
        name={group}
        value={option.value}
        checked={choice.selected === option.value}
        disabled={choice.locked || !!option.action.unavailable}
        onChange={() => session.input.press(option.action, context)}
      />
      <span
        className={clsx(
          'flex min-h-11 min-w-11 items-center gap-2 rounded-xl border border-control-line bg-control px-3 py-2 text-lg',
          'peer-checked:border-brand peer-checked:bg-brand/10 peer-checked:font-semibold peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-focus peer-disabled:opacity-50',
        )}
      >
        {shortcut <= 9 && <kbd className="text-sm text-muted">{shortcut}</kbd>}
        {option.label}
      </span>
    </label>
  )
}
