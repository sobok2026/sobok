import { DRINK_SIZES } from '../../content/drink-sizes'
import { RECIPES, recipeFor } from '../../content/recipes'
import { currentTicket, itemCustomizations } from '../../features/service/orders'
import { currentFood, foodDescription } from '../food/rules'
import { SERVICE_NAMES } from '../inventory/cups'
import type { OrderSummaryView } from '../player-api'
import type { GameState } from '../state'

export function projectOrder(state: GameState): OrderSummaryView | null {
  const line = currentTicket(state)

  if (!line) {
    const food = currentFood(state)

    return food
      ? {
          id: food.id,
          name: foodDescription(food),
          temperature: '',
          variant: null,
          size: `${food.quantity - food.served}개`,
          service: SERVICE_NAMES[food.service],
          customCount: 0,
          completedSteps: 0,
          totalSteps: 0,
          remainingDrinks: 0,
          hasLabel: false,
        }
      : null
  }

  const recipe = RECIPES[line.recipe]
  const variant = recipe.variant.replace(`${recipe.temperature.toUpperCase()} · `, '')

  return {
    id: line.id,
    name: recipe.shortName,
    temperature: recipe.temperature.toUpperCase(),
    variant: variant === recipe.temperature.toUpperCase() ? null : variant,
    size: DRINK_SIZES[line.size].name,
    service: SERVICE_NAMES[line.service],
    customCount: itemCustomizations(line).length,
    completedSteps: state.cup?.orderLineId === line.id ? state.cup.craft.cursor : 0,
    totalSteps: recipeFor(line.recipe, line.size, line.service, line.customizations).steps.length,
    remainingDrinks: Math.max(0, state.sale!.lines.reduce((sum, item) => sum + item.quantity - item.served, 0) - 1),
    hasLabel: true,
  }
}
