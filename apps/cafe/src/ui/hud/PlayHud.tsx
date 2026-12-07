import clsx from 'clsx'
import { planHud } from '../../experience/hud-plan'
import type { SessionController } from '../../experience/session'
import type { PlayerView } from '../../game/player-api'
import { WorkHud } from '../controls/WorkControls'
import { useNotices, usePlayer, useShell } from '../use-session'
import WorkCard from '../workspaces/WorkCard'
import WorkspaceHost from '../workspaces/WorkspaceHost'
import MovementStick from './MovementStick'
import OrderContext from './OrderContext'

export default function PlayHud({ session }: { session: SessionController }) {
  const view = usePlayer(session)
  const shell = useShell(session)
  const notices = useNotices(session)

  if (!shell.state.started || view.phase === 'summary') return null
  const panel = shell.state.panel
  const covered = shell.state.dialogs.length > 0
  const work = view.work
  const plan = planHud(view, shell.state)
  const otherJobs = plan.otherJobs
  const activeIssueIds = new Set([work?.issue?.id, ...(view.workspace?.cards.map((card) => card.issue?.id) ?? [])])
  const notice = notices.findLast(
    (notice) =>
      !activeIssueIds.has(notice.id) &&
      (notice.kind === 'complete' ||
        (notice.context !== work?.id &&
          notice.context !== work?.label?.id &&
          notice.context !== view.workspace?.id &&
          !view.workspace?.cards.some((card) => card.id === notice.context || card.label?.id === notice.context) &&
          !view.workspace?.rows.some((row) => row.id === notice.context))),
  )

  return (
    <div data-game-ui inert={covered || undefined} className="pointer-events-none @container/hud absolute inset-0">
      {panel !== 'pos' && (
        <header
          className={clsx(
            'pointer-events-auto absolute top-3 right-3 z-10 flex items-center gap-3',
            'rounded-full border border-white/60 bg-surface/95 py-1 pr-1 pl-4 shadow-hud',
          )}
        >
          <time className="text-base font-semibold tabular-nums">{view.clock}</time>
          {view.phase === 'closing' && <span className="text-sm text-brand">마감 중</span>}
          <button
            data-game-menu
            type="button"
            aria-label="게임 메뉴"
            className="min-h-11 px-3 text-base"
            onClick={() => session.pause()}
          >
            <kbd className="mr-2 text-sm text-muted">Esc</kbd>메뉴
          </button>
        </header>
      )}
      {!panel && (
        <>
          {plan.orderOwner === 'rail' && (
            <aside
              aria-label="주문과 다음 할 일"
              className={clsx(
                'pointer-events-auto absolute top-3 left-3 z-6 w-88 max-w-[calc(100%-10rem)] rounded-2xl border border-white/60 bg-surface/95 p-4 shadow-hud',
                'touch:portrait:top-17 touch:portrait:max-w-[calc(100%-1.5rem)] touch:portrait:w-auto touch:portrait:right-3',
              )}
            >
              {view.order && <OrderContext view={view.order} session={session} progress={!work} />}
              {!work && (
                <p
                  className={clsx(
                    'text-lg leading-snug',
                    view.order && 'mt-3 border-t border-line pt-3',
                    view.objective.fault && 'text-danger',
                  )}
                >
                  <span className="mr-2 text-sm text-muted">다음</span>
                  {view.objective.place && <strong className="font-semibold">{view.objective.place} · </strong>}
                  {view.objective.reason ?? view.objective.task}
                </p>
              )}
            </aside>
          )}
          {shell.state.touch && <MovementStick onMove={session.moveTouch} />}
          {!work && (
            <>
              <div
                aria-hidden="true"
                className={clsx(
                  'fixed top-[50dvh] left-1/2 size-1.5 -translate-1/2',
                  'rounded-full border border-ink/50 bg-white/70',
                  'standalone:top-[calc(var(--spacing-app-view)/2)]',
                )}
              />
              {(view.prompt || shell.state.staffOnly) && (
                <div
                  className={clsx(
                    'pointer-events-auto absolute top-1/2 left-1/2 z-6 max-w-[calc(100%-2rem)] -translate-x-1/2 translate-y-7 rounded-2xl border border-white/60 bg-surface/95 shadow-hud',
                    'touch:top-auto touch:right-3 touch:bottom-6 touch:left-auto touch:w-44 touch:max-w-[calc(100%-11.5rem)] touch:translate-none',
                  )}
                >
                  <Prompt prompt={view.prompt} staffOnly={shell.state.staffOnly} session={session} />
                </div>
              )}
              {shell.state.guideSide && view.objective.place && (
                <div
                  data-side={shell.state.guideSide}
                  className={clsx(
                    'absolute top-1/2 z-6 flex items-center gap-2',
                    'rounded-full bg-surface/95 px-4 py-3 text-base font-semibold shadow-hud',
                    'data-[side=left]:left-3 data-[side=right]:right-3',
                  )}
                >
                  <span aria-hidden="true">{shell.state.guideSide === 'left' ? '←' : '→'}</span>
                  {view.objective.place}
                </div>
              )}
            </>
          )}
          {work && (
            <WorkHud>
              {view.order && (
                <div className="mb-4 shrink-0 border-b border-line pb-3">
                  <OrderContext view={view.order} session={session} />
                </div>
              )}
              <div className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
                <WorkCard view={work} session={session} />
              </div>
            </WorkHud>
          )}
          {otherJobs.length > 0 && (
            <aside
              aria-label="다른 장비 작업"
              className={clsx(
                'pointer-events-auto absolute top-20 z-6 w-60 max-w-[calc(100%-2rem)] rounded-xl bg-surface/95 p-3 text-sm shadow-hud',
                work ? 'left-3' : 'right-3',
                'touch:portrait:top-auto touch:portrait:bottom-3 touch:portrait:right-3 touch:portrait:w-[calc(100%-12rem)]',
              )}
            >
              {otherJobs.map((job) => (
                <p key={job.id} className="mb-2 last:mb-0 touch:portrait:not-first:hidden">
                  <strong className="font-semibold">{job.title}</strong>
                  <span className="ml-2 tabular-nums">{job.remaining}</span>
                  {job.ready && <span className="mt-1 block text-brand">{job.next}</span>}
                </p>
              ))}
              <button
                type="button"
                className="min-h-11 w-full text-left text-base text-brand"
                onClick={session.overview}
              >
                전체 작업 보기
              </button>
            </aside>
          )}
        </>
      )}
      {view.workspace && <WorkspaceHost key={view.workspace.id} view={view.workspace} session={session} />}
      {notice && (
        <div
          role="status"
          className={clsx(
            'pointer-events-auto absolute bottom-4 left-1/2 z-15 flex max-w-[min(38rem,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 rounded-xl border bg-surface px-4 py-3 text-base shadow-toast',
            'touch:top-17 touch:bottom-auto',
            notice.kind === 'error' ? 'border-danger/30 text-danger' : 'border-brand/30 text-brand',
          )}
        >
          <p>{notice.text}</p>
          <button
            type="button"
            aria-label="알림 닫기"
            className="grid size-11 shrink-0 place-items-center text-xl"
            onClick={() => session.dismissNotice(notice.id)}
          >
            ×
          </button>
        </div>
      )}
      {shell.save.status === 'failed' && (
        <button
          type="button"
          className={clsx(
            'pointer-events-auto absolute top-17 right-3 z-16 max-w-70',
            'rounded-xl border border-danger/30 bg-surface p-4 text-base text-danger shadow-toast',
          )}
          onClick={() => session.pause('storage')}
        >
          자동 저장 실패 · 저장 관리 열기
        </button>
      )}
    </div>
  )
}

function Prompt({
  prompt,
  staffOnly,
  session,
}: {
  prompt: PlayerView['prompt']
  staffOnly: boolean
  session: SessionController
}) {
  if (staffOnly)
    return (
      <p className="p-4 text-base">
        직원 통로에서 이용하세요.<span className="mt-1 block text-sm text-muted">POS 옆 출입구</span>
      </p>
    )
  if (!prompt) return null
  if (!prompt.verb)
    return (
      <p className="p-4 text-base">
        <strong>{prompt.name}</strong>
        <span className="ml-2 text-muted">{prompt.object}</span>
      </p>
    )

  return (
    <button
      type="button"
      className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 p-4 text-lg font-semibold"
      onClick={() => session.openPanel(prompt.station)}
    >
      <kbd className="rounded-full bg-brand px-2.5 py-1 text-sm text-white">E</kbd>
      {prompt.verb}
      <span className="text-base font-normal text-muted">{prompt.object}</span>
    </button>
  )
}
