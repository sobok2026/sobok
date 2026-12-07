import type { StationId } from '../content/stations'
import type { Action } from './commands'
import type { Feedback, FeedbackCode, GameEvent } from './events'

export type { Action, Feedback, FeedbackCode, GameEvent, StationId }

export type WorkFocus = {
  kind: 'drink' | 'preparation' | 'cold' | 'drip' | 'washing' | 'cleaning' | 'food'
  id: string
}

export type ActionView = {
  id: string
  label: string
  command: Action
  shortcut?: string
  activation: 'press' | 'sustain' | 'hold'
  unavailable: string | null
}

export type ChoiceView = {
  id: string
  label: string
  options: { value: string; label: string; action: ActionView }[]
  selected: string | null
  locked: boolean
}

export type GaugeView = {
  label: string
  fill: number
  startFill?: number
  ticks: { at: number; label: string | null; minor?: boolean }[]
  minimum?: number
  overview?: boolean
  edgeLabels?: [string, string]
}

export type LabelView = {
  id: string
  station: StationId
  name: string
  quantity: string
  startedAt: number
  startedLabel: string
  startedText: string
  format: 'date' | 'time'
  inputsUntil: string | null
  storage: 'room' | 'fridge'
  storageChoices: ChoiceView | null
}

export type WorkCardView = {
  group?: string
  id: string
  title: string
  reading: string | null
  note: string | null
  issue: { id: string; reason: string; fix: string; fault: boolean } | null
  gauges: GaugeView[]
  progress: { label: string; ratio: number; value: string } | null
  choices: ChoiceView[]
  primary: ActionView | null
  secondary: ActionView[]
  label: LabelView | null
  reference: ReferenceTarget
  active: boolean
}

export type ReferenceTarget =
  | { kind: 'current' }
  | { kind: 'recipe'; recipeId: string; variantId?: string }
  | { kind: 'storage'; batchId: string }
  | { kind: 'ingredient'; ingredientId: string }
  | { kind: 'equipment'; station: StationId }

export type OrderSummaryView = {
  id: string
  name: string
  temperature: string
  variant: string | null
  size: string
  service: string
  customCount: number
  completedSteps: number
  totalSteps: number
  remainingDrinks: number
  hasLabel: boolean
}

export type TaskView = {
  id: string
  place: string
  task: string
  count?: string
  station?: StationId
}

export type ObjectiveView = {
  station: StationId | null
  place: string | null
  task: string
  reason: string | null
  fault: boolean
}

export type JobView = {
  related: boolean
  id: string
  station: StationId
  title: string
  remaining: string
  ready: boolean
  next: string | null
}

export type PanelRowView = {
  id: string
  name: string
  note: string | null
  status: string | null
  tone: 'neutral' | 'attention' | 'error'
  actions: ActionView[]
  label: LabelView | null
  reference: ReferenceTarget | null
  category: string
  relevant: boolean
}

export type CupOptionView = {
  id: string
  name: string
  label: string
  row: string
  body: 'ceramic' | 'glass' | 'paper' | 'plastic' | 'tritan'
  temperature: 'hot' | 'iced'
  service: 'dine-in' | 'takeout'
  count: number | null
  empty: boolean
  action: ActionView | null
  emptyHelp: string | null
}

export type WorkspaceView = {
  id: StationId
  title: string
  kind: 'cups' | 'inventory' | 'preparation' | 'equipment' | 'food'
  order: OrderSummaryView | null
  note: string | null
  primary: ActionView | null
  choices: ChoiceView[]
  rows: PanelRowView[]
  cups: CupOptionView[]
  cards: WorkCardView[]
  tabs: { id: string; label: string }[]
  search: string | null
  empty: string
  reference: ReferenceTarget
}

export type LedgerView = {
  day: number
  phase: 'open' | 'closing' | 'summary'
  headline: { label: string; value: string }[]
  balances: { label: string; value: string }[]
  details: { title: string; rows: { label: string; value: string }[] }[]
  tasks: TaskView[]
  customer: string | null
}

export type PlayerView = {
  reference: ReferenceTarget
  order: OrderSummaryView | null
  objective: ObjectiveView
  prompt: { station: StationId; name: string; verb: string | null; object: string } | null
  work: WorkCardView | null
  workspace: WorkspaceView | null
  jobs: JobView[]
  clock: string
  day: number
  phase: 'open' | 'closing' | 'summary'
  ledger: LedgerView | null
  handId: string | null
}

export function actionView(
  command: Action,
  label: string,
  options: { shortcut?: string; activation?: ActionView['activation']; unavailable?: string | null } = {},
): ActionView {
  return {
    id: JSON.stringify(command),
    command,
    label,
    shortcut: options.shortcut,
    activation: options.activation ?? 'press',
    unavailable: options.unavailable ?? null,
  }
}

export type PlayerQuery = {
  target: StationId | null
  panel: StationId | null
  detailed: boolean
  focus?: WorkFocus | null
}
export type PlayerResult = {
  events: readonly GameEvent[]
  failed: boolean
  navigation: 'keep' | 'carry' | 'work' | 'summary' | 'new-day'
  focus?: WorkFocus
}
export type PlayerApi = {
  read: (query: PlayerQuery) => PlayerView
  subscribe: (listener: () => void) => () => void
  execute: (command: Action) => PlayerResult
  advance: (seconds: number) => readonly GameEvent[]
  stop: () => void
  isUsing: () => boolean
  activeStation: () => StationId | null
  interaction: (station: StationId) => Action | 'work' | 'panel' | null
  use: (station: StationId) => Action
  tool: (station: StationId) => Action
  confirm: (station: StationId) => Action | null
  reset: () => void
}
