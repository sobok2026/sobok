import clsx from 'clsx'
import { type ReactNode, useEffect, useEffectEvent, useId, useLayoutEffect, useRef } from 'react'

export default function DialogFrame({
  title,
  children,
  onClose,
  wide = false,
  routeKey = title,
}: {
  title: string
  children: ReactNode
  onClose?: () => void
  wide?: boolean
  routeKey?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>())
  const id = useId()
  const close = useEffectEvent(() => onClose?.())
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    const previous = document.activeElement
    node.showModal()
    heading.current?.focus({ preventScroll: true })

    return () => {
      node.close()
      queueMicrotask(() => {
        const target =
          previous instanceof HTMLElement && previous.isConnected && previous.checkVisibility()
            ? previous
            : document.querySelector<HTMLElement>('[data-work-heading], [data-game-menu], [data-start-game]')
        target?.focus({ preventScroll: true })
      })
    }
  }, [])
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    if (scroller.current) scroller.current.scrollTop = positions.current.get(routeKey) ?? 0
  }, [routeKey])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className={clsx(
        'pointer-events-auto m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-hidden rounded-2xl border-0 bg-surface p-0 text-ink shadow-dialog',
        'backdrop:bg-ink/40 backdrop:backdrop-blur-sm',
        wide ? 'max-w-180' : 'max-w-112',
      )}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col p-5 tablet:p-7">
        <header className="mb-5 flex shrink-0 items-start justify-between gap-4">
          <h2 ref={heading} id={id} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              aria-label={`${title} 닫기`}
              className="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-2xl text-muted hover:bg-control"
              onClick={onClose}
            >
              ×
            </button>
          )}
        </header>
        <div
          ref={scroller}
          onScroll={(event) => positions.current.set(routeKey, event.currentTarget.scrollTop)}
          className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
        >
          {children}
        </div>
      </div>
    </dialog>
  )
}
