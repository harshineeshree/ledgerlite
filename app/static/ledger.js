// Pure logic for the ledgerlite page: formatting, validation and summary maths.
// No DOM and no network here, so Node can unit-test it (tests/js/ledger.test.js).

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const AMOUNT = /^(\d+(\.\d*)?|\.\d+)$/;

const pad = (n) => String(n).padStart(2, "0");

/** Parse "YYYY-MM-DD" as a local calendar day, or null if it is not a real date. */
function parseDay(iso) {
  const m = ISO_DAY.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(y, mo - 1, d);
  return day.getFullYear() === y && day.getMonth() === mo - 1 && day.getDate() === d ? day : null;
}

export function formatMoney(amount, currency, locale) {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
}

export function currencySymbol(currency, locale) {
  const parts = new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(0);
  return parts.find((p) => p.type === "currency")?.value ?? currency;
}

export function monthKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function todayISO(date) {
  return `${monthKey(date)}-${pad(date.getDate())}`;
}

export function monthLabel(key, locale) {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
}

export function formatDay(iso, locale) {
  const day = parseDay(iso);
  return day ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(day) : iso;
}

/** Newest date first; on the same day, the most recently added first. Returns a new array. */
export function sortExpenses(list) {
  return [...list].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
}

/**
 * Check the add-expense form's raw text and build the API payload.
 * Returns {ok: true, value} or {ok: false, errors: {field: message}}.
 */
export function validateExpense(fields, categories = []) {
  const errors = {};

  const rawAmount = String(fields.amount ?? "").replace(/[,\s]/g, "");
  let amount = Number.NaN;
  if (!AMOUNT.test(rawAmount.replace(/^-/, ""))) {
    errors.amount = "Enter an amount, like 250 or 99.50.";
  } else if ((amount = Number(rawAmount)) <= 0) {
    errors.amount = "Enter an amount greater than 0.";
  } else if ((rawAmount.split(".")[1] ?? "").length > 2) {
    errors.amount = "Use at most 2 decimal places.";
  }

  let category = String(fields.category ?? "").trim();
  if (!category) {
    errors.category = "Enter a category, like Food.";
  } else {
    category = categories.find((c) => c.toLowerCase() === category.toLowerCase()) ?? category;
  }

  const date = String(fields.date ?? "");
  if (!parseDay(date)) errors.date = "Pick a date.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { amount, category, date, description: String(fields.description ?? "").trim() } };
}

/** Rank a summary's by_category map: share of the month's total, bar width against the largest. */
export function categoryBreakdown(byCategory) {
  const rows = Object.entries(byCategory).map(([category, amount]) => ({ category, amount }));
  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  const largest = Math.max(0, ...rows.map((r) => r.amount));
  return rows
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category))
    .map((r) => ({ ...r, share: total ? r.amount / total : 0, width: largest ? r.amount / largest : 0 }));
}

export function formatShare(share) {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

export function describeExpense(e, currency, locale) {
  return `${e.description || e.category}, ${formatMoney(e.amount, currency, locale)} on ${formatDay(e.date, locale)}`;
}
