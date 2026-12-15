import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { cartTotal } from "../lib/cart.js";

describe("cartTotal", () => {
  test("empty cart is zero", () => assert.equal(cartTotal([]), 0));
  test("single item", () => assert.equal(cartTotal([{ sku: "A-100", qty: 1 }]), 1299));
  test("several items", () => assert.equal(cartTotal([{ sku: "A-100", qty: 2 }, { sku: "B-200", qty: 3 }]), 3195));
  test("unknown SKU throws", () => assert.throws(() => cartTotal([{ sku: "Z-999", qty: 1 }]), /Unknown SKU/));
  test("bulk discount applies at 12 units", () => assert.equal(cartTotal([{ sku: "B-220", qty: 12 }]), 1069));
  test("6 notebooks are not a bulk order", () => assert.equal(cartTotal([{ sku: "A-100", qty: 6 }]), 7794));
});
