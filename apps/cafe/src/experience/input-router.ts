import type { ActionView } from '../game/player-api'

export type InputOwner = string
export type InputBinding = { element: HTMLElement; action: () => ActionView; context: string; shortcut: string }

export type InputHost = {
  canAct: () => boolean
  execute: (action: ActionView, context: string) => void
  stop: () => void
  changed: () => void
  navigationKey: (event: KeyboardEvent) => boolean
}

const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

export function isEditing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type)
  return !!target.closest('select, textarea, [contenteditable="true"], [role="textbox"]')
}

export class InputRouter {
  private bindings = new Set<InputBinding>()

  private held: {
    owner: InputOwner
    action: ActionView
    context: string
    timer: ReturnType<typeof setTimeout> | null
  } | null = null

  private host: InputHost

  constructor(host: InputHost) {
    this.host = host
  }

  get sustaining() {
    return this.held?.action.activation === 'sustain'
  }

  get activeActionId() {
    return this.held?.action.id ?? null
  }

  register(binding: InputBinding) {
    const registeredId = binding.action().id
    this.bindings.add(binding)

    return () => {
      this.bindings.delete(binding)
      if (this.held?.action.id === registeredId && this.held.context === binding.context) this.cancel()
    }
  }

  press(action: ActionView, context: string) {
    if (!this.host.canAct() || action.unavailable) return
    this.host.execute(action, context)
  }

  begin(action: ActionView, context: string, owner: InputOwner) {
    if (this.held || !this.host.canAct() || action.unavailable) return

    if (action.activation === 'press') {
      this.press(action, context)
      return
    }

    this.held = { owner, action, context, timer: null }

    if (action.activation === 'sustain') this.host.execute(action, context)
    else
      this.held.timer = setTimeout(() => {
        const held = this.held
        if (!held || held.owner !== owner || held.action.id !== action.id || !this.host.canAct()) return
        this.held = null
        this.host.changed()
        this.host.execute(action, context)
      }, 800)

    this.host.changed()
  }

  release(owner: InputOwner) {
    if (this.held?.owner === owner) this.cancel()
  }

  cancel() {
    const held = this.held
    this.held = null
    if (!held) return
    if (held.timer) clearTimeout(held.timer)
    if (held.action.activation === 'sustain') this.host.stop()
    this.host.changed()
  }

  invalidate(validContexts: ReadonlySet<string>) {
    if (this.held && !validContexts.has(this.held.context)) this.cancel()
  }

  attach() {
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || isEditing(event.target)) return

      if (this.host.navigationKey(event)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (!this.host.canAct()) return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('button, summary, a') &&
        ['Space', 'Enter'].includes(event.code)
      )
        return
      const shortcut = event.code.replace(/^Key/, '').replace(/^Digit/, '')
      const candidates = [...this.bindings].filter(
        (binding) =>
          binding.shortcut === shortcut &&
          binding.element.isConnected &&
          binding.element.checkVisibility() &&
          !binding.element.closest('[inert]'),
      )
      if (candidates.length !== 1) return
      event.preventDefault()
      event.stopPropagation()
      const binding = candidates[0]
      this.begin(binding.action(), binding.context, `key:${event.code}`)
    }

    const up = (event: KeyboardEvent) => this.release(`key:${event.code}`)
    const cancel = () => this.cancel()
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)

    return () => {
      this.cancel()
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
      this.bindings.clear()
    }
  }
}
