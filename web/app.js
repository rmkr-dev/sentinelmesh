const $ = (id) => document.getElementById(id);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}
function safeHttpUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return trimmed;
    }
  } catch {
    return "";
  }
  return "";
}

function formatNumber(value, digits) {
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(digits) : "0" + (digits > 0 ? "." + "0".repeat(digits) : "");
}
let selected = null;

function authHeaders(extra) {
  const headers = Object.assign({}, extra || {});
  const token = sessionStorage.getItem("platformToken");
  if (token) headers.Authorization = "Bearer " + token;
  return headers;
}

async function api(path, options) {
  const opts = Object.assign({}, options || {});
  opts.headers = authHeaders(opts.headers);
  const res = await fetch(path, opts);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  const type = res.headers.get("content-type") || "";
  if (type.includes("json")) return res.json();
  return res.text();
}

function badge(text) {
  const safe = escapeHTML(text || "unknown");
  return `<span class="badge ${safe}">${safe}</span>`;
}

function bindToken() {
  const input = $("token");
  if (!input) return;
  input.value = sessionStorage.getItem("platformToken") || "";
  input.addEventListener("change", () => {
    const value = input.value.trim();
    if (value) sessionStorage.setItem("platformToken", value);
    else sessionStorage.removeItem("platformToken");
    refresh().catch((err) => console.error(err));
  });
}

async function loadMeta() {
  const meta = await api("/api/v1/meta");
  const grafanaUrl = safeHttpUrl(meta.grafana_url);
  if (grafanaUrl) $("grafana").href = grafanaUrl;
  const jaegerUrl = safeHttpUrl(meta.jaeger_url);
  if (jaegerUrl) $("jaeger").href = jaegerUrl;
}

function renderSLOsTable(results) {
  const rows = (results || []).map((r) => `<tr>
    <td>${escapeHTML(r.service)}</td><td>${escapeHTML(r.slo)}</td><td>${escapeHTML(r.window)}</td>
    <td>${formatNumber(r.current, 3)}%</td><td>${escapeHTML(r.target)}%</td>
    <td>${formatNumber(r.burn_rate, 2)}</td>
    <td>${formatNumber(r.error_budget_remaining, 1)}%</td>
    <td>${badge(r.status)}</td></tr>`).join("");
  return `<table><thead><tr><th>Service</th><th>SLO</th><th>Window</th><th>SLI</th><th>Target</th><th>Burn</th><th>Budget left</th><th>Status</th></tr></thead><tbody>${rows || "<tr><td colspan='8'>No evaluations yet. Traffic and a tick are required.</td></tr>"}</tbody></table>`;
}

async function loadSLOs() {
  const data = await api("/api/v1/slos");
  $("slos").innerHTML = renderSLOsTable(data.results);
}

function renderIncidentsList(items) {
  return (items || []).map((inc) => `<button class="incident" data-id="${escapeHTML(inc.incident_id)}">
    <strong>${escapeHTML(inc.incident_id)}</strong> ${badge(inc.severity)} ${badge(inc.status)}<br/>
    <span class="muted">${escapeHTML(inc.service)} — ${escapeHTML(inc.title)}</span>
  </button>`).join("") || "<p class='muted'>No incidents.</p>";
}

async function loadIncidents() {
  const data = await api("/api/v1/incidents");
  $("incidents").innerHTML = renderIncidentsList(data.incidents);
  for (const button of $("incidents").querySelectorAll("button")) {
    button.onclick = () => show(button.dataset.id);
  }
}

function renderFaultButtons(catalog, enabledSet) {
  return (catalog || []).map((f) => {
    const isOn = enabledSet.has(f.name);
    const safeName = escapeHTML(f.name);
    return `<button data-fault="${safeName}" data-on="${isOn}">${isOn ? "Disable" : "Enable"} ${safeName}</button>`;
  }).join("");
}

async function loadFaults() {
  const data = await api("/api/v1/demo/faults");
  const enabled = new Set((data.faults || []).filter((f) => f.enabled).map((f) => f.name));
  $("faults").innerHTML = renderFaultButtons(data.catalog, enabled);
  for (const button of $("faults").querySelectorAll("button")) {
    button.onclick = async () => {
      const name = button.dataset.fault;
      if (button.dataset.on === "true") {
        await api(`/api/v1/demo/faults/${encodeURIComponent(name)}`, { method: "DELETE" });
      } else {
        await api("/api/v1/demo/faults", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      }
      await refresh();
    };
  }
}

function renderIncidentGrades(inc) {
  const label = inc.analysis ? inc.analysis.confidence_label : "insufficient_evidence";
  const ai = inc.analysis ? inc.analysis.ai_status : "not_requested";
  return `${badge(inc.severity)} ${badge(inc.status)} ${badge(label)} <span class="muted">AI ${escapeHTML(ai)}</span>`;
}

async function show(id) {
  selected = id;
  const inc = await api(`/api/v1/incidents/${encodeURIComponent(id)}`);
  $("detail").hidden = false;
  $("detail-title").textContent = `${inc.incident_id} · ${inc.service}`;
  $("grades").innerHTML = renderIncidentGrades(inc);
  $("summary").textContent = inc.summary || "No summary recorded.";
  $("timeline").innerHTML = (inc.events || []).map((e) => `<li><code>${escapeHTML(e.at)}</code> ${escapeHTML(e.kind)} — ${escapeHTML(e.message)}</li>`).join("");
  $("hypotheses").innerHTML = ((inc.analysis && inc.analysis.hypotheses) || []).map((h) => `<p>${badge(h.grade)} ${h.ai_generated ? badge("ai_generated") : ""} ${escapeHTML(h.statement)} <span class="muted">${escapeHTML(h.rationale || "")}</span></p>`).join("") || "<p class='muted'>No hypotheses.</p>";
  $("evidence").innerHTML = ((inc.analysis && inc.analysis.evidence) || []).map((e) => `<li>${badge(e.grade)} <strong>${escapeHTML(e.kind)}</strong> ${escapeHTML(e.summary)}</li>`).join("") || "<li>No evidence.</li>";
  $("postmortem-body").textContent = "";
}

async function refresh() {
  await Promise.all([loadSLOs(), loadIncidents(), loadFaults()]);
  if (selected) await show(selected);
}

if (typeof document !== "undefined") {
  $("analyze").onclick = async () => {
    if (!selected) return;
    await api(`/api/v1/incidents/${encodeURIComponent(selected)}/analyze`, { method: "POST" });
    await show(selected);
  };
  $("postmortem").onclick = async () => {
    if (!selected) return;
    $("postmortem-body").textContent = await api(`/api/v1/incidents/${encodeURIComponent(selected)}/postmortem`);
  };

  bindToken();
  loadMeta().catch(() => {});
  refresh().catch((err) => {
    $("slos").textContent = err.message;
  });
  setInterval(() => refresh().catch(() => {}), 10000);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    escapeHTML,
    safeHttpUrl,
    formatNumber,
    badge,
    renderSLOsTable,
    renderIncidentsList,
    renderFaultButtons,
    renderIncidentGrades,
  };
}
