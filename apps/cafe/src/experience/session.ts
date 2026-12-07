import type {
  Action,
  ActionView,
  GameEvent,
  PlayerApi,
  PlayerResult,
  PlayerView,
  ReferenceTarget,
  StationId,
} from '../game/player-api'
import type { SoundStatus } from '../platform/audio/work-sounds'
import type { Preferences } from '../platform/preferences'
import { feedbackText } from './copy/feedback'
import { InputRouter, isEditing } from './input-router'
import {
  type DialogRoute,
  initialSession,
  type SessionEvent,
  type SessionState,
  sessionReducer,
} from './session-reducer'

export type ScenePort = {
  lock: () => void
  unlock: () => void
  work: () => void
  move: (sideways: number, forward: number, running: boolean) => void
  reset: () => void
}

export type SessionPorts = {
  scene: ScenePort
  persist: () => Promise<void>
  export: () => void
  import: (file: File) => Promise<void>
  configure: (preferences: Preferences) => void
  savePreferences: (preferences: Preferences) => Promise<void>
  unlockSound: () => void
  stopSound: () => void
  updateSound: (running: boolean) => void
  previewSound: () => void
}

export type NoticeView = { id: string; text: string; kind: 'error' | 'complete'; context: string | null }

export type ShellView = {
  state: SessionState
  ready: boolean
  lock: boolean
  graphicsError: string
  hasSave: boolean
  bootNotice: string
  day: number
  phase: PlayerView['phase']
  preferences: Preferences
  preferenceError: boolean
  soundStatus: SoundStatus
  save: { status: 'idle' | 'saving' | 'saved' | 'failed' | 'importing'; text: string }
}

export type SessionSnapshot = {
  shell: ShellView
  player: PlayerView
  notices: readonly NoticeView[]
  heldAction: string | null
}

export class SessionController {
  readonly input: InputRouter
  private listeners = new Set<() => void>()
  private state: SessionState
  private shell: ShellView
  private snapshot: SessionSnapshot
  private notices: NoticeView[] = []
  private seenEvents = new Set<string>()
  private lastTime: number | null = null
  private syncing = false
  private transitionDepth = 0
  private disposed = false
  private saveRequest = 0
  private preferenceRequest = 0
  readonly player: PlayerApi
  private ports: SessionPorts

  constructor(
    player: PlayerApi,
    ports: SessionPorts,
    options: { preferences: Preferences; hasSave: boolean; notice: string; hasLock: boolean },
  ) {
    this.player = player
    this.ports = ports
    this.state = initialSession(window.matchMedia('(pointer: coarse)').matches)
    const view = player.read({ target: null, panel: null, detailed: false })
    this.shell = {
      state: this.state,
      ready: false,
      lock: options.hasLock,
      graphicsError: '',
      hasSave: options.hasSave,
      bootNotice: options.notice,
      day: view.day,
      phase: view.phase,
      preferences: options.preferences,
      preferenceError: false,
      soundStatus: 'off',
      save: { status: 'idle', text: '이 기기에 자동 저장' },
    }
    this.snapshot = { shell: this.shell, player: view, notices: [], heldAction: null }
    this.input = new InputRouter({
      canAct: () => this.canAct(),
      execute: (action, context) => this.execute(action, context),
      stop: () => this.stopUse(),
      changed: () => this.publish(),
      navigationKey: (event) => this.navigationKey(event),
    })
  }

  getSnapshot = () => this.snapshot
  getShell = () => this.snapshot.shell
  getPlayer = () => this.snapshot.player

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  get session() {
    return this.state
  }

  get running() {
    return (
      this.state.started &&
      this.state.dialogs.length === 0 &&
      this.state.active &&
      this.shell.save.status !== 'importing' &&
      this.shell.lock &&
      this.shell.ready &&
      !this.shell.graphicsError &&
      this.snapshot.player.phase !== 'summary'
    )
  }

  get canMove() {
    return this.running && this.state.panel === null
  }

  private canAct() {
    return this.running
  }

  private dispatch(event: SessionEvent) {
    const next = sessionReducer(this.state, event)
    if (next === this.state) return
    this.state = next
    this.publish()
  }

  private transition(update: () => void) {
    this.transitionDepth++

    try {
      update()
    } finally {
      this.transitionDepth--
      if (this.transitionDepth === 0) this.publish()
    }
  }

  private publish() {
    if (this.syncing || this.disposed) return
    this.syncing = true

    try {
      const detailed = this.state.dialogs.at(-1)?.kind === 'overview' || this.snapshot.player.phase === 'summary'
      const player = this.player.read({
        target: this.state.target,
        panel: this.state.panel,
        detailed,
        focus: this.state.focus,
      })
      if (this.shell.state !== this.state || this.shell.day !== player.day || this.shell.phase !== player.phase)
        this.shell = { ...this.shell, state: this.state, day: player.day, phase: player.phase }
      const contexts = new Set(['world'])
      if (this.state.panel) contexts.add(this.state.panel)

      if (player.work) {
        contexts.add(player.work.id)
        if (player.work.label) contexts.add(player.work.label.id)
      }

      for (const card of player.workspace?.cards ?? []) {
        contexts.add(card.id)
        if (card.label) contexts.add(card.label.id)
      }

      for (const row of player.workspace?.rows ?? []) {
        contexts.add(row.id)
        if (row.label) contexts.add(row.label.id)
      }

      this.input?.invalidate(contexts)
      this.snapshot = {
        shell: this.shell,
        player,
        notices: this.notices,
        heldAction: this.input?.activeActionId ?? null,
      }
      if (this.transitionDepth === 0) {
        for (const listener of this.listeners) listener()
      }
    } finally {
      this.syncing = false
    }
  }

  setEnvironment(ready: boolean, error: string) {
    if (this.shell.ready === ready && this.shell.graphicsError === error) return
    this.shell = { ...this.shell, ready, graphicsError: error }
    if (error) this.pause()
    this.publish()
  }

  setSoundStatus(status: SoundStatus) {
    this.shell = { ...this.shell, soundStatus: status }
    this.publish()
  }

  setTarget = (station: StationId | null, staffOnly: boolean) => {
    if (this.state.panel || this.state.dialogs.length || !this.state.active) return
    if (this.state.target !== station && !this.state.panel) this.input.cancel()
    this.dispatch({ type: 'target', station, staffOnly })
  }

  setDirection = (side: SessionState['guideSide']) => this.dispatch({ type: 'direction', side })
  setMouseMode = (mode: SessionState['mouseMode']) => this.dispatch({ type: 'mouse', mode })
  setTouch = (value: boolean) => this.dispatch({ type: 'touch', value })

  advance(now = performance.now()) {
    const previous = this.lastTime
    this.lastTime = now
    if (previous === null || !this.running) return
    const seconds = Math.max(0, (now - previous) / 1000)
    if (!seconds) return
    this.transition(() => {
      this.collect(this.player.advance(seconds), null)
      if (this.input.sustaining && !this.player.isUsing()) this.input.cancel()
      this.ports.updateSound(true)
    })
  }

  stopUse = () => {
    this.advance()
    this.player.stop()
    this.ports.updateSound(this.running)
    this.publish()
  }

  openPanel = (station: StationId) => {
    if (!this.canAct()) return
    this.input.cancel()
    this.stopUse()
    const interaction = this.player.interaction(station)
    if (!interaction) return

    if (interaction === 'work') {
      this.ports.scene.work()
      return
    }

    if (interaction !== 'panel') {
      this.act(interaction)
      return
    }

    this.dispatch({ type: 'panel', station })
    this.ports.scene.unlock()
  }

  closePanel = (lock = true) => {
    this.input.cancel()
    this.stopUse()
    this.dispatch({ type: 'panel', station: null })
    if (lock) this.ports.scene.lock()
  }

  openDialog(route: DialogRoute) {
    this.input.cancel()
    this.stopUse()
    this.ports.stopSound()
    this.dispatch({ type: 'dialog', route })
    this.ports.scene.unlock()
    void this.persist()
  }

  openGuide = (target?: ReferenceTarget) =>
    this.openDialog({
      kind: 'guide',
      target:
        target ??
        this.snapshot.player.work?.reference ??
        this.snapshot.player.workspace?.reference ??
        this.snapshot.player.reference,
    })

  openLabel = () => {
    if (this.snapshot.player.order?.hasLabel) this.openDialog({ kind: 'label' })
  }

  pause = (section?: 'settings' | 'storage') => this.openDialog({ kind: 'menu', section })
  overview = () => this.openDialog({ kind: 'overview' })

  closeDialog = () => {
    this.input.cancel()
    this.player.stop()
    this.lastTime = performance.now()
    this.dispatch({ type: 'back' })

    if (this.state.dialogs.length === 0 && this.state.started) {
      this.ports.unlockSound()

      if (this.state.panel || this.snapshot.player.work) this.ports.scene.work()
      else this.ports.scene.lock()
    }
  }

  resume = () => {
    this.input.cancel()
    this.player.stop()
    this.lastTime = performance.now()
    this.dispatch({ type: 'resume' })
    this.ports.unlockSound()

    if (this.state.panel || this.snapshot.player.work) this.ports.scene.work()
    else this.ports.scene.lock()
  }

  start = (fresh = false) => {
    if (!this.shell.lock || !this.shell.ready || this.shell.graphicsError || this.shell.save.status === 'importing')
      return
    this.input.cancel()

    if (fresh) {
      this.player.reset()
      this.ports.scene.reset()
      this.notices = []
      this.seenEvents.clear()
    }

    this.lastTime = performance.now()
    this.dispatch({ type: 'start' })
    this.ports.unlockSound()
    this.ports.scene.lock()
    void this.persist()
  }

  act = (command: Action) => {
    if (!this.shell.lock) return
    if (!this.canAct() && command.type !== 'next-day') return
    this.transition(() => {
      this.advance()
      const context = this.snapshot.player.work?.id ?? this.state.panel ?? this.snapshot.player.handId ?? 'world'
      this.notices = this.notices.filter((notice) => notice.context !== context || notice.kind !== 'error')
      this.applyResult(this.player.execute(command), context)
    })
    void this.persist()
  }

  execute(action: ActionView, context: string) {
    if (action.unavailable || !this.canAct()) return

    if (!this.validContext(context)) {
      this.input.cancel()
      return
    }

    this.transition(() => {
      const editedContexts = new Set([context])
      if (context === this.snapshot.player.workspace?.id) {
        for (const card of this.snapshot.player.workspace.cards) editedContexts.add(card.id)
      }
      this.notices = this.notices.filter(
        (notice) => !editedContexts.has(notice.context ?? '') || notice.kind !== 'error',
      )
      this.advance()

      if (!this.validContext(context)) {
        this.input.cancel()
        return
      }

      this.applyResult(this.player.execute(action.command), context)
    })
    if (action.activation !== 'sustain') void this.persist()
  }

  private applyResult(result: PlayerResult, context: string | null) {
    this.collect(result.events, context)

    if (!result.failed) {
      if (result.focus) this.state = sessionReducer(this.state, { type: 'focus', focus: result.focus })

      if (result.navigation !== 'keep') this.state = sessionReducer(this.state, { type: 'panel', station: null })

      switch (result.navigation) {
        case 'carry':
          this.ports.scene.lock()
          break
        case 'work':
          this.ports.scene.work()
          break
        case 'summary':
          this.ports.scene.unlock()
          break
        case 'new-day':
          this.ports.scene.reset()
          this.ports.scene.lock()
          break
      }
    }

    this.ports.updateSound(this.running)
  }

  private validContext(context: string) {
    const view = this.snapshot.player

    return (
      context === 'world' ||
      context === this.state.panel ||
      context === view.work?.id ||
      context === view.work?.label?.id ||
      !!view.workspace?.cards.some((card) => card.id === context || card.label?.id === context) ||
      !!view.workspace?.rows.some((row) => row.id === context || row.label?.id === context)
    )
  }

  use = (station: StationId) => {
    if (!this.canAct() || this.state.panel || station !== this.state.target) return
    const work = this.snapshot.player.work
    const action = work && [work.primary, ...work.secondary].find((action) => action?.shortcut === 'Space')
    if (action && work) this.input.begin(action, work.id, 'scene')
  }

  endUse = () => this.input.release('scene')

  tool = (station: StationId) => {
    if (this.canAct()) this.act(this.player.tool(station))
  }

  confirm = (station: StationId) => {
    const command = this.player.confirm(station)
    if (command) this.act(command)
  }

  moveTouch = (sideways: number, forward: number, running: boolean) => {
    if (sideways || forward) {
      this.input.cancel()
      this.stopUse()
    }

    this.ports.scene.move(sideways, forward, running)
  }

  onUnlock = () => {
    if (this.running && !this.state.panel) this.pause()
  }

  clearAssessment = (context: string) => {
    this.notices = this.notices.filter((notice) => notice.context !== context || notice.kind !== 'error')
    this.publish()
  }

  dismissNotice = (id: string) => {
    this.notices = this.notices.filter((notice) => notice.id !== id)
    this.publish()
  }

  private collect(events: readonly GameEvent[], context: string | null) {
    for (const event of events) {
      if (this.seenEvents.has(event.id)) continue
      this.seenEvents.add(event.id)
      if (event.tone === 'info' || (event.tone === 'success' && event.category !== 'completion')) continue
      const kind = event.tone === 'error' ? 'error' : 'complete'
      this.notices = [
        ...this.notices.filter((item) => !(kind === 'error' && item.context === context && item.kind === 'error')),
        { id: event.id, text: feedbackText(event.feedback), kind, context } satisfies NoticeView,
      ].slice(-5)
    }

    if (this.seenEvents.size > 500) this.seenEvents = new Set(this.notices.map((notice) => notice.id))
  }

  async persist() {
    if (!this.state.started || !this.shell.lock || this.shell.save.status === 'importing' || this.disposed) return
    const request = ++this.saveRequest

    if (this.shell.save.status !== 'saving') {
      this.shell = { ...this.shell, save: { status: 'saving', text: '저장 중…' } }
      this.publish()
    }

    try {
      await this.ports.persist()
      if (this.disposed || request !== this.saveRequest) return
      this.shell = { ...this.shell, hasSave: true, save: { status: 'saved', text: '이 기기에 저장됨' } }
    } catch {
      if (this.disposed || request !== this.saveRequest) return
      this.shell = {
        ...this.shell,
        save: { status: 'failed', text: '자동 저장에 실패했어요. 백업 파일로 기록을 보관하세요.' },
      }
    }

    this.publish()
  }

  exportBackup = () => this.ports.export()

  async importBackup(file: File) {
    if (!this.shell.lock || this.shell.save.status === 'importing') return
    this.input.cancel()
    this.stopUse()
    this.saveRequest++
    this.shell = { ...this.shell, save: { status: 'importing', text: '백업을 불러오는 중…' } }
    this.publish()

    try {
      await this.ports.import(file)
      if (this.disposed) return
      this.ports.scene.reset()
      this.state = {
        ...this.state,
        started: true,
        panel: null,
        target: null,
        focus: null,
        dialogs: [{ kind: 'menu', section: 'storage' }],
      }
      this.shell = { ...this.shell, hasSave: true, save: { status: 'saved', text: '백업을 불러왔어요.' } }
      this.notices = []
      this.seenEvents.clear()
    } catch {
      if (this.disposed) return
      this.shell = {
        ...this.shell,
        save: { status: 'failed', text: '현재 형식의 저장 파일을 읽지 못했어요. 파일을 확인하세요.' },
      }
    }

    this.lastTime = performance.now()
    this.publish()
  }

  updatePreferences = (update: Partial<Preferences>) => {
    const preferences = { ...this.shell.preferences, ...update }
    this.shell = { ...this.shell, preferences }
    this.ports.configure(preferences)
    if (update.muted === false) this.ports.unlockSound()
    this.publish()
    const request = ++this.preferenceRequest
    void this.ports
      .savePreferences(preferences)
      .then(() => {
        if (request === this.preferenceRequest) {
          this.shell = { ...this.shell, preferenceError: false }
          this.publish()
        }
      })
      .catch(() => {
        if (request === this.preferenceRequest) {
          this.shell = { ...this.shell, preferenceError: true }
          this.publish()
        }
      })
  }

  previewSound = () => this.ports.previewSound()

  private navigationKey(event: KeyboardEvent) {
    if (event.code === 'KeyH') {
      if (this.state.dialogs.at(-1)?.kind === 'guide') this.closeDialog()
      else this.openGuide(this.snapshot.player.work?.reference ?? this.snapshot.player.workspace?.reference)

      return true
    }

    if (event.code === 'KeyL' && this.state.started) {
      if (this.state.dialogs.at(-1)?.kind === 'label') this.closeDialog()
      else this.openLabel()

      return true
    }

    if (event.code === 'KeyM' && this.state.started) {
      if (this.state.dialogs.at(-1)?.kind === 'overview') this.closeDialog()
      else this.overview()

      return true
    }

    if (
      event.code === 'Escape' &&
      this.state.dialogs.length === 0 &&
      this.state.started &&
      this.snapshot.player.phase !== 'summary'
    ) {
      if (this.state.panel === 'pos' && event.target instanceof Element && event.target.closest('[role="dialog"]'))
        return false

      if (this.state.panel) this.closePanel(false)
      else this.pause()

      return true
    }

    if (event.code === 'KeyE' && this.canAct() && !this.state.panel && this.state.target) {
      const work = this.snapshot.player.work
      const action = work && [work.primary, ...work.secondary].find((action) => action?.shortcut === 'E')
      if (action && work) this.execute(action, work.id)
      else this.openPanel(this.state.target)
      return true
    }

    return false
  }

  attach() {
    const releaseInput = this.input.attach()
    const releasePlayer = this.player.subscribe(() => this.publish())
    let frame = 0

    const tick = (now: number) => {
      const elapsed = (now - (this.lastTime ?? now)) / 1000
      if (this.player.isUsing() || elapsed >= 0.1 || !this.running) this.advance(now)
      frame = requestAnimationFrame(tick)
    }

    this.lastTime = performance.now()
    frame = requestAnimationFrame(tick)
    const interval = setInterval(() => void this.persist(), 8000)

    const blur = () => {
      this.input.cancel()
      this.stopUse()
      this.dispatch({ type: 'active', value: false })
      this.ports.stopSound()
    }

    const focus = () => {
      this.lastTime = performance.now()
      this.dispatch({ type: 'active', value: true })
    }

    const visibility = () => {
      if (document.hidden) {
        blur()
        if (this.state.started && !this.state.dialogs.length) this.pause()
      } else focus()
    }

    const pointer = (event: PointerEvent) => this.setTouch(event.pointerType !== 'mouse')

    const keyboard = (event: KeyboardEvent) => {
      if (
        !isEditing(event.target) &&
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)
      )
        this.setTouch(false)
    }

    const media = matchMedia('(pointer: coarse)')
    const change = () => this.setTouch(media.matches)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', visibility)
    document.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', keyboard, true)
    media.addEventListener('change', change)

    return () => {
      releaseInput()
      releasePlayer()
      cancelAnimationFrame(frame)
      clearInterval(interval)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', visibility)
      document.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', keyboard, true)
      media.removeEventListener('change', change)
      this.ports.stopSound()
    }
  }

  dispose() {
    this.input.cancel()
    this.disposed = true
    this.listeners.clear()
  }
}
