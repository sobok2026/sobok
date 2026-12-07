import clsx from 'clsx'
import type { ComponentProps, ReactNode } from 'react'

export function WorkHud({ children, ...props }: Omit<ComponentProps<'section'>, 'className'>) {
  return (
    <section
      {...props}
      className={clsx(
        'pointer-events-auto absolute bottom-8 left-1/2 z-6 flex w-140 max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col',
        'max-h-[calc(100%-7rem)] overflow-hidden rounded-panel border border-white/70 bg-surface/97 px-6 py-5 shadow-hud',
        'compact:bottom-4 compact:px-5 compact:py-4',
        'touch:right-3 touch:bottom-3 touch:left-auto touch:w-88 touch:max-w-[calc(100%-12rem)] touch:translate-x-0 touch:px-4 touch:py-3 touch:max-h-[calc(100%-5rem)]',
        'touch:portrait:bottom-48 touch:portrait:left-3 touch:portrait:w-auto touch:portrait:max-w-none touch:portrait:max-h-[calc(100%-17rem)]',
      )}
    >
      {children}
    </section>
  )
}

export function WorkHeader({ title, value }: { title: ReactNode; value?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4 compact:mb-2">
      <h2 className="text-lg leading-snug font-semibold tracking-tight">{title}</h2>
      {value !== undefined && <p className="shrink-0 text-lg font-semibold tabular-nums">{value}</p>}
    </div>
  )
}

export function WorkNote({ children }: { children: ReactNode }) {
  return <p className="-mt-1 mb-3 text-body text-muted compact:mb-2">{children}</p>
}

export function WorkBlocker({ reason, fix, fault = false }: { reason: string; fix: string; fault?: boolean }) {
  return (
    <div
      className={clsx('mb-3 rounded-xl bg-control px-4 py-3 text-body compact:mb-2', 'data-[fault=true]:bg-danger/8')}
      data-fault={fault}
      role="status"
    >
      <strong className="block font-semibold data-[fault=true]:text-danger" data-fault={fault}>
        {reason}
      </strong>
      <span className="text-ink/80">{fix}</span>
    </div>
  )
}

export type GaugeTick = { at: number; label: string | null; minor?: boolean }

/** Reading the vessel's real marks is the player's job, so the gauge must not reveal the recipe target. */

export function WorkGauge({
  label,
  fill,
  ticks,
  startFill,
  overview = false,
  minimum = 0,
  edgeLabels = ['바닥', '테두리'],
}: {
  label: string
  fill: number
  ticks: GaugeTick[]
  startFill?: number
  overview?: boolean
  minimum?: number
  edgeLabels?: [string, string]
}) {
  const position = (value: number) => ((value - minimum) / (1 - minimum)) * 100
  const level = Math.min(100, Math.max(0, position(fill)))
  const start = startFill !== undefined && startFill > minimum && startFill < 1 ? position(startFill) : null
  const reading = (
    <meter className="sr-only" min={0} max={100} value={Math.min(1, Math.max(0, fill)) * 100} aria-label={label}>
      바닥에서 테두리까지 중 {Math.round(fill * 1000) / 10}% 높이
    </meter>
  )

  if (overview) {
    return (
      <div className="mb-5 flex items-center gap-3 compact:mb-4">
        <span className="shrink-0 text-sm text-muted">{label}</span>
        {reading}
        <div className="relative h-1.5 grow rounded bg-control" aria-hidden="true">
          <span className="absolute inset-y-0 left-0 rounded bg-brand/55" style={{ width: `${level}%` }} />
          {start !== null && (
            <span
              className="absolute -inset-y-0.5 -translate-x-1/2 border-l-2 border-dashed border-ink/70"
              style={{ left: `${start}%` }}
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="mb-4 compact:mb-3">
      <div className="mb-1 flex items-center justify-between gap-3 text-sm text-muted">
        <span>{label}</span>
        {start !== null && (
          <span className="flex items-center gap-1.5">
            <i className="h-3 border-l-2 border-dashed border-ink/70" aria-hidden="true" />
            시작 수위
          </span>
        )}
      </div>
      {reading}
      <div className={clsx('relative', ticks.length ? 'pt-6' : 'pt-1')} aria-hidden="true">
        <div
          className={clsx(
            'relative h-4 overflow-hidden rounded bg-control',
            'shadow-[inset_0_0_0_1px_var(--color-control-line)]',
          )}
        >
          <i className="absolute inset-y-0 left-0 bg-brand/55" style={{ width: `${level}%` }} />
        </div>
        {ticks
          .filter((tick) => tick.at >= minimum && tick.at <= 1)
          .map((tick) => (
            <span
              key={`${tick.label}:${tick.at}`}
              className={clsx(
                'absolute top-5 bottom-0 w-0.5 -translate-x-1/2 bg-ink/75',
                'data-[minor=true]:top-7 data-[minor=true]:w-px data-[minor=true]:bg-ink/50',
              )}
              style={{ left: `${position(tick.at)}%` }}
              data-minor={!!tick.minor}
            >
              {tick.label && (
                <span
                  className={clsx(
                    'absolute bottom-full left-1/2 -translate-x-1/2 text-sm leading-5 text-muted tabular-nums',
                    'data-[at-start=true]:left-0 data-[at-start=true]:translate-x-0',
                    'data-[at-end=true]:-translate-x-full',
                  )}
                  data-at-start={tick.at === minimum}
                  data-at-end={tick.at === 1}
                >
                  {tick.label}
                </span>
              )}
            </span>
          ))}
        {start !== null && (
          <span
            className={clsx(
              'absolute -bottom-1 -translate-x-1/2 border-l-2 border-dashed border-ink/70',
              ticks.length ? 'top-5' : 'top-0',
            )}
            style={{ left: `${start}%` }}
          />
        )}
        {fill >= minimum && (
          <span
            className={clsx(
              'absolute -bottom-1 w-0.5 -translate-x-1/2 bg-brand',
              'after:absolute after:-top-0.5 after:left-1/2 after:size-1.5 after:-translate-x-1/2',
              'after:rounded-full after:bg-brand',
              ticks.length ? 'top-5' : 'top-0',
            )}
            style={{ left: `${level}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex justify-between text-sm text-muted" aria-hidden="true">
        <span>{edgeLabels[0]}</span>
        <span>{edgeLabels[1]}</span>
      </div>
    </div>
  )
}

export function WorkMeter({ label, ratio, valueText }: { label: string; ratio: number; valueText: string }) {
  return (
    <div className="group/meter mb-4 compact:mb-3" data-reached={ratio >= 1}>
      <div
        className="relative h-2.5 overflow-hidden rounded bg-control"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(1, ratio) * 100)}
        aria-valuetext={valueText}
      >
        <i
          className={clsx(
            'absolute inset-y-0 left-0 bg-brand/65 transition-[width] duration-90 ease-linear',
            'group-data-[reached=true]/meter:bg-success',
            'motion-reduce:transition-none',
          )}
          style={{ width: `${Math.min(100, ratio * 100)}%` }}
        />
      </div>
    </div>
  )
}
