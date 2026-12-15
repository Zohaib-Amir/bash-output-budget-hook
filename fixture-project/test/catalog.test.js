import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { catalog } from "../lib/catalog.js";
import { formatPrice, priceLabel } from "../lib/format.js";

describe("catalog", () => {
  test("SKUs are unique", () => {
    assert.equal(new Set(catalog.map((i) => i.sku)).size, catalog.length);
  });
  for (const item of catalog) {
    test(`${item.sku} has a positive price`, () => assert.ok(Number(item.price) > 0));
    test(`${item.sku} formats as dollars`, () => assert.match(formatPrice(item), /^\$\d+\.\d{2}$/));
    test(`${item.sku} label includes the name`, () => assert.ok(priceLabel(item).startsWith(item.name)));
  }
});
