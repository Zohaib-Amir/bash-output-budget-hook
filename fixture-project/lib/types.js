// @ts-check
// Prices are moving from plain cents (number) to Money objects. Only these types have been changed so far,
// which is what makes `npm run typecheck` fail.

/**
 * @typedef {{ cents: number, currency: string }} Money
 * @typedef {{ sku: string, name: string, price: Money }} Item
 * @typedef {{ sku: string, qty: number }} CartLine
 */

export {};
