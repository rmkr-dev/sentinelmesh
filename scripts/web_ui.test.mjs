import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  escapeHTML,
  safeHttpUrl,
  formatNumber,
  renderSLOsTable,
  renderIncidentsList,
  renderFaultButtons,
  renderIncidentGrades,
} = require("../web/app.js");

describe("safeHttpUrl", () => {
  it("allows http, https, and single-slash relative URLs", () => {
    assert.equal(safeHttpUrl("https://grafana.example.com/d/1"), "https://grafana.example.com/d/1");
    assert.equal(safeHttpUrl("http://localhost:3000"), "http://localhost:3000");
    assert.equal(safeHttpUrl("/grafana"), "/grafana");
  });

  it("rejects javascript, data, protocol-relative, and malformed URLs", () => {
    assert.equal(safeHttpUrl("javascript:alert(1)"), "");
    assert.equal(safeHttpUrl("data:text/html,<script>alert(1)</script>"), "");
    assert.equal(safeHttpUrl("//evil.example/path"), "");
    assert.equal(safeHttpUrl(""), "");
    assert.equal(safeHttpUrl(null), "");
  });
});

describe("DOM rendering XSS defenses", () => {
  it("escapes target in renderSLOsTable and handles non-finite numbers", () => {
    const html = renderSLOsTable([
      {
        service: "orders",
        slo: "availability",
        window: "5m",
        current: 99.95,
        target: '<img src=x onerror="alert(1)">',
        burn_rate: "not-a-number",
        error_budget_remaining: 80.5,
        status: "healthy",
      },
    ]);
    assert.ok(!html.includes("<img"));
    assert.ok(html.includes(escapeHTML('<img src=x onerror="alert(1)">')));
    assert.ok(html.includes("99.950%"));
    assert.ok(html.includes(formatNumber("not-a-number", 2)));
  });

  it("escapes incident_id attribute in renderIncidentsList", () => {
    const html = renderIncidentsList([
      {
        incident_id: 'inc-1" onclick="alert(1)',
        severity: "sev1",
        status: "open",
        service: "orders",
        title: "Latency spike",
      },
    ]);
    assert.ok(!html.includes('" onclick="alert(1)'));
    assert.ok(html.includes('data-id="inc-1&quot; onclick=&quot;alert(1)"'));
  });

  it("escapes fault name in renderFaultButtons", () => {
    const html = renderFaultButtons(
      [{ name: 'bad<script>"fault' }],
      new Set(['bad<script>"fault']),
    );
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes('data-fault="bad&lt;script&gt;&quot;fault"'));
    assert.ok(html.includes("Disable bad&lt;script&gt;&quot;fault"));
  });

  it("escapes ai_status in renderIncidentGrades", () => {
    const html = renderIncidentGrades({
      severity: "sev2",
      status: "investigating",
      analysis: {
        confidence_label: "medium",
        ai_status: "<svg onload=alert(1)>",
      },
    });
    assert.ok(!html.includes("<svg"));
    assert.ok(html.includes("AI &lt;svg onload=alert(1)&gt;"));
  });
});
