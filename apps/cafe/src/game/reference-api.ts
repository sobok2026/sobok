import type { ReferenceTarget } from './player-api'

export type ReferenceSection = { title: string; paragraphs: string[]; current?: boolean }
export type ReferenceDocument = {
  id: string
  title: string
  subtitle: string | null
  sections: ReferenceSection[]
  notes: string[]
  review: string[]
}
export type CatalogueEntry = {
  id: string
  name: string
  kind: 'drink' | 'preparation' | 'procedure'
  variants: { id: string; name: string; sizes: { id: string; name: string }[] }[]
}
export type OrderLabelView = {
  order: string
  name: string
  decaf: string
  shots: string
  syrup: string[]
  milk: string
  custom: string[]
  summary: string[]
  beverage: string
  time: string
  sequence: string
  service: string
  description: string
}
export type CurrentHelpView = { title: string; action: string; reason: string; fault?: boolean }
export type ReferenceApi = {
  catalogue: readonly CatalogueEntry[]
  read: (target: ReferenceTarget) => ReferenceDocument[]
  recipe: (id: string, variant: string, size?: string) => ReferenceDocument | null
  currentHelp: (station: string | null) => CurrentHelpView
  orderLabel: () => OrderLabelView | null
}
