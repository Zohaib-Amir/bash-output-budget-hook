// @ts-check
import { catalog } from "./catalog.js";

export const BULK_THRESHOLD = 5;
export const BULK_DISCOUNT = 0.1;

/** @param {import("./types.js").CartLine[]} lines */
export function cartTotal(lines) {
  let total = 0;
  for (const { sku, qty } of lines) {
    const item = catalog.find((i) => i.sku === sku);
    if (!item) throw new Error(`Unknown SKU: ${sku}`);
    total += item.price * qty;
  }
  const units = lines.reduce((n, line) => n + line.qty, 0);
  return units > BULK_THRESHOLD ? Math.round(total * (1 - BULK_DISCOUNT)) : total;
}
