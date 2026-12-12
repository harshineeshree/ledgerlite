// Unit tests for the frontend's pure logic. Run: node --test tests/js/*.test.js
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  categoryBreakdown,
  currencySymbol,
  describeExpense,
  formatDay,
  formatMoney,
  formatShare,
  monthKey,
  monthLabel,
  sortExpenses,
  todayISO,
  validateExpense,
} from "../../app/static/ledger.js";

describe("money", () => {
  test("formats in the given currency and locale", () => {
    assert.equal(formatMoney(1234.5, "INR", "en-IN"), "₹1,234.50");
    assert.equal(formatMoney(1234.5, "USD", "en-US"), "$1,234.50");
  });

  test("uses Indian digit grouping for lakhs", () => {
    assert.equal(formatMoney(123456, "INR", "en-IN"), "₹1,23,456.00");
  });

  test("finds the currency symbol for the amount field", () => {
    assert.equal(currencySymbol("INR", "en-IN"), "₹");
    assert.equal(currencySymbol("EUR", "en-IE"), "€");
  });
});

describe("dates", () => {
  test("month key and today use the local calendar, not UTC", () => {
    const lateOnNewYearsEve = new Date(2026, 11, 31, 23, 59);
    assert.equal(monthKey(lateOnNewYearsEve), "2026-12");
    assert.equal(todayISO(lateOnNewYearsEve), "2026-12-31");
    assert.equal(todayISO(new Date(2026, 0, 5)), "2026-01-05");
  });

  test("labels a month by name", () => {
    assert.equal(monthLabel("2026-12", "en-GB"), "December 2026");
    assert.equal(monthLabel("2027-01", "en-GB"), "January 2027");
  });

  test("formats a stored date without shifting it a day", () => {
    assert.equal(formatDay("2026-01-01", "en-GB"), "1 Jan 2026");
    assert.equal(formatDay("2026-12-12", "en-GB"), "12 Dec 2026");
  });
});

describe("sortExpenses", () => {
  const list = [
    { id: 1, date: "2026-12-01" },
    { id: 2, date: "2026-12-09" },
    { id: 3, date: "2026-12-01" },
    { id: 4, date: "2026-11-30" },
  ];

  test("puts the newest date first, then the latest added", () => {
    assert.deepEqual(sortExpenses(list).map((e) => e.id), [2, 3, 1, 4]);
  });

  test("leaves the input list in place", () => {
    sortExpenses(list);
    assert.deepEqual(list.map((e) => e.id), [1, 2, 3, 4]);
  });
});

describe("validateExpense", () => {
  const ok = { amount: "250", category: "Food", date: "2026-12-12", description: "Lunch" };

  test("turns form text into an API payload", () => {
    assert.deepEqual(validateExpense(ok), {
      ok: true,
      value: { amount: 250, category: "Food", date: "2026-12-12", description: "Lunch" },
    });
  });

  test("trims text and accepts thousands separators", () => {
    const r = validateExpense({ amount: " 1,250.50 ", category: "  Rent ", date: "2026-12-01", description: "  " });
    assert.deepEqual(r.value, { amount: 1250.5, category: "Rent", date: "2026-12-01", description: "" });
  });

  test("accepts an amount written without a leading zero", () => {
    assert.equal(validateExpense({ ...ok, amount: ".5" }).value?.amount, 0.5);
  });

  test("reuses the spelling of a category that already exists", () => {
    const r = validateExpense({ ...ok, category: "food" }, ["Food", "Travel"]);
    assert.equal(r.value.category, "Food");
  });

  for (const [amount, message] of [
    ["", "Enter an amount, like 250 or 99.50."],
    ["abc", "Enter an amount, like 250 or 99.50."],
    ["12abc", "Enter an amount, like 250 or 99.50."],
    ["0", "Enter an amount greater than 0."],
    ["-5", "Enter an amount greater than 0."],
    ["1.234", "Use at most 2 decimal places."],
  ]) {
    test(`rejects amount ${JSON.stringify(amount)}`, () => {
      const r = validateExpense({ ...ok, amount });
      assert.equal(r.ok, false);
      assert.deepEqual(r.errors, { amount: message });
    });
  }

  test("needs a category", () => {
    assert.deepEqual(validateExpense({ ...ok, category: "   " }).errors, { category: "Enter a category, like Food." });
  });

  for (const date of ["", "12/12/2026", "2026-02-30"]) {
    test(`rejects date ${JSON.stringify(date)}`, () => {
      assert.deepEqual(validateExpense({ ...ok, date }).errors, { date: "Pick a date." });
    });
  }

  test("reports every bad field at once", () => {
    const r = validateExpense({ amount: "", category: "", date: "", description: "" });
    assert.deepEqual(Object.keys(r.errors).sort(), ["amount", "category", "date"]);
  });
});

describe("categoryBreakdown", () => {
  test("ranks categories by amount, with share of total and bar width against the largest", () => {
    assert.deepEqual(categoryBreakdown({ Food: 50, Rent: 100, Travel: 50 }), [
      { category: "Rent", amount: 100, share: 0.5, width: 1 },
      { category: "Food", amount: 50, share: 0.25, width: 0.5 },
      { category: "Travel", amount: 50, share: 0.25, width: 0.5 },
    ]);
  });

  test("is empty when nothing was spent", () => {
    assert.deepEqual(categoryBreakdown({}), []);
  });

  test("formats shares as whole percentages, never rounding a real share to 0%", () => {
    assert.equal(formatShare(0.42), "42%");
    assert.equal(formatShare(1), "100%");
    assert.equal(formatShare(0.004), "<1%");
  });
});

test("describes an expense in words for dialogs and screen readers", () => {
  const e = { id: 7, amount: 250, category: "Food", date: "2026-12-12", description: "Lunch" };
  assert.equal(describeExpense(e, "INR", "en-IN"), "Lunch, ₹250.00 on 12 Dec 2026");
  assert.equal(describeExpense({ ...e, description: "" }, "INR", "en-IN"), "Food, ₹250.00 on 12 Dec 2026");
});
