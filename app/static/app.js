// The ledgerlite page: talks to the JSON API on the same server and renders the ledger.
// Pure logic (formatting, validation, summary maths) lives in ledger.js and is unit-tested.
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
} from "./ledger.js";

const CURRENCY = "INR"; // any ISO 4217 code, e.g. "USD" or "EUR"
const LOCALE = undefined; // undefined: the browser's own language settings

const byId = (id) => document.getElementById(id);

const el = {
  loadError: byId("load-error"),
  retry: byId("retry-button"),
  form: byId("expense-form"),
  currencySymbol: byId("currency-symbol"),
  categoryOptions: byId("category-options"),
  submit: byId("add-button"),
  formError: byId("form-error"),
  month: byId("summary-month"),
  total: byId("summary-total"),
  note: byId("summary-note"),
  breakdown: byId("summary-breakdown"),
  bars: byId("summary-bars"),
  summaryEmpty: byId("summary-empty"),
  expensesHeading: byId("expenses-heading"),
  count: byId("expense-count"),
  table: byId("expense-table"),
  rows: byId("expense-rows"),
  empty: byId("expense-empty"),
  dialog: byId("delete-dialog"),
  deleteDetail: byId("delete-detail"),
  toast: byId("toast"),
  search: byId("search"),
};

const fields = {
  amount: byId("amount"),
  category: byId("category"),
  date: byId("date"),
  description: byId("description"),
};

const fieldErrors = {
  amount: byId("amount-error"),
  category: byId("category-error"),
  date: byId("date-error"),
};

const TRASH_ICON =
  '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" ' +
  'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.7 10.1a1.5 1.5 0 0 0 1.5 1.4h4.6' +
  'a1.5 1.5 0 0 0 1.5-1.4l.7-10.1M8.5 8.5v5.5M11.5 8.5v5.5"/></svg>';

const state = { expenses: [], categories: [], month: monthKey(new Date()), pendingDelete: null, search: "" };

class ApiError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function api(method, path, body) {
  const init = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);
  if (!res.ok) throw new ApiError(res.status);
  return res.status === 204 ? null : res.json();
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const money = (amount) => formatMoney(amount, CURRENCY, LOCALE);
const describe = (expense) => describeExpense(expense, CURRENCY, LOCALE);

// Rendering

function expenseRow(expense) {
  const tr = make("tr");
  tr.dataset.id = String(expense.id);
  const day = formatDay(expense.date, LOCALE);

  const desc = make("td", "desc");
  desc.append(
    expense.description
      ? make("span", "desc-text", expense.description)
      : make("span", "desc-text is-empty", "No description"),
    make("span", "row-meta", `${day}, ${expense.category}`),
  );

  const category = make("td", "category");
  category.append(make("span", "tag", expense.category));

  const remove = make("button", "icon-button");
  remove.type = "button";
  remove.title = "Delete";
  remove.setAttribute("aria-label", `Delete ${describe(expense)}`);
  remove.innerHTML = TRASH_ICON; // a fixed string, never user data
  remove.addEventListener("click", () => askToDelete(expense));
  const actions = make("td", "actions");
  actions.append(remove);

  tr.append(make("td", "date", day), desc, category, make("td", "amount", money(expense.amount)), actions);
  return tr;
}

function renderExpenses() {
  const n = state.expenses.length;
  el.rows.replaceChildren(...state.expenses.map(expenseRow));
  el.table.hidden = n === 0;
  el.empty.hidden = n > 0;
  if (n === 0) {
    if (state.search) {
      el.empty.replaceChildren(
        make("p", "empty-title", `No expenses match ${state.search}`),
      );
    } else {
      el.empty.replaceChildren(
        make("p", "empty-title", "No expenses yet"),
        make("p", undefined, "Add your first one with the form, and it shows up here."),
      );
    }
  }
  el.count.textContent = n ? `${n} ${n === 1 ? "expense" : "expenses"}` : "";
}

function renderCategories() {
  el.categoryOptions.replaceChildren(
    ...state.categories.map((c) => {
      const option = make("option");
      option.value = c;
      return option;
    }),
  );
}

function barRow(row, label) {
  const li = make("li", "bar");
  const value = money(row.amount);
  const share = formatShare(row.share);
  li.title = `${row.category}: ${value}, ${share} of ${label}`;

  const figures = make("span", "bar-value", value);
  figures.append(make("span", "bar-share", share));

  const track = make("span", "bar-track");
  track.setAttribute("aria-hidden", "true");
  const fill = make("span", "bar-fill");
  fill.style.width = `${(row.width * 100).toFixed(2)}%`;
  track.append(fill);

  li.append(make("span", "bar-label", row.category), figures, track);
  return li;
}

function renderSummary(summary) {
  const label = monthLabel(state.month, LOCALE);
  const rows = categoryBreakdown(summary.by_category);
  el.month.textContent = label;
  el.total.textContent = money(summary.total);
  el.note.textContent = rows.length
    ? `spent across ${rows.length} ${rows.length === 1 ? "category" : "categories"}`
    : "spent so far";
  el.bars.replaceChildren(...rows.map((row) => barRow(row, label)));
  el.breakdown.hidden = rows.length === 0;
  el.summaryEmpty.hidden = rows.length > 0;
  el.summaryEmpty.textContent = `Nothing spent in ${label} yet. Expenses you add for this month show up here.`;
}

async function refresh() {
  const query = state.search ? `?q=${encodeURIComponent(state.search)}` : "";
  const [list, categories, summary] = await Promise.all([
    api("GET", `/expenses${query}`),
    api("GET", "/categories"),
    api("GET", `/summary?month=${state.month}`),
  ]);
  state.expenses = sortExpenses(list);
  state.categories = categories;
  renderExpenses();
  renderCategories();
  renderSummary(summary);
}

async function load() {
  try {
    await refresh();
    el.loadError.hidden = true;
  } catch (err) {
    console.error(err);
    el.loadError.hidden = false;
  }
}

// Toast

let toastTimer;

function toast(message) {
  el.toast.textContent = message;
  el.toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("is-visible"), 4000);
}

// Adding

const readForm = () => Object.fromEntries(Object.entries(fields).map(([name, input]) => [name, input.value]));

function showError(name, message) {
  fieldErrors[name].textContent = message ?? "";
  fieldErrors[name].hidden = !message;
  if (message) fields[name].setAttribute("aria-invalid", "true");
  else fields[name].removeAttribute("aria-invalid");
}

for (const name of Object.keys(fieldErrors)) {
  const input = fields[name];
  // errors clear as soon as you type, and show again only once you leave a field you changed
  input.addEventListener("input", () => {
    input.dataset.edited = "true";
    showError(name, null);
  });
  input.addEventListener("blur", () => {
    if (input.dataset.edited) showError(name, validateExpense(readForm(), state.categories).errors?.[name]);
  });
}

function setBusy(busy) {
  el.submit.disabled = busy;
  el.submit.textContent = busy ? "Adding…" : "Add expense";
}

el.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  el.formError.hidden = true;
  const result = validateExpense(readForm(), state.categories);
  for (const name of Object.keys(fieldErrors)) showError(name, result.errors?.[name]);
  if (!result.ok) {
    fields[Object.keys(result.errors)[0]].focus();
    return;
  }

  setBusy(true);
  let created;
  try {
    created = await api("POST", "/expenses", result.value);
  } catch (err) {
    el.formError.textContent =
      err instanceof ApiError
        ? "The server didn't accept this expense. Check the amount, category and date, then try again."
        : "Couldn't reach the server. Check that ledgerlite is running, then try again.";
    el.formError.hidden = false;
    return;
  } finally {
    setBusy(false);
  }

  // keep the date: expenses usually come in batches for the same day
  for (const name of ["amount", "category", "description"]) fields[name].value = "";
  for (const input of Object.values(fields)) delete input.dataset.edited;
  fields.amount.focus();
  toast(`Added ${describe(created)}.`);
  await load();
  el.rows.querySelector(`tr[data-id="${created.id}"]`)?.classList.add("is-new");
});

// Deleting

function askToDelete(expense) {
  state.pendingDelete = expense;
  el.deleteDetail.textContent = `${describe(expense)} will be removed. This can't be undone.`;
  el.dialog.returnValue = "";
  el.dialog.showModal();
}

el.dialog.addEventListener("close", async () => {
  const expense = state.pendingDelete;
  state.pendingDelete = null;
  if (el.dialog.returnValue !== "delete" || !expense) return;

  const index = state.expenses.findIndex((e) => e.id === expense.id);
  try {
    await api("DELETE", `/expenses/${expense.id}`);
  } catch {
    toast("Couldn't delete that expense. Check that ledgerlite is running, then try again.");
    return;
  }
  toast(`Deleted ${describe(expense)}.`);
  await load();
  // keep keyboard users in place: focus the row that moved up into the deleted one's spot
  const buttons = el.rows.querySelectorAll(".icon-button");
  (buttons[Math.min(index, buttons.length - 1)] ?? el.expensesHeading).focus();
});

// Start

el.currencySymbol.textContent = currencySymbol(CURRENCY, LOCALE);
fields.date.value = todayISO(new Date());
el.retry.addEventListener("click", load);
el.search.addEventListener("input", async () => {
  state.search = el.search.value;
  await load();
});
load();
