import { type ScenePort, SessionController } from '../experience/session'
import { initialState } from '../game/initial-state'
import { GameRuntime } from '../game/runtime'
import { createPlayerApi } from '../game/views/create-player-api'
import { createReferenceApi } from '../game/views/project-reference'
import { workLoop } from '../game/views/sound-cues'
import { createWorkSounds } from '../platform/audio/work-sounds'
import {
  exportGame,
  flushGameWrites,
  importGame,
  loadGame,
  loadPreferences,
  saveGame,
  savePreferences,
} from '../platform/storage'
import { acquireWriterLock } from '../platform/writer-lock'
import type { CafeScene, SceneOptions } from '../world/scene'

export async function createSession() {
  const lock = await acquireWriterLock()
  const preferences = await loadPreferences()
  const loaded = lock.owned
    ? await loadGame()
        .then((result) => ({ state: result.state, notice: result.recovered ? '이전 정상 저장본으로 복구했어요.' : '' }))
        .catch(() => ({
          state: null,
          notice: '저장 기록을 읽지 못했어요. 새 근무를 시작하거나 현재 형식의 백업을 불러오세요.',
        }))
    : { state: null, notice: '' }
  const runtime = new GameRuntime(loaded.state ?? initialState())
  let disposed = false
  let scene: CafeScene | null = null
  let session: SessionController | null = null
  const sounds = createWorkSounds((status) => session?.setSoundStatus(status))
  sounds.configure(preferences)
  const player = createPlayerApi(runtime, (cue) => {
    if (cue) sounds.play(cue)
  })
  const scenePort: ScenePort = {
    lock: () => scene?.lock(),
    unlock: () => scene?.unlock(),
    work: () => scene?.unlockForCraft(),
    move: (x, y, running) => scene?.moveTouch(x, y, running),
    reset: () => scene?.reset(runtime.getSnapshot().position),
  }
  const capture = () => ({ ...runtime.getSnapshot(), position: scene?.capture() ?? runtime.getSnapshot().position })
  session = new SessionController(
    player,
    {
      scene: scenePort,
      persist: () => saveGame(capture()),
      export: () => exportGame(capture()),
      import: async (file) => {
        const state = await importGame(file)
        if (disposed) throw new DOMException('Session closed', 'AbortError')
        await saveGame(state)
        if (!disposed) runtime.replace(state)
      },
      configure: (preferences) => sounds.configure(preferences),
      savePreferences,
      unlockSound: () => void sounds.unlock(),
      stopSound: () => sounds.stop(),
      updateSound: (running) =>
        sounds.setLoop(
          running
            ? workLoop(
                runtime.getSnapshot(),
                runtime.getActiveInput(),
                scene?.capture() ?? runtime.getSnapshot().position,
              )
            : null,
        ),
      previewSound: () => void sounds.preview(),
    },
    { preferences, hasSave: !!loaded.state, notice: loaded.notice, hasLock: lock.owned },
  )
  const controller = session
  const options: SceneOptions = {
    getState: runtime.getSnapshot,
    canMove: () => controller.canMove,
    isRunning: () => controller.running,
    mouseSensitivity: () => controller.getShell().preferences.mouseSensitivity,
    touchControls: () => controller.session.touch,
    onTarget: controller.setTarget,
    onGuideSide: controller.setDirection,
    onInteract: controller.openPanel,
    onUseStart: controller.use,
    onUseEnd: controller.endUse,
    onTool: controller.tool,
    onConfirm: controller.confirm,
    activeStation: player.activeStation,
    guideStation: () => controller.getPlayer().objective.station,
    onMouseMode: controller.setMouseMode,
    onUnlock: controller.onUnlock,
    onError: (message) => controller.setEnvironment(false, message),
  }

  return {
    runtime,
    controller,
    references: createReferenceApi(runtime.getSnapshot),
    options,
    attachScene: (value: CafeScene | null) => {
      scene = value
    },
    dispose: () => {
      disposed = true
      controller.dispose()
      sounds.dispose()
      void flushGameWrites().finally(lock.release)
    },
  }
}

export type CafeSession = Awaited<ReturnType<typeof createSession>>
