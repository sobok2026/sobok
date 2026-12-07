import clsx from 'clsx'
import { useEffect, useId, useRef } from 'react'
import type { SessionController } from '../../experience/session'
import type { ActionView } from '../../game/player-api'
import { useHeldAction } from '../use-session'

export default function ActionButton({
  action,
  context,
  session,
  primary = false,
  compact = false,
  submit = false,
}: {
  action: ActionView
  context: string
  session: SessionController
  primary?: boolean
  compact?: boolean
  submit?: boolean
}) {
  const reasonId = useId()
  const element = useRef<HTMLButtonElement>(null)
  const latest = useRef(action)

  latest.current = action
  const owner = useRef<string | null>(null)

  const held = useHeldAction(session) === action.id
  useEffect(() => {
    if (!element.current || !action.shortcut) return

    return session.input.register({
      element: element.current,
      action: () => latest.current,
      context,
      shortcut: action.shortcut,
    })
  }, [session, action.id, action.shortcut, context])
  useEffect(
    () => () => {
      if (owner.current) session.input.release(owner.current)
    },
    [session, action.id, context],
  )

  const begin = (value: string) => {
    owner.current = value
    session.input.begin(action, context, value)
  }

  const stop = (value: string) => {
    if (owner.current !== value) return
    owner.current = null
    session.input.release(value)
  }

  return (
    <div className={clsx('min-w-0', !compact && 'grow basis-44')}>
      <button
        ref={element}
        type={submit ? 'submit' : 'button'}
        disabled={!!action.unavailable}
        aria-describedby={action.unavailable ? reasonId : undefined}
        aria-pressed={action.activation === 'sustain' ? held : undefined}
        data-held={held}
        data-danger={action.activation === 'hold'}
        data-primary={primary}
        className={clsx(
          'group/action relative flex min-h-11 min-w-11 touch-none items-center justify-center gap-2 overflow-hidden rounded-xl border border-control-line bg-control px-3 py-2 text-left text-lg font-medium text-ink select-none',
          'data-[primary=true]:border-brand data-[primary=true]:bg-brand data-[primary=true]:text-on-brand',
          'data-[danger=true]:border-danger/25 data-[danger=true]:bg-transparent data-[danger=true]:text-danger',
          'data-[held=true]:ring-2 data-[held=true]:ring-focus data-[held=true]:ring-offset-2',
          compact ? 'w-auto' : 'w-full',
        )}
        onClick={
          submit
            ? undefined
            : (event) => {
                if (action.activation !== 'press') {
                  event.preventDefault()
                  return
                }

                session.input.press(action, context)
              }
        }
        onContextMenu={(event) => {
          if (action.activation !== 'press') event.preventDefault()
        }}
        onPointerDown={(event) => {
          if (action.activation === 'press' || event.button !== 0 || owner.current) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          begin(`pointer:${event.pointerId}`)
        }}
        onPointerUp={(event) => stop(`pointer:${event.pointerId}`)}
        onPointerCancel={(event) => stop(`pointer:${event.pointerId}`)}
        onLostPointerCapture={(event) => stop(`pointer:${event.pointerId}`)}
        onBlur={() => {
          if (owner.current) stop(owner.current)
        }}
        onKeyDown={(event) => {
          if (action.activation === 'press' || !['Space', 'Enter'].includes(event.code)) return
          event.preventDefault()
          if (!event.repeat) begin(`key:${event.code}`)
        }}
        onKeyUp={(event) => {
          if (action.activation !== 'press') stop(`key:${event.code}`)
        }}
      >
        {action.shortcut && (
          <kbd className="shrink-0 rounded border border-current/30 px-1.5 py-0.5 text-sm">{action.shortcut}</kbd>
        )}
        <span>{action.activation === 'hold' ? `길게 눌러 ${action.label}` : action.label}</span>
        {action.activation === 'hold' && (
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-1 origin-left scale-x-0 bg-danger group-data-[held=true]/action:scale-x-100 group-data-[held=true]/action:transition-transform group-data-[held=true]/action:duration-800 group-data-[held=true]/action:ease-linear"
          />
        )}
      </button>
      {action.unavailable && (
        <p id={reasonId} className="mt-1 text-sm leading-relaxed text-muted">
          {action.unavailable}
        </p>
      )}
    </div>
  )
}
