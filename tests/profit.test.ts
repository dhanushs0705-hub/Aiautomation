import test from "node:test";
import assert from "node:assert/strict";
import { rupeesToPaise, paiseToRupees } from "../src/lib/ledger-calc";
import {
  computeProfitSummary,
  resolveProfitDateRange,
} from "../src/lib/profit-calc";

test("DONE WHEN: Invest ₹10,000, buy 100@₹50, sell 40@₹80, ₹200 expense => Rev ₹3,200, GP ₹1,200, NP ₹1,000, ROI 10%", () => {
  const result = computeProfitSummary({
    capitalTransactions: [
      {
        tx_type: "investment",
        amount_paise: rupeesToPaise(10000),
        entry_date: "2026-12-01",
      },
    ],
    // Buying 100 items at ₹50 is stock (not an expense until sold);
    // selling 40 at ₹80 (excluding GST) with cost snapshot ₹50/unit:
    invoices: [
      {
        invoice_number: "INV-0001",
        invoice_date: "2026-12-10",
        subtotal: 3200, // 40 * 80
        items: [
          {
            name: "Notebook",
            qty: 40,
            unit_price: 80,
            line_total: 3200,
            cost_price_paise: rupeesToPaise(50),
          },
        ],
      },
    ],
    expenses: [
      {
        category: "Transport",
        amount_paise: rupeesToPaise(200),
        entry_date: "2026-12-10",
      },
    ],
  });

  assert.equal(paiseToRupees(result.totalInvestedPaise), 10000);
  assert.equal(paiseToRupees(result.revenuePaise), 3200);
  assert.equal(paiseToRupees(result.cogsPaise), 2000);
  assert.equal(paiseToRupees(result.grossProfitPaise), 1200);
  assert.equal(paiseToRupees(result.expensesPaise), 200);
  assert.equal(paiseToRupees(result.netProfitPaise), 1000);
  assert.equal(result.roiPercent, 10);
  assert.equal(result.netMarginPercent, 31.25);
  assert.equal(result.missingCostItems.length, 0);
});

test("withdrawals and loan repayments reduce net invested without counting as expenses", () => {
  const result = computeProfitSummary({
    capitalTransactions: [
      { tx_type: "investment", amount_paise: 1000000, entry_date: "2026-12-01" },
      { tx_type: "withdrawal", amount_paise: 250000, entry_date: "2026-12-05" },
      { tx_type: "loan_repayment", amount_paise: 150000, entry_date: "2026-12-06" },
    ],
    invoices: [
      {
        invoice_number: "INV-0002",
        invoice_date: "2026-12-10",
        subtotal: 5000,
        items: [{ name: "Item", qty: 10, unit_price: 500, line_total: 5000, cost_price_paise: 30000 }],
      },
    ],
    expenses: [],
  });

  assert.equal(paiseToRupees(result.netInvestedPaise), 6000);
  assert.equal(result.expensesPaise, 0);
  assert.equal(paiseToRupees(result.netProfitPaise), 2000);
});

test("handles losses, zero revenue/investment, and missing cost price warnings safely", () => {
  const zeroRes = computeProfitSummary({
    capitalTransactions: [],
    invoices: [],
    expenses: [{ category: "Rent", amount_paise: 50000, entry_date: "2026-12-01" }],
  });

  assert.equal(paiseToRupees(zeroRes.netProfitPaise), -500);
  assert.equal(zeroRes.netMarginPercent, 0);
  assert.equal(zeroRes.roiPercent, 0);

  const missingCostRes = computeProfitSummary({
    capitalTransactions: [],
    invoices: [
      {
        invoice_number: "INV-0003",
        invoice_date: "2026-12-15",
        subtotal: 1000,
        items: [{ name: "Custom Item", qty: 2, unit_price: 500, line_total: 1000 }],
      },
    ],
    expenses: [],
  });

  assert.equal(missingCostRes.missingCostItems.length, 1);
  assert.equal(missingCostRes.missingCostItems[0].item_name, "Custom Item");
});

test("resolveProfitDateRange computes Indian FY April to March accurately", () => {
  const fyJan = resolveProfitDateRange("fy", null, null, new Date("2026-01-15T00:00:00Z"));
  assert.deepEqual(fyJan, { startDate: "2025-04-01", endDate: "2026-03-31" });

  const fyDec = resolveProfitDateRange("fy", null, null, new Date("2026-12-30T00:00:00Z"));
  assert.deepEqual(fyDec, { startDate: "2026-04-01", endDate: "2027-03-31" });
});
