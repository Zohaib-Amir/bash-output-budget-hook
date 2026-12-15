// @ts-check

/** @param {import("./types.js").Item} item */
export function formatPrice(item) {
  return `$${(item.price / 100).toFixed(2)}`;
}

/** @param {import("./types.js").Item} item */
export function priceLabel(item) {
  return `${item.name} (${item.sku}): ${formatPrice(item)}`;
}
