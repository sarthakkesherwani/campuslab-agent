"use strict";

const byId = (id) => document.getElementById(id);
const form = byId("review-form");
const fields = byId("request-fields");
const scenarioSelect = byId("scenario");
const purposeInput = byId("purpose");
const budgetInput = byId("budget");
const planRows = byId("plans");
const addButton = byId("add-plan");
const resultBody = byId("result-body");
const resultPanel = document.querySelector(".result-panel");
const resultHint = byId("result-hint");
const tabs = [...byId("result-tabs").querySelectorAll("button")];
const download = byId("download");
const maxPlans = 6;
const state = { scenarios: {}, catalog: new Map(), report: null, tab: "decision" };

const formatCurrency = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 0,
});
const money = (number) => formatCurrency.format(number);

const scenarioLabels = {
  "developer-tools": "Developer tools",
  "tight-budget": "Over the budget",
  "cloud-data-review": "Cloud workspace sign-off",
  "budget-owner-review": "Budget owner sign-off",
  "seat-shortage": "Seat shortage",
  "unknown-plan": "Unknown vendor plan",
};
const verdicts = {
  ready_for_review: ["Ready for review", "✓", "positive"],
  approval_required: ["Human sign-off required", "!", "warning"],
  over_budget: ["Over budget", "↑", "danger"],
  needs_information: ["More information needed", "?", "neutral"],
  incomplete_review: ["Review incomplete", "…", "neutral"],
};

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function showError(message) {
  const error = byId("form-error");
  error.textContent = message;
  error.hidden = !message;
}

async function jsonRequest(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error || "The demo server is unavailable. Please try again.");
  }
  return data;
}

function updateRowControls() {
  addButton.disabled = planRows.childElementCount >= maxPlans;
  for (const button of planRows.querySelectorAll(".remove")) {
    button.disabled = planRows.childElementCount < 2;
  }
}

function addRow(code = "", count = 1) {
  const row = element("div", undefined, "row");
  const codeLabel = element("label", "Plan code");
  const sku = element("input");
  sku.className = "sku";
  sku.value = code;
  sku.placeholder = "e.g. IDE-EDU";
  sku.required = true;
  sku.maxLength = 24;
  sku.setAttribute("list", "catalog-options");
  sku.setAttribute("spellcheck", "false");
  sku.setAttribute("autocapitalize", "characters");
  const hint = element("small");
  const updateHint = () => {
    const plan = state.catalog.get(sku.value.trim().toUpperCase());
    hint.textContent = plan ? `${money(plan.unit_inr)}/seat per year · ${plan.available_seats} available` : "";
    hint.hidden = !plan;
  };
  sku.addEventListener("input", updateHint);
  codeLabel.append(sku, hint);

  const countLabel = element("label", "Seats");
  const seats = element("input");
  seats.className = "seats";
  seats.type = "number";
  seats.min = 1;
  seats.max = 100;
  seats.step = 1;
  seats.required = true;
  seats.value = count;
  countLabel.append(seats);

  const remove = element("button", "×", "remove");
  remove.type = "button";
  remove.setAttribute("aria-label", "Remove plan");
  remove.addEventListener("click", () => {
    row.remove();
    updateRowControls();
    markEdited();
    addButton.focus();
  });
  row.append(codeLabel, countLabel, remove);
  planRows.append(row);
  updateHint();
  updateRowControls();
  return sku;
}

function loadScenario(name) {
  const example = state.scenarios[name];
  if (!example) return;
  purposeInput.value = example.purpose;
  budgetInput.value = example.budget_inr;
  planRows.replaceChildren();
  for (const [code, count] of Object.entries(example.items)) addRow(code, count);
  showError("");
  clearResult("Example loaded. Run review to see the result.");
}

function clearResult(message) {
  state.report = null;
  resultBody.hidden = true;
  download.disabled = true;
  resultHint.textContent = message;
}

function markEdited() {
  scenarioSelect.value = "";
  showError("");
  clearResult("Request updated. Run review to see the result.");
}

function renderDetail() {
  const container = byId("result-detail");
  container.replaceChildren();
  const { report, tab } = state;
  if (!report) return;

  if (tab === "evidence") {
    const evidence = element("div", undefined, "evidence");
    for (const document of report.evidence) {
      const card = element("article");
      const title = element("h3");
      title.append(element("span", document.id, "code"), document.title);
      card.append(title, element("p", document.excerpt));
      evidence.append(card);
    }
    container.append(evidence);
    return;
  }

  if (tab === "trace") {
    const trace = element("ol", undefined, "trace");
    report.trace.forEach((step, index) => {
      const item = element("li");
      const details = element("details");
      const summary = element("summary");
      const label = `${step.tool} ${JSON.stringify(step.arguments)}`;
      summary.append(element("span", String(index + 1).padStart(2, "0")), label);
      details.append(summary, element("pre", JSON.stringify(step.result, null, 2)));
      item.append(details);
      trace.append(item);
    });
    container.append(trace);
    return;
  }

  const reasons = element("ul", undefined, "reasons");
  for (const reason of report.reasons) reasons.append(element("li", reason));
  container.append(element("h3", "Why this result"), reasons);
  if (!report.budget) {
    container.append(element("p", "A cost estimate is available once every plan has a catalog match.", "cost-description"));
    return;
  }
  const lines = element("ul", undefined, "cost-lines");
  for (const line of report.budget.lines) {
    const item = element("li");
    item.append(
      element("span", `${line.sku} · ${line.quantity} × ${money(line.unit_inr)}`),
      element("strong", money(line.subtotal_inr)),
    );
    lines.append(item);
  }
  container.append(element("h3", "Annual cost by plan"), lines);
}

function renderReport(report, submittedBudget) {
  state.report = report;
  const [title, symbol, tone] = verdicts[report.status];
  byId("verdict").style.setProperty("--tone", `var(--${tone})`);
  byId("verdict-symbol").textContent = symbol;
  byId("verdict-title").textContent = title;
  resultHint.textContent = report.purpose;
  const budget = report.budget;
  const metrics = byId("metrics");
  metrics.replaceChildren();
  const amounts = [
    ["Annual cost", budget ? money(budget.total_inr) : "—"],
    ["Budget", money(submittedBudget)],
    [budget?.remaining_inr < 0 ? "Over budget" : "Remaining", budget ? money(Math.abs(budget.remaining_inr)) : "—"],
  ];
  for (const [label, amount] of amounts) {
    const metric = element("div", undefined, "metric");
    metric.append(element("span", label), element("strong", amount));
    metrics.append(metric);
  }
  const track = byId("budget-bar");
  track.hidden = !budget;
  if (budget) {
    const bar = track.firstElementChild;
    bar.style.width = `${Math.min(100, (100 * budget.total_inr) / submittedBudget)}%`;
    bar.style.backgroundColor = budget.remaining_inr < 0 ? "var(--danger)" : "var(--accent)";
  }
  resultBody.hidden = false;
  download.disabled = false;
  renderDetail();
}

async function runReview() {
  const items = Object.create(null);
  for (const row of planRows.children) {
    const code = row.querySelector(".sku").value.trim().toUpperCase();
    if (!/^[A-Z0-9-]{2,24}$/.test(code)) {
      showError("Use 2–24 letters, numbers, or hyphens in each plan code.");
      return;
    }
    if (Object.hasOwn(items, code)) {
      showError(`Combine the seats for ${code} in one row.`);
      return;
    }
    items[code] = row.querySelector(".seats").valueAsNumber;
  }

  const request = { purpose: purposeInput.value, budget_inr: budgetInput.valueAsNumber, items };
  showError("");
  clearResult("Checking the catalog, budget, and policies…");
  fields.disabled = true;
  resultPanel.setAttribute("aria-busy", "true");
  try {
    const report = await jsonRequest("/api/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    renderReport(report, request.budget_inr);
  } catch (error) {
    showError(error.message);
    resultHint.textContent = "Review unavailable. Check the request and try again.";
  } finally {
    fields.disabled = false;
    resultPanel.setAttribute("aria-busy", "false");
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  runReview();
});
form.addEventListener("input", (event) => {
  if (event.target !== scenarioSelect) markEdited();
});
scenarioSelect.addEventListener("change", () => loadScenario(scenarioSelect.value));
addButton.addEventListener("click", () => {
  if (planRows.childElementCount >= maxPlans) return;
  addRow().focus();
  markEdited();
});
for (const tab of tabs) {
  tab.addEventListener("click", () => {
    state.tab = tab.dataset.panel;
    for (const button of tabs) button.setAttribute("aria-pressed", String(button === tab));
    renderDetail();
  });
}
download.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state.report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = "campuslab-review.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

async function start() {
  try {
    const config = await jsonRequest("/api/demo");
    state.scenarios = config.scenarios;
    for (const plan of config.catalog) {
      state.catalog.set(plan.sku, plan);
      const option = element("option", plan.name);
      option.value = plan.sku;
      byId("catalog-options").append(option);
    }
    scenarioSelect.replaceChildren(new Option("Custom request", ""));
    for (const name of Object.keys(state.scenarios)) {
      scenarioSelect.add(new Option(scenarioLabels[name] || name, name));
    }
    scenarioSelect.value = "developer-tools";
    loadScenario(scenarioSelect.value);
    await runReview();
  } catch (error) {
    showError(error.message);
    resultHint.textContent = "The demo could not load. Refresh this page to retry.";
    resultPanel.setAttribute("aria-busy", "false");
  }
}

start();
