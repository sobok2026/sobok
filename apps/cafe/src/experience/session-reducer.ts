import type { ReferenceTarget, StationId, WorkFocus } from '../game/player-api'

export type DialogRoute =
  | { kind: 'menu'; section?: 'settings' | 'storage' }
  | { kind: 'guide'; target: ReferenceTarget }
  | { kind: 'label' }
  | { kind: 'overview' }
  | { kind: 'reset' }

export type SessionState = {
  focus: WorkFocus | null
  started: boolean
  panel: StationId | null
  target: StationId | null
  staffOnly: boolean
  guideSide: 'left' | 'right' | null
  dialogs: readonly DialogRoute[]
  touch: boolean
  mouseMode: 'look' | 'cursor' | 'fallback'
  active: boolean
}

export type SessionEvent =
  | { type: 'focus'; focus: WorkFocus }
  | { type: 'start' }
  | { type: 'panel'; station: StationId | null }
  | { type: 'target'; station: StationId | null; staffOnly: boolean }
  | { type: 'direction'; side: SessionState['guideSide'] }
  | { type: 'dialog'; route: DialogRoute }
  | { type: 'back' }
  | { type: 'resume' }
  | { type: 'touch'; value: boolean }
  | { type: 'mouse'; mode: SessionState['mouseMode'] }
  | { type: 'active'; value: boolean }

export function initialSession(touch: boolean): SessionState {
  return {
    focus: null,
    started: false,
    panel: null,
    target: null,
    staffOnly: false,
    guideSide: null,
    dialogs: [],
    touch,
    mouseMode: 'cursor',
    active: true,
  }
}

export function sessionReducer(state: SessionState, event: SessionEvent): SessionState {
  switch (event.type) {
    case 'focus':
      return { ...state, focus: event.focus }
    case 'start':
      return {
        ...state,
        focus: null,
        started: true,
        panel: null,
        target: null,
        staffOnly: false,
        guideSide: null,
        dialogs: [],
        active: true,
      }
    case 'panel':
      return { ...state, panel: event.station }
    case 'target':
      return state.target === event.station && state.staffOnly === event.staffOnly
        ? state
        : { ...state, target: event.station, staffOnly: event.staffOnly }
    case 'direction':
      return state.guideSide === event.side ? state : { ...state, guideSide: event.side }
    case 'dialog':
      return { ...state, dialogs: [...state.dialogs, event.route] }
    case 'back':
      return { ...state, dialogs: state.dialogs.slice(0, -1) }
    case 'resume':
      return { ...state, dialogs: [], active: true }
    case 'touch':
      return state.touch === event.value ? state : { ...state, touch: event.value }
    case 'mouse':
      return state.mouseMode === event.mode ? state : { ...state, mouseMode: event.mode }
    case 'active':
      return state.active === event.value ? state : { ...state, active: event.value }
  }
}
