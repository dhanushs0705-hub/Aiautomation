import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateInvoiceTotals,
  checkVoiceRateLimit,
  voiceLlmExtractionSchema,
} from "../src/lib/voice-invoice-calc";

test("calculates exact subtotal and total for '3 notebooks at 40 and 2 pens at 10' = ₹140", () => {
  const result = calculateInvoiceTotals(
    [
      { name: "Notebooks", qty: 3, unit_price: 40 },
      { name: "Pens", qty: 2, unit_price: 10 },
    ],
    null
  );

  assert.equal(result.items[0].line_total, 120);
  assert.equal(result.items[1].line_total, 20);
  assert.equal(result.subtotal, 140);
  assert.equal(result.gst_percent, 0);
  assert.equal(result.gst_amount, 0);
  assert.equal(result.total_amount, 140);
});

test("calculates GST and handles decimal rounding accurately", () => {
  const result = calculateInvoiceTotals(
    [{ name: "Paper Ream", qty: 3, unit_price: 40 }],
    18
  );

  assert.equal(result.subtotal, 120);
  assert.equal(result.gst_percent, 18);
  assert.equal(result.gst_amount, 21.6);
  assert.equal(result.total_amount, 141.6);
});

test("treats null qty or null unit_price safely as 0 without NaN", () => {
  const result = calculateInvoiceTotals(
    [{ name: "Markers", qty: 5, unit_price: null }],
    12
  );

  assert.equal(result.items[0].line_total, 0);
  assert.equal(result.subtotal, 0);
  assert.equal(result.total_amount, 0);
});

test("validates LLM JSON output with Zod and preserves explicit nulls", () => {
  const valid = voiceLlmExtractionSchema.safeParse({
    customer: "Ramesh",
    customer_phone: null,
    items: [
      { name: "notebooks", qty: 3, unit_price: 40 },
      { name: "pens", qty: 2, unit_price: 10 },
    ],
    gst_percent: null,
    notes: null,
  });

  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.customer, "Ramesh");
    assert.equal(valid.data.gst_percent, null);
    assert.equal(valid.data.items.length, 2);
  }
});

test("rejects invalid LLM JSON (negative qty or empty item name)", () => {
  const invalidQty = voiceLlmExtractionSchema.safeParse({
    customer: "Ramesh",
    customer_phone: null,
    items: [{ name: "pens", qty: -2, unit_price: 10 }],
    gst_percent: null,
    notes: null,
  });
  assert.equal(invalidQty.success, false);

  const emptyName = voiceLlmExtractionSchema.safeParse({
    customer: null,
    customer_phone: null,
    items: [{ name: "", qty: 1, unit_price: 10 }],
    gst_percent: null,
    notes: null,
  });
  assert.equal(emptyName.success, false);
});

test("enforces per-user rate limit", () => {
  const userId = `test-user-${Date.now()}`;
  for (let i = 0; i < 3; i++) {
    assert.equal(checkVoiceRateLimit(userId, 3, 60_000).allowed, true);
  }
  const blocked = checkVoiceRateLimit(userId, 3, 60_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
});
