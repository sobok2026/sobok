import clsx from 'clsx'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import DialogFrame from '../ui/DialogFrame'
import PlayHud from '../ui/hud/PlayHud'
import ShiftOverview from '../ui/management/ShiftOverview'
import WorkSettings from '../ui/management/WorkSettings'
import OrderSticker from '../ui/reference/OrderSticker'
import ReferenceReader from '../ui/reference/ReferenceReader'
import { useShell } from '../ui/use-session'
import { type CafeSession, createSession } from './create-session'
import { useCafeScene } from './use-cafe-scene'

const PosPanel = lazy(() => import('../features/service/PosPanel'))
const standalone = 'standalone' in navigator && navigator.standalone === true

export default function CafeApp() {
  const [bundle, setBundle] = useState<CafeSession | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    let owned: CafeSession | null = null
    queueMicrotask(() => {
      if (cancelled) return
      void createSession()
        .then((value) => {
          owned = value

          if (cancelled) value.dispose()
          else setBundle(value)
        })
        .catch(() => {
          if (!cancelled) setError('매장을 준비하지 못했어요. 새로고침해 다시 시작하세요.')
        })
    })

    return () => {
      cancelled = true
      owned?.dispose()
    }
  }, [])

  if (!bundle)
    return (
      <main className="grid h-dvh place-items-center bg-page text-base text-muted">
        <p role="status">{error || '매장 준비 중…'}</p>
      </main>
    )
  return <CafeGame bundle={bundle} />
}

function CafeGame({ bundle }: { bundle: CafeSession }) {
  const session = bundle.controller
  const shell = useShell(session)
  const host = useRef<HTMLDivElement>(null)
  const backup = useRef<HTMLInputElement>(null)
  const { scene, sceneReady, graphicsError } = useCafeScene(bundle.runtime, host, bundle.options)
  useEffect(() => session.attach(), [session])
  useEffect(() => {
    bundle.attachScene(scene.current)
    session.setEnvironment(sceneReady, graphicsError)
  }, [bundle, session, scene, sceneReady, graphicsError])

  const route = shell.state.dialogs.at(-1)
  const guideRoute = shell.state.dialogs.findLast((entry) => entry.kind === 'guide')
  const menuRoute = shell.state.dialogs.findLast((entry) => entry.kind === 'menu')
  const overviewOpen = shell.state.dialogs.some((entry) => entry.kind === 'overview')
  const canStart = shell.ready && shell.lock && !shell.graphicsError && shell.save.status !== 'importing'
  const label = route?.kind === 'label' ? bundle.references.orderLabel() : null
  const mainButton =
    'min-h-12 w-full rounded-xl bg-brand px-4 py-3 text-left text-lg font-semibold text-white disabled:opacity-45'
  const secondaryButton =
    'min-h-11 w-full rounded-xl border border-control-line bg-control px-4 py-3 text-left text-lg font-medium'

  return (
    <main
      className="relative h-dvh overflow-hidden standalone:h-app-view"
      data-standalone={standalone}
      data-touch-controls={shell.state.touch}
      data-mouse-mode={shell.state.mouseMode}
    >
      <div
        ref={host}
        className="absolute inset-0 [&_canvas]:block [&_canvas]:size-full [&_canvas]:touch-none [&_canvas]:outline-none"
        onContextMenu={(event) => {
          if (shell.state.touch) event.preventDefault()
        }}
      />
      <div
        aria-hidden="true"
        className={clsx(
          'pointer-events-none absolute inset-0',
          !shell.state.started
            ? 'bg-[linear-gradient(90deg,#f3f2ecf5,transparent_80%)] max-tablet:bg-surface/60'
            : 'bg-[linear-gradient(180deg,#18231b29,transparent_24%,transparent_75%,#18231b4d)]',
        )}
      />
      <div className="pointer-events-none absolute top-safe-top right-safe-right bottom-safe-bottom left-safe-left">
        <input
          ref={backup}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label="저장 백업 파일 불러오기"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void session.importBackup(file)
            event.target.value = ''
          }}
        />
        {!shell.state.started && (
          <section className="pointer-events-auto absolute inset-0 flex items-center overflow-y-auto">
            <div className="my-auto ml-[8%] w-80 max-w-[84%] py-6">
              <h1 className="mb-8 text-5xl font-medium tracking-tighter text-brand">
                소복다방<span className="mt-3 block text-base font-normal tracking-normal text-muted">카페 근무</span>
              </h1>
              {shell.hasSave && (
                <p className="mb-4 text-base text-muted">{shell.day}일차 · 저장한 매장에서 이어서 시작해요.</p>
              )}
              {shell.state.touch && (
                <p className="mb-5 text-base leading-relaxed text-muted">
                  왼손 스틱으로 이동하고 빈 화면을 밀어 둘러보세요.
                  <span className="mt-1 block text-body">가로로 돌리면 매장을 더 넓게 볼 수 있어요.</span>
                </p>
              )}
              <button
                data-start-game
                type="button"
                className={mainButton}
                disabled={!canStart}
                onClick={() => session.start()}
              >
                {startLabel(shell.ready, shell.hasSave)}
              </button>
              <div className="mt-3 flex justify-between gap-4">
                <button type="button" className="min-h-11 text-base text-brand" onClick={() => session.openGuide()}>
                  도움말
                </button>
                <details className="text-base text-muted">
                  <summary className="flex min-h-11 items-center">저장 관리</summary>
                  <div className="grid gap-2 py-2">
                    <button
                      type="button"
                      className="min-h-11 text-left"
                      disabled={!shell.lock}
                      onClick={() => backup.current?.click()}
                    >
                      백업 불러오기
                    </button>
                    {shell.hasSave && (
                      <button
                        type="button"
                        className="min-h-11 text-left text-danger"
                        onClick={() => session.openDialog({ kind: 'reset' })}
                      >
                        처음부터 시작
                      </button>
                    )}
                  </div>
                </details>
              </div>
              {shell.bootNotice && (
                <p role="status" className="mt-4 text-body text-muted">
                  {shell.bootNotice}
                </p>
              )}
            </div>
          </section>
        )}
        <PlayHud session={session} />
        {shell.state.started && shell.state.panel === 'pos' && (
          <div data-game-ui inert={!!route || undefined} className="pointer-events-auto">
            <Suspense
              fallback={
                <p role="status" className="absolute top-6 left-6 rounded-xl bg-surface p-5 text-base">
                  POS를 불러오는 중…
                </p>
              }
            >
              <PosBridge bundle={bundle} />
            </Suspense>
          </div>
        )}
        {route && (
          <DialogFrame
            title={dialogTitle(route.kind, shell.day)}
            routeKey={JSON.stringify(route)}
            onClose={session.closeDialog}
            wide={route.kind === 'guide' || route.kind === 'overview' || route.kind === 'label'}
          >
            {guideRoute && (
              <div hidden={route.kind !== 'guide'}>
                <ReferenceReader
                  key={JSON.stringify(guideRoute.target)}
                  api={bundle.references}
                  target={guideRoute.target}
                  session={session}
                />
              </div>
            )}
            {route.kind === 'label' &&
              (label ? (
                <OrderSticker sticker={label} />
              ) : (
                <p className="text-base text-muted">현재 읽을 음료 주문 라벨이 없어요.</p>
              ))}
            {overviewOpen && (
              <div hidden={route.kind !== 'overview'}>
                <ShiftOverview session={session} />
              </div>
            )}
            {route.kind === 'reset' && (
              <div className="grid gap-3">
                <p className="mb-2 text-base text-muted">지금까지의 매장 기록을 지우고 1일차부터 시작해요.</p>
                <button
                  type="button"
                  className="min-h-12 rounded-xl bg-danger px-4 py-3 text-left text-lg font-semibold text-white"
                  disabled={!canStart}
                  onClick={() => session.start(true)}
                >
                  기록 지우고 새로 시작
                </button>
                <button type="button" className={secondaryButton} onClick={session.exportBackup}>
                  현재 기록 백업
                </button>
                <button type="button" className={secondaryButton} onClick={session.closeDialog}>
                  취소
                </button>
              </div>
            )}
            {menuRoute && (
              <div hidden={route.kind !== 'menu'}>
                <div className="grid gap-4">
                  <button type="button" className={mainButton} onClick={session.resume} disabled={!canStart}>
                    계속하기 <kbd className="ml-2 text-sm">Esc</kbd>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={secondaryButton} onClick={session.overview}>
                      매장 현황
                    </button>
                    <button type="button" className={secondaryButton} onClick={() => session.openGuide()}>
                      도움말
                    </button>
                  </div>
                  <details open={menuRoute.section === 'settings'} className="border-t border-line pt-4">
                    <summary className="min-h-11 text-lg font-medium">설정</summary>
                    <WorkSettings
                      preferences={shell.preferences}
                      status={shell.soundStatus}
                      error={shell.preferenceError}
                      onChange={session.updatePreferences}
                      onPreview={session.previewSound}
                    />
                  </details>
                  <details
                    open={menuRoute.section === 'storage' || shell.save.status === 'failed'}
                    className="border-t border-line pt-4"
                  >
                    <summary className="min-h-11 text-lg font-medium">저장 관리</summary>
                    <div className="mt-2 grid gap-2">
                      <button type="button" className={secondaryButton} onClick={() => void session.persist()}>
                        지금 저장
                      </button>
                      <button type="button" className={secondaryButton} onClick={session.exportBackup}>
                        백업 내보내기
                      </button>
                      <button
                        type="button"
                        className={secondaryButton}
                        disabled={!shell.lock}
                        onClick={() => backup.current?.click()}
                      >
                        백업 불러오기
                      </button>
                      <p
                        role="status"
                        data-error={shell.save.status === 'failed'}
                        className="py-2 text-body text-muted data-[error=true]:text-danger"
                      >
                        {shell.save.text}
                      </p>
                      <button
                        type="button"
                        className="min-h-11 text-left text-base text-danger"
                        onClick={() => session.openDialog({ kind: 'reset' })}
                      >
                        처음부터 시작
                      </button>
                    </div>
                  </details>
                </div>
              </div>
            )}
          </DialogFrame>
        )}
        {!route && shell.state.started && shell.phase === 'summary' && (
          <DialogFrame title={`${shell.day}일차 결산`} wide>
            <ShiftOverview session={session} summary />
          </DialogFrame>
        )}
        {(!shell.lock || shell.graphicsError) && (
          <p
            role="alert"
            className="pointer-events-auto absolute right-4 bottom-4 left-4 z-30 mx-auto max-w-145 rounded-xl border border-danger/30 bg-surface p-5 text-base leading-relaxed text-danger shadow-toast"
          >
            {shell.graphicsError ||
              '다른 창에서 이 매장을 열고 있거나 저장 잠금을 사용할 수 없어요. 다른 창을 닫고 지원되는 브라우저에서 새로고침하세요.'}
          </p>
        )}
      </div>
    </main>
  )
}

function PosBridge({ bundle }: { bundle: CafeSession }) {
  const state = useSyncExternalStore(bundle.runtime.subscribe, bundle.runtime.getSnapshot)

  return (
    <PosPanel
      key={state.customer?.id ?? 'empty-pos'}
      state={state}
      act={bundle.controller.act}
      onClose={() => bundle.controller.closePanel()}
      onEscape={() => bundle.controller.closePanel(false)}
    />
  )
}

function dialogTitle(kind: 'menu' | 'guide' | 'label' | 'overview' | 'reset', day: number) {
  switch (kind) {
    case 'menu':
      return '일시정지'
    case 'guide':
      return '도움말과 제조법'
    case 'label':
      return '주문 라벨'
    case 'overview':
      return `${day}일차 매장 현황`
    case 'reset':
      return '처음부터 시작'
  }
}

function startLabel(ready: boolean, hasSave: boolean) {
  if (!ready) return '매장 준비 중…'
  return hasSave ? '이어서 하기 →' : '시작하기 →'
}
