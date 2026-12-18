// "Order again": put the lines of a finished sale back into a new cart, against today's menu.
// Pure and unit tested. A dish that is gone, sold out or paused is skipped and named, never guessed at.
import { buildChoice } from './options.js';

/**
 * sale.items use the shape saved at checkout. `items` is the current menu snapshot.
 * Returns { lines: [{ item, line, qty, note }], skipped: [name] }.
 */
export function reorderLines(sale, items, { isPaused = () => false } = {}) {
  const lines = [];
  const skipped = [];
  for (const l of sale.items || []) {
    const dish = items.find((i) => i.id === l.menuItemId);
    const name = l.baseName || l.name;
    if (!dish || dish.soldOut || dish.sellOffline === false || isPaused(dish)) {
      skipped.push(name);
      continue;
    }
    const chosen = {};
    for (const g of dish.options || []) chosen[g.id] = (l.modifierIds || []).filter((id) => g.choices.some((c) => c.id === id));
    const r = buildChoice(dish, { portion: l.portion === 'HALF' ? 'HALF' : 'FULL', chosen });
    if (!r.ok) {
      skipped.push(name);
      continue;
    }
    let qty = Number(l.quantity) || 1;
    if (dish.stock != null) qty = Math.min(qty, Math.max(0, dish.stock));
    if (qty < 1) {
      skipped.push(name);
      continue;
    }
    lines.push({ item: dish, line: r.line, qty, note: l.note || '' });
  }
  return { lines, skipped };
}
