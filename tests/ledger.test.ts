import test from "node:test";
import assert from "node:assert/strict";
import {
  computePartyBalancePaise,
  computeRunningLedger,
  createLedgerEntrySchema,
  getOverdueDays,
  paiseToRupees,
  rupeesToPaise,
} from "../src/lib/ledger-calc";
import type { LedgerEntry, LedgerParty } from "../src/types/database";

const baseParty: LedgerParty = {
  id: "00000000-0000-0000-0000-000000000001",
  user_id: "00000000-0000-0000-0000-000000000099",
  name: "Ramesh Traders",
  type: "customer",
  phone: "9876543210",
  address: null,
  gstin: null,
  opening_balance_paise: 0,
  opening_direction: "you_gave",
  due_date: null,
  is_archived: false,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function makeEntry(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: crypto.randomUUID(),
    user_id: baseParty.user_id,
    party_id: baseParty.id,
    direction: "you_gave",
    amount_paise: 0,
    entry_date: "2026-12-10",
    payment_mode: "cash",
    note: null,
    attachment_url: null,
    entry_kind: "manual",
    linked_created_invoice_id: null,
    linked_uploaded_invoice_id: null,
    status: "active",
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
    ...overrides,
  };
}

test("rupeesToPaise and paiseToRupees avoid floating-point drift", () => {
  assert.equal(rupeesToPaise(1000), 100000);
  assert.equal(rupeesToPaise(19.99), 1999);
  assert.equal(rupeesToPaise("400.50"), 40050);
  assert.equal(paiseToRupees(60000), 600);
});

test("₹1,000 invoice followed by ₹400 partial payment shows ₹600 due", () => {
  const entries: LedgerEntry[] = [
    makeEntry({
      direction: "you_gave",
      amount_paise: rupeesToPaise(1000),
      entry_date: "2026-12-10",
      entry_kind: "invoice_charge",
      created_at: "2026-12-10T09:00:00Z",
    }),
    makeEntry({
      direction: "you_got",
      amount_paise: rupeesToPaise(400),
      entry_date: "2026-12-11",
      payment_mode: "upi",
      entry_kind: "invoice_payment",
      created_at: "2026-12-11T09:00:00Z",
    }),
  ];

  const { balancePaise, totalGavePaise, totalGotPaise } = computePartyBalancePaise(
    baseParty,
    entries
  );
  assert.equal(totalGavePaise, 100000);
  assert.equal(totalGotPaise, 40000);
  assert.equal(balancePaise, 60000);
  assert.equal(paiseToRupees(balancePaise), 600);

  const running = computeRunningLedger(baseParty, entries);
  assert.equal(running[0].runningBalancePaise, 100000);
  assert.equal(running[1].runningBalancePaise, 60000);
});

test("cancelled entries are excluded from balance and running ledger", () => {
  const entries: LedgerEntry[] = [
    makeEntry({
      direction: "you_gave",
      amount_paise: 100000,
      entry_date: "2026-12-10",
      status: "active",
      created_at: "2026-12-10T09:00:00Z",
    }),
    makeEntry({
      direction: "you_got",
      amount_paise: 50000,
      entry_date: "2026-12-11",
      status: "cancelled",
      created_at: "2026-12-11T09:00:00Z",
    }),
    makeEntry({
      direction: "you_got",
      amount_paise: 40000,
      entry_date: "2026-12-12",
      status: "active",
      created_at: "2026-12-12T09:00:00Z",
    }),
  ];

  const { balancePaise } = computePartyBalancePaise(baseParty, entries);
  assert.equal(balancePaise, 60000);

  const running = computeRunningLedger(baseParty, entries);
  assert.equal(running[0].runningBalancePaise, 100000);
  assert.equal(running[1].runningBalancePaise, 100000); // cancelled entry didn't change running balance
  assert.equal(running[2].runningBalancePaise, 60000);
});

test("edited entry amount updates balance accurately", () => {
  const entry = makeEntry({
    direction: "you_gave",
    amount_paise: rupeesToPaise(1000),
  });
  // Simulate edit from ₹1,000 -> ₹1,250
  const edited = { ...entry, amount_paise: rupeesToPaise(1250) };
  const payment = makeEntry({
    direction: "you_got",
    amount_paise: rupeesToPaise(250),
  });

  const { balancePaise } = computePartyBalancePaise(baseParty, [edited, payment]);
  assert.equal(balancePaise, 100000);
});

test("getOverdueDays returns positive days only when receivable is unpaid past due date", () => {
  assert.equal(getOverdueDays("2026-12-01", 50000, "2026-12-11"), 10);
  assert.equal(getOverdueDays("2026-12-01", 0, "2026-12-11"), 0);
  assert.equal(getOverdueDays("2026-12-20", 50000, "2026-12-11"), 0);
});

test("createLedgerEntrySchema rejects non-positive amounts", () => {
  const bad = createLedgerEntrySchema.safeParse({
    party_id: baseParty.id,
    direction: "you_got",
    amount_rupees: -100,
    entry_date: "2026-12-10",
    payment_mode: "upi",
  });
  assert.equal(bad.success, false);
});
