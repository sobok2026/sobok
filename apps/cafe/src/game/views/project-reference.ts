import { recipeCatalog } from '../../content/catalog'
import { DRINK_SIZES } from '../../content/drink-sizes'
import { INGREDIENTS } from '../../content/ingredients'
import { amountLabel, conditionLabel } from '../../content/recipe-plan'
import type { CatalogSize, RecipeOperation } from '../../content/recipe-schema'
import { selectedAmount } from '../../content/recipe-schema'
import { RECIPES, recipeCup, recipeFor } from '../../content/recipes'
import { STATIONS, type StationId } from '../../content/stations'
import { orderSticker } from '../../features/service/order-sticker'
import { currentTicket } from '../../features/service/orders'
import { batchDate } from '../../shared/format'
import { COLD_BREW_BEANS, COLD_BREW_HOURS, COLD_BREW_WATER } from '../equipment/cold-brew/rules'
import { DRIP, dripDose } from '../equipment/drip-coffee/rules'
import { batchLifetime, batchName } from '../inventory/batches'
import { CUP_NAMES, cupService } from '../inventory/cups'
import { lifetimeText } from '../inventory/labels'
import { cupRecipe } from '../production/drink/rules'
import { PREPARATIONS } from '../production/preparation/rules'
import { operationDetails } from '../production/presentation'
import type { WorkStep } from '../production/workflow'
import type { CatalogueEntry, ReferenceApi, ReferenceDocument } from '../reference-api'
import type { GameState } from '../state'
import { currentTip } from './current-tip'

const sizes: Record<string, string> = {
  short: 'Short',
  tall: 'Tall',
  grande: 'Grande',
  venti: 'Venti',
  trenta: 'Trenta',
}

const catalogue: CatalogueEntry[] = [...recipeCatalog.recipes.values()]
  .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  .map((recipe) => ({
    id: recipe.id,
    name: recipe.name,
    kind: recipe.kind,
    variants: recipe.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      sizes: variant.sizes.map((id) => ({ id, name: sizes[id] ?? id })),
    })),
  }))

const document = (id: string, title: string): ReferenceDocument => ({
  id,
  title,
  subtitle: null,
  sections: [],
  notes: [],
  review: [],
})

function secondsLabel(seconds: number) {
  if (seconds % 3600 === 0) return `${seconds / 3600}시간`
  if (seconds % 60 === 0) return `${seconds / 60}분`
  return `${seconds}초`
}

function operationDescription(operation: RecipeOperation, size?: CatalogSize) {
  const text: string[] = []
  if ('materialId' in operation && operation.materialId)
    text.push(recipeCatalog.materials.get(operation.materialId)!.name)

  if ('amount' in operation && operation.amount) {
    const amount =
      operation.amount.kind === 'by-size' ? size && selectedAmount(operation.amount, size) : operation.amount
    if (amount) text.push(amountLabel(amount))
  }

  if ('toolId' in operation && operation.toolId) text.push(recipeCatalog.equipment.get(operation.toolId)!.name)
  if ('toolIds' in operation && operation.toolIds)
    text.push(...operation.toolIds.map((id) => recipeCatalog.equipment.get(id)!.name))

  if (operation.action === 'run-machine') {
    const program = typeof operation.program === 'string' ? operation.program : size && operation.program[size]
    text.push(recipeCatalog.equipment.get(operation.equipmentId)!.name)
    if (program) text.push(`프로그램 ${program}`)
    text.push(
      `${typeof operation.cycles === 'number' ? operation.cycles : `${operation.cycles.min}–${operation.cycles.max}`}회`,
    )
  }

  if ('duration' in operation && operation.duration) {
    const d = operation.duration
    text.push(
      'seconds' in d
        ? `${d.approximate ? '약 ' : ''}${secondsLabel(d.seconds)}${d.atLeast ? ' 이상' : ''}`
        : `${d.minSeconds}–${d.maxSeconds}초`,
    )
  }

  if (operation.when) text.unshift(conditionLabel(operation.when))
  return text.join(' · ')
}

function recipeDocument(id: string, variantId: string, requestedSize?: string): ReferenceDocument | null {
  const recipe = recipeCatalog.recipes.get(id)
  const variant = recipe?.variants.find((entry) => entry.id === variantId)
  if (!recipe || !variant) return null
  const size = variant.sizes.find((size) => size === requestedSize) ?? variant.sizes[0]
  const result = document(`${id}:${variant.id}:${size ?? ''}`, recipe.name)
  result.subtitle = [variant.name, size && sizes[size]].filter(Boolean).join(' · ')
  result.review = [...variant.review]
  result.notes = [...variant.notes]
  result.sections = variant.steps.map((step, index) => ({
    title: `${index + 1}. ${step.label}`,
    paragraphs: [
      ...(step.when ? [conditionLabel(step.when)] : []),
      ...step.instructions,
      ...step.operations.map((op) => operationDescription(op, size)).filter(Boolean),
      ...step.notes,
      ...(step.alternatives ?? []).map(
        (alt) => `${alt.label} · ${alt.operations.map((op) => operationDescription(op, size)).join(' · ')}`,
      ),
    ],
  }))
  if (variant.output)
    result.notes.push(
      `완성: ${recipeCatalog.materials.get(variant.output.materialId)!.name} · ${variant.output.amount ? amountLabel(variant.output.amount) : (variant.output.description ?? '')}`,
    )
  return result
}

function plannedDocument(id: string, title: string, steps: WorkStep[], cursor: number): ReferenceDocument {
  const result = document(id, title)
  result.sections = steps.map((step, index) => ({
    title: `${index + 1}. ${step.label}`,
    current: index === cursor,
    paragraphs: [
      step.instruction,
      step.measurement,
      STATIONS[step.station].name,
      ...operationDetails(step),
      step.note,
    ].filter((value): value is string => !!value),
  }))
  return result
}

function currentDocuments(state: GameState): ReferenceDocument[] {
  const result: ReferenceDocument[] = []
  const line = currentTicket(state),
    cup = state.cup

  if (cup || line) {
    const recipe = cup?.recipe ?? line!.recipe
    const definition = RECIPES[recipe]
    const size = cup?.craft.size ?? line!.size
    const steps = cup
      ? cupRecipe(cup).steps
      : recipeFor(line!.recipe, line!.size, line!.service, line!.customizations).steps
    result.push(
      plannedDocument(
        `work:${cup?.id ?? line!.id}`,
        `${definition.shortName} · ${definition.variant} · ${DRINK_SIZES[size].name}`,
        steps,
        cup?.craft.cursor ?? -1,
      ),
    )
    const service = cup ? cupService(cup.craft.kind) : line!.service
    result[result.length - 1].subtitle = `게임의 제공 용기 · ${CUP_NAMES[recipeCup(recipe, size, service)]}`
  }

  if (state.preparation) {
    const definition = PREPARATIONS[state.preparation.recipe]
    const doc = plannedDocument(
      `prep:${state.preparation.id}`,
      definition.name,
      definition.steps,
      state.preparation.cursor,
    )
    doc.notes.push(definition.storageNote)
    if (state.preparation.ingredientExpiresAt !== null)
      doc.notes.push(`투입 원재료의 가장 이른 기한 · ${batchDate(state.preparation.ingredientExpiresAt, true)}`)
    result.push(doc)
  }

  return result
}

function storageDocument(state: GameState, id: string): ReferenceDocument[] {
  const batch = state.batches.find((batch) => batch.id === id)
  if (!batch) return []
  const definition = INGREDIENTS[batch.ingredient]
  const doc = document(`storage:${id}`, `${batchName(batch)} · 기한과 보관`)
  doc.sections.push({
    title: '보관 기준',
    paragraphs: [
      definition.storage === 'fridge' ? '냉장 보관' : '실온 보관',
      `${definition.prepared ? '제조' : '개봉'} 후 ${lifetimeText(batchLifetime(batch))}`,
      ...Object.entries(definition.storageLifetimes ?? {}).map(
        ([storage, lifetime]) => `${storage === 'fridge' ? '냉장' : '실온'} ${lifetimeText(lifetime)}`,
      ),
      ...(definition.closingStorage === 'fridge' ? ['마감 시 남은 배합은 백룸 냉장고에 보관해요.'] : []),
    ],
  })
  doc.sections.push({
    title: '기한 계산',
    paragraphs: [
      '일·개월 기한은 시작한 날을 첫날로 세고 날짜만 적어요.',
      '시간 기한은 시작 시각부터 세어 분까지 적어요.',
      '배합은 넣은 원재료 중 가장 이른 기한을 넘길 수 없어요.',
      '이동하거나 라벨을 다시 써도 제조·개봉 시각은 바뀌지 않아요.',
    ],
  })
  return [doc]
}

function equipmentDocuments(station: StationId): ReferenceDocument[] {
  const doc = document(`equipment:${station}`, `${STATIONS[station].name} · 업무 안내`)

  if (station === 'urn' || station === 'grinder') {
    doc.sections.push({
      title: '원두 분쇄',
      paragraphs: [
        '드립커피 DRIP · 콜드 브루 COARSE · 에스프레소 칩 ESPRESSO',
        'BUNN G3의 호퍼는 한 번에 최대 3lb를 담아요. 콜드 브루 원두는 나누어 분쇄해 한 봉투에 모아요.',
      ],
    })
    doc.sections.push({
      title: 'URN Digital',
      paragraphs: [
        `HOT 원두 ${dripDose('hot')}g · ICED 원두 ${dripDose('iced')}g`,
        `${DRIP.batchSetting} 설정 · 급수 ${DRIP.waterMilliliters}ml · 추출 5분`,
        `HOT은 추출 완료 후 1시간 보온해요. ICED는 얼음 ${DRIP.icedIceGrams}g을 혼합한 뒤 라벨을 써요.`,
        'ICED는 실온 4시간 또는 냉장 8시간으로 보관해요. COW는 오늘의 원두이며 주문 라벨의 원두를 확인하세요.',
      ],
    })
  } else if (station === 'cold-prep') {
    doc.sections.push({
      title: '콜드 브루 배합',
      paragraphs: [
        `원두 ${COLD_BREW_BEANS}lb · 정수 ${COLD_BREW_WATER}L · 추출 ${COLD_BREW_HOURS}시간`,
        'BUNN G3에서 COARSE로 3lb와 2lb를 나누어 분쇄한 뒤 봉투를 집어 추출대로 가져오세요.',
        '추출 완료 뒤 용기에 회수하고 기한을 계산해 라벨을 쓴 뒤 냉장 보관해요.',
        '추출은 다음 날로 넘어가는 시간에도 진행돼요. 준비를 중단해도 사용한 원두와 준비비는 반환되지 않아요.',
      ],
    })
  } else if (station === 'wash' || station === 'drying' || station === 'dishwasher') {
    doc.sections.push({
      title: '세척과 정리',
      paragraphs: [
        '손세척은 문지르기 → 헹구기 → 집기 → 제자리 정리 순서예요.',
        '식기세척기는 후드를 올려 용기를 랙에 담고, 후드를 내리면 운전해요. 중간에 올리면 운전이 멈춰요.',
        '세척 완료 후 후드를 올리고 랙을 건조대에 꺼내세요. 씻은 컵은 컵 보관대, 피처는 도구 선반에 놓아요.',
      ],
    })
  } else if (station === 'ice' || station === 'ice-machine') {
    doc.sections.push({
      title: '얼음 운반',
      paragraphs: [
        '제빙기에서 얼음통에 담아 바 아이스 빈에 보충해요.',
        '남은 얼음은 제빙기 옆에서 비우고 빈 통까지 돌려놓으세요.',
        '제빙기를 켜두면 저장고가 찰 때까지 자동으로 생산해요.',
      ],
    })
  } else if (station === 'food-case' || station === 'food-oven' || station === 'pickup') {
    doc.sections.push({
      title: '푸드 준비',
      paragraphs: [
        '백룸 냉장고에서 쇼케이스에 진열한 뒤 주문한 푸드를 집으세요.',
        '데워 달라는 주문은 오븐에 넣고 가열해요. 완료하면 집어 픽업대에 놓아요.',
        '주문한 제공·포장 방식으로 준비한 뒤 손님이 픽업대에 도착하면 전달하세요.',
        '냉장고로 돌려놓아도 진열한 푸드의 기한이 늘어나지 않아요. 기한이 지난 푸드는 폐기해요.',
      ],
    })
  } else
    doc.sections.push({
      title: '작업과 정리',
      paragraphs: [
        '현재 작업 화면에 표시된 행동을 사용하세요. 장소와 조작은 안내하지만 제조량·설정·보관 판단은 직접 해요.',
        '작업 버튼은 누르고 있는 동안 진행하며, 손을 떼거나 이동하면 멈춰요. 폐기·취소는 길게 눌러 실행해요.',
      ],
    })

  return [doc]
}

export function createReferenceApi(getState: () => GameState): ReferenceApi {
  return {
    catalogue,
    recipe: recipeDocument,
    read: (target) => {
      if (target.kind === 'current') return currentDocuments(getState())
      if (target.kind === 'storage') return storageDocument(getState(), target.batchId)
      if (target.kind === 'ingredient') return ingredientDocument(target.ingredientId)
      if (target.kind === 'equipment') return equipmentDocuments(target.station)
      const recipe = recipeCatalog.recipes.get(target.recipeId)
      const variant = recipe?.variants.find((variant) => variant.id === target.variantId) ?? recipe?.variants[0]
      const doc = variant ? recipeDocument(target.recipeId, variant.id) : null
      return doc ? [doc] : []
    },
    currentHelp: (station) => currentTip(getState(), station && station in STATIONS ? (station as StationId) : null),
    orderLabel: () => {
      const state = getState()
      const line = currentTicket(state)
      return line ? orderSticker(state, line) : null
    },
  }
}

function ingredientDocument(id: string): ReferenceDocument[] {
  const definition = INGREDIENTS[id]
  if (!definition) return []
  const doc = document(`ingredient:${id}`, `${definition.name} · 보관 기준`)
  doc.sections.push({
    title: '원재료 보관',
    paragraphs: [
      definition.storage === 'fridge' ? '냉장 보관' : '실온 보관',
      `${definition.prepared ? '제조' : '개봉'} 후 ${lifetimeText(definition.lifetime)}`,
      ...Object.entries(definition.storageLifetimes ?? {}).map(
        ([storage, lifetime]) => `${storage === 'fridge' ? '냉장' : '실온'} ${lifetimeText(lifetime)}`,
      ),
    ],
  })
  doc.notes.push('일·개월 기한은 시작일을 첫날로 세어요. 시간 기한은 시작 시각부터 세어요.')
  return [doc]
}
