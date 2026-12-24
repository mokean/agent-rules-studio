/* Agent Rules Studio - UI controller */
(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Gumroad configuration.
  // After creating the Gumroad product with "Generate license keys" enabled, open
  // the product's edit page: the URL contains the product id, or copy it from
  // Gumroad dashboard > product > Share. Paste it below in place of the placeholder.
  // Until then, license activation shows a clear "not configured" message.
  // ---------------------------------------------------------------------------
  var GUMROAD_PRODUCT_ID = "MWSA2pzm02ndnMqeY_0r_w==";
  var GUMROAD_BUY_URL = "https://ledgerstudiocompany.gumroad.com/l/agent-rules-studio-pro";
  var GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";
  var LICENSE_STORE_KEY = "ars_pro_license_v1";
  var WORKSPACE_STORE_KEY = "ars_workspaces_v1";
  var THEME_KEY = "ars_theme";
  var RECHECK_AFTER_MS = 7 * 24 * 3600 * 1000; // re-verify a stored license weekly when online

  var A = window.ARS;
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  var state = {
    files: [],          // {id, name, content}
    activeId: null,
    tab: "audit",
    pro: false,
    license: null,
    convertTarget: "agents",
    bundleTargets: { agents: true, claude: true, cursor: true, copilot: true, gemini: true, cline: true, windsurf: true, cursorrules: false },
    bundleSlim: true,
    nextId: 1
  };

  // ---------------------------------------------------------------- utilities
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var toastTimer;
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }
  function download(filename, data, mime) {
    var blob = data instanceof Uint8Array ? new Blob([data], { type: mime || "application/octet-stream" }) : new Blob([data], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { toast("Copied to clipboard"); }, function () { fallbackCopy(text); });
    fallbackCopy(text); return Promise.resolve();
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Copied to clipboard"); } catch (e) { toast("Copy failed"); }
    ta.remove();
  }
  function store(key, val) { try { if (val === undefined) return JSON.parse(localStorage.getItem(key) || "null"); localStorage.setItem(key, JSON.stringify(val)); } catch (e) { return null; } }
  function unstore(key) { try { localStorage.removeItem(key); } catch (e) {} }
  function baseName(p) { return String(p).replace(/\\/g, "/"); }
  function activeFile() { return state.files.filter(function (f) { return f.id === state.activeId; })[0] || null; }

  // -------------------------------------------------------------------- theme
  function applyTheme(t) { document.documentElement.setAttribute("data-theme", t); store(THEME_KEY, t); }
  applyTheme(store(THEME_KEY) || "dark");
  $("#btn-theme").addEventListener("click", function () { applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"); });

  // -------------------------------------------------------------------- files
  var RULE_FILE = /(^|\/)(AGENTS(\.override)?\.md|CLAUDE(\.local)?\.md|GEMINI\.md|copilot-instructions\.md|[^\/]+\.instructions\.md|[^\/]+\.mdc|\.?cursorrules|\.?windsurfrules|\.goosehints|CONVENTIONS\.md)$|\.clinerules\/[^\/]+$|\.clinerules$|\.cursor\/rules\/[^\/]+$|\.windsurf\/rules\/[^\/]+$/i;
  var SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor|target)\//i;

  function addFile(name, content, silent) {
    name = baseName(name || "pasted.md");
    var existing = state.files.filter(function (f) { return f.name === name; })[0];
    if (existing) { existing.content = content; state.activeId = existing.id; }
    else { var f = { id: state.nextId++, name: name, content: content }; state.files.push(f); state.activeId = f.id; }
    if (!silent) render();
  }
  function uniqueName(base) {
    var n = base, i = 2;
    while (state.files.some(function (f) { return f.name === n; })) { n = base.replace(/(\.[^.]*)?$/, function (m) { return "-" + i + m; }); i++; }
    return n;
  }
  function loadExample() {
    state.files = []; state.nextId = 1;
    (window.ARS_EXAMPLES || []).forEach(function (f) { addFile(f.name, f.content, true); });
    state.activeId = state.files[0].id;
    state.tab = "audit";
    render();
    $("#workspace").scrollIntoView({ behavior: "smooth", block: "start" });
    toast("Example repo loaded: 4 instruction files");
  }
  function readFiles(fileList, fromFolder) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var picked = files.filter(function (f) {
      var p = f.webkitRelativePath || f.name;
      if (SKIP_DIR.test(p)) return false;
      if (fromFolder) return RULE_FILE.test(p);
      return f.size < 2 * 1024 * 1024;
    });
    if (!picked.length) { toast(fromFolder ? "No agent rule files found in that folder" : "No readable files"); return; }
    var pending = picked.length;
    picked.forEach(function (f) {
      var reader = new FileReader();
      reader.onload = function () {
        var p = f.webkitRelativePath || f.name;
        if (fromFolder) { var parts = p.split("/"); p = parts.length > 1 ? parts.slice(1).join("/") : p; }
        addFile(p, String(reader.result), true);
        if (--pending === 0) { render(); toast("Loaded " + picked.length + " file" + (picked.length > 1 ? "s" : "")); }
      };
      reader.onerror = function () { if (--pending === 0) render(); };
      reader.readAsText(f);
    });
  }

  var dz = $("#dropzone");
  ["dragenter", "dragover"].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add("over"); }); document.addEventListener(ev, function (e) { e.preventDefault(); }); });
  ["dragleave", "drop"].forEach(function (ev) { dz.addEventListener(ev, function () { dz.classList.remove("over"); }); });
  document.addEventListener("drop", function (e) {
    e.preventDefault();
    var dt = e.dataTransfer; if (!dt) return;
    var items = dt.items ? Array.prototype.slice.call(dt.items) : [];
    var entries = items.map(function (it) { return it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; }).filter(Boolean);
    if (entries.some(function (en) { return en.isDirectory; })) {
      var collected = [];
      var walk = function (entry, prefix) {
        return new Promise(function (resolve) {
          if (entry.isFile) {
            entry.file(function (file) { collected.push({ file: file, path: prefix + file.name }); resolve(); }, function () { resolve(); });
          } else if (entry.isDirectory) {
            var reader = entry.createReader(); var all = [];
            var readBatch = function () {
              reader.readEntries(function (batch) {
                if (!batch.length) { Promise.all(all.map(function (en) { return walk(en, prefix + entry.name + "/"); })).then(resolve); return; }
                all = all.concat(batch); readBatch();
              }, function () { resolve(); });
            };
            readBatch();
          } else resolve();
        });
      };
      Promise.all(entries.map(function (en) { return walk(en, ""); })).then(function () {
        var rules = collected.filter(function (c) { return RULE_FILE.test(c.path) && !SKIP_DIR.test(c.path); });
        if (!rules.length) { toast("No agent rule files found in the dropped folder"); return; }
        var pending = rules.length;
        rules.forEach(function (c) { var r = new FileReader(); r.onload = function () { addFile(c.path, String(r.result), true); if (--pending === 0) { render(); toast("Loaded " + rules.length + " rule files"); } }; r.readAsText(c.file); });
      });
      return;
    }
    readFiles(dt.files, false);
  });
  dz.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#file-input").click(); } });
  $("#file-input").addEventListener("change", function (e) { readFiles(e.target.files, false); e.target.value = ""; });
  $("#folder-input").addEventListener("change", function (e) { readFiles(e.target.files, true); e.target.value = ""; });
  $("#btn-example").addEventListener("click", loadExample);
  $("#btn-example-hero").addEventListener("click", loadExample);
  $("#btn-add-paste").addEventListener("click", function () { addFile(uniqueName("pasted.md"), ""); $("#editor").focus(); });
  $("#btn-clear").addEventListener("click", function () { state.files = []; state.activeId = null; render(); });

  var editor = $("#editor"), editorName = $("#editor-name");
  var editTimer;
  editor.addEventListener("input", function () {
    var f = activeFile();
    if (!f) { f = { id: state.nextId++, name: editorName.value || "pasted.md", content: "" }; state.files.push(f); state.activeId = f.id; }
    f.content = editor.value;
    clearTimeout(editTimer); editTimer = setTimeout(render, 180);
  });
  editorName.addEventListener("change", function () {
    var f = activeFile(); if (!f) return;
    var n = editorName.value.trim() || "pasted.md";
    if (state.files.some(function (o) { return o !== f && o.name === n; })) { toast("Another file already has that name"); editorName.value = f.name; return; }
    f.name = n; render();
  });

  // --------------------------------------------------------------------- tabs
  $$(".tab").forEach(function (t) {
    t.addEventListener("click", function () { state.tab = t.getAttribute("data-tab"); render(); });
  });

  // ---------------------------------------------------------------- rendering
  function render() {
    renderFileList();
    renderEditor();
    $$(".tab").forEach(function (t) { var on = t.getAttribute("data-tab") === state.tab; t.classList.toggle("active", on); t.setAttribute("aria-selected", on ? "true" : "false"); });
    $$(".tab-panel").forEach(function (p) { var on = p.id === "tab-" + state.tab; p.classList.toggle("active", on); p.hidden = !on; });
    var panel = $("#tab-" + state.tab);
    if (!state.files.length) { panel.innerHTML = emptyState(); bindEmpty(panel); return; }
    if (state.tab === "audit") renderAudit(panel);
    else if (state.tab === "drift") renderDrift(panel);
    else if (state.tab === "convert") renderConvert(panel);
    else if (state.tab === "slim") renderSlim(panel);
    else if (state.tab === "export") renderExport(panel);
  }
  function emptyState() {
    return '<div class="empty-state"><h3>No files yet</h3><p>Drop your rule files on the left, paste into the editor, or start with a realistic example repo.</p><button class="btn primary" type="button" data-action="example">Load example</button></div>';
  }
  function bindEmpty(panel) { var b = $('[data-action="example"]', panel); if (b) b.addEventListener("click", loadExample); }

  function renderFileList() {
    var ul = $("#file-list"); ul.innerHTML = "";
    $("#file-count").textContent = state.files.length + (state.files.length === 1 ? " file" : " files");
    state.files.forEach(function (f) {
      var a = A.auditFile(f.name, f.content);
      var li = document.createElement("li");
      li.className = "file-item" + (f.id === state.activeId ? " active" : "");
      li.setAttribute("data-id", f.id);
      li.innerHTML = '<span class="fname" title="' + esc(f.name) + '">' + esc(f.name) + '</span><span class="fscore score-' + a.grade.toLowerCase() + '" title="Audit score ' + a.score + '/100, grade ' + a.grade + '">' + a.score + '</span><button class="rm" type="button" aria-label="Remove ' + esc(f.name) + '" title="Remove">✕</button>';
      li.addEventListener("click", function (e) {
        if (e.target.classList.contains("rm")) { state.files = state.files.filter(function (x) { return x.id !== f.id; }); if (state.activeId === f.id) state.activeId = state.files.length ? state.files[0].id : null; render(); return; }
        state.activeId = f.id; render();
      });
      ul.appendChild(li);
    });
  }
  function renderEditor() {
    var f = activeFile();
    if (!f) { editor.value = ""; editorName.value = ""; $("#editor-format").textContent = "—"; $("#editor-meta").textContent = ""; return; }
    if (editor.value !== f.content) editor.value = f.content;
    if (document.activeElement !== editorName) editorName.value = f.name;
    var p = A.parseFile(f.name, f.content);
    $("#editor-format").textContent = A.FORMATS[p.format].label;
    $("#editor-meta").textContent = p.lineCount + " lines · " + p.rules.length + " rules · ~" + A.estimateTokens(f.content) + " tokens";
  }

  function scoreColor(s) { return s >= 80 ? "var(--good)" : s >= 55 ? "var(--warn)" : "var(--bad)"; }
  function ring(score, grade) {
    return '<div class="score-ring" style="--p:' + score + ';--c:' + scoreColor(score) + '" role="img" aria-label="Score ' + score + ' out of 100, grade ' + grade + '"><div class="val"><b>' + score + '</b><small>Grade ' + grade + '</small></div></div>';
  }
  function verdict(s) { return s >= 90 ? "Excellent: clear, tight and consistent." : s >= 80 ? "Good: a few clean-ups will help adherence." : s >= 70 ? "Fair: several rules weaken this file." : s >= 55 ? "Needs work: agents will likely ignore some rules." : "Poor: rewrite before relying on it."; }

  function renderAudit(panel) {
    var f = activeFile();
    var a = A.auditFile(f.name, f.content);
    var html = '<div class="score-row">' + ring(a.score, a.grade) + '<div class="score-summary"><h3>' + esc(f.name) + '</h3><p>' + esc(A.FORMATS[a.stats.format].label) + ' · ' + verdict(a.score) + '</p></div></div>';
    html += '<div class="stats">' +
      '<div class="stat"><b>' + a.stats.lines + '</b><span>lines (budget ~150)</span></div>' +
      '<div class="stat"><b>' + a.stats.tokens.toLocaleString() + '</b><span>est. tokens</span></div>' +
      '<div class="stat"><b>' + a.stats.rules + '</b><span>rules</span></div>' +
      '<div class="stat"><b>' + a.stats.headings + '</b><span>headings</span></div>' +
      '<div class="stat"><b>' + (a.stats.bytes / 1024).toFixed(1) + ' KB</b><span>size (Codex cap 32 KB)</span></div>' +
      '</div>';
    var chips = ["critical", "high", "medium", "low", "info"].filter(function (s) { return a.counts[s]; }).map(function (s) { return '<span class="chip ' + s + '">' + a.counts[s] + " " + s + "</span>"; }).join("");
    html += '<div class="sev-chips">' + (chips || '<span class="chip">0 findings</span>') + (state.files.length > 1 ? '<button class="btn sm" type="button" data-action="goto-drift" style="margin-left:auto">Compare all ' + state.files.length + ' files →</button>' : "") + "</div>";
    if (!a.findings.length) html += '<div class="all-good">No issues found. This file is within budget and free of the problems we check for.</div>';
    var order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    var sorted = a.findings.slice().sort(function (x, y) { return order[x.severity] - order[y.severity]; });
    html += '<div class="findings">' + sorted.map(function (x) {
      return '<div class="finding ' + x.severity + '"><div class="f-top"><span class="sev">' + x.severity + '</span><span class="f-title">' + esc(x.title) + '</span>' + (x.line ? '<button class="f-line" type="button" data-line="' + x.line + '">line ' + x.line + "</button>" : "") + '</div><p>' + esc(x.detail) + "</p>" + (x.fix ? '<p class="fix">' + esc(x.fix) + "</p>" : "") + "</div>";
    }).join("") + "</div>";
    panel.innerHTML = html;
    $$(".f-line", panel).forEach(function (b) { b.addEventListener("click", function () { jumpToLine(Number(b.getAttribute("data-line"))); }); });
    var gd = $('[data-action="goto-drift"]', panel); if (gd) gd.addEventListener("click", function () { state.tab = "drift"; render(); });
  }
  function jumpToLine(line) {
    var lines = editor.value.split("\n");
    var start = 0; for (var i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
    var end = start + (lines[line - 1] || "").length;
    editor.focus(); editor.setSelectionRange(start, end);
    var lh = parseFloat(getComputedStyle(editor).lineHeight) || 20;
    editor.scrollTop = Math.max(0, (line - 4) * lh);
  }

  function lockCard(title, desc) {
    return '<div class="lock-card"><h3>🔒 ' + esc(title) + ' <span class="tier pro" style="position:static;margin-left:6px">Pro</span></h3><p>' + esc(desc) + '</p><div class="toolbar" style="margin:0"><button class="btn primary" type="button" data-action="unlock">Unlock Pro · $29</button><span class="muted" style="font-size:13px">One-time purchase · license key by email</span></div></div>';
  }
  function bindUnlock(panel) { $$('[data-action="unlock"]', panel).forEach(function (b) { b.addEventListener("click", openPro); }); }

  // drift matrix renderer (also used for the blurred free preview)
  function driftHtml() {
    var files = state.files.map(function (f) { return { name: f.name, content: f.content }; });
    var d = A.driftReport(files);
    var n = files.length;
    var html = '<div class="kpis">' +
      '<div class="kpi"><b>' + d.driftScore + '%</b><span>drift (avg. difference)</span></div>' +
      '<div class="kpi"><b>' + d.totalRules + '</b><span>distinct rules</span></div>' +
      '<div class="kpi"><b>' + d.inSome.length + '</b><span>shared by 2+ files</span></div>' +
      (n > 2 ? '<div class="kpi"><b>' + d.shared.length + '</b><span>in every file</span></div>' : "") +
      '<div class="kpi"><b style="color:' + (d.conflicts.length ? "var(--bad)" : "var(--good)") + '">' + d.conflicts.length + '</b><span>conflicts</span></div>' +
      "</div>";
    if (n < 2) html += '<p class="muted">Load at least two instruction files (for example CLAUDE.md and AGENTS.md) to compare them.</p>';
    if (d.conflicts.length) {
      html += '<div class="subhead">Conflicts</div>';
      d.conflicts.forEach(function (c) {
        html += '<div class="conflict"><b>' + esc(c.topic) + '</b><div class="pair"><span><code>' + esc(c.a.file) + ":" + c.a.line + "</code> " + esc(c.a.text.replace(/\s+/g, " ")) + '</span><span><code>' + esc(c.b.file) + ":" + c.b.line + "</code> " + esc(c.b.text.replace(/\s+/g, " ")) + "</span></div></div>";
      });
    }
    if (d.similar.length) {
      html += '<div class="subhead">Same intent, different wording</div><div class="table-wrap"><table class="matrix"><thead><tr><th>Rule</th><th>Similar rule</th><th class="c">Match</th></tr></thead><tbody>';
      d.similar.slice(0, 20).forEach(function (s) {
        html += '<tr><td class="rule-text">' + esc(s.a.text) + '<br><span class="muted">' + s.aFiles.map(function (i) { return esc(files[i].name); }).join(", ") + '</span></td><td class="rule-text">' + esc(s.b.text) + '<br><span class="muted">' + s.bFiles.map(function (i) { return esc(files[i].name); }).join(", ") + '</span></td><td class="c">' + Math.round(s.similarity * 100) + "%</td></tr>";
      });
      html += "</tbody></table></div>";
    }
    html += '<div class="subhead">Pairwise similarity</div><div class="table-wrap"><table class="matrix"><thead><tr><th>File A</th><th>File B</th><th class="c">Shared</th><th class="c">Similarity</th></tr></thead><tbody>';
    d.pairs.forEach(function (p) { html += "<tr><td>" + esc(p.a) + "</td><td>" + esc(p.b) + '</td><td class="c">' + p.shared + '</td><td class="c">' + Math.round(p.similarity * 100) + "%</td></tr>"; });
    if (!d.pairs.length) html += '<tr><td colspan="4" class="muted">Only one file loaded.</td></tr>';
    html += "</tbody></table></div>";
    html += '<div class="subhead">Rule matrix</div><div class="table-wrap" style="max-height:460px;overflow:auto"><table class="matrix"><thead><tr><th>Rule</th>' + files.map(function (f) { return '<th class="c" title="' + esc(f.name) + '">' + esc(shortName(f.name)) + "</th>"; }).join("") + "</tr></thead><tbody>";
    var rows = d.rows.slice().sort(function (x, y) { return Object.keys(x.files).length - Object.keys(y.files).length; });
    rows.forEach(function (r) {
      html += '<tr><td class="rule-text">' + esc(r.text) + "</td>" + files.map(function (_, i) { return '<td class="c">' + (i in r.files ? '<span class="yes" title="line ' + r.files[i] + '">✓</span>' : '<span class="no">·</span>') + "</td>"; }).join("") + "</tr>";
    });
    html += "</tbody></table></div>";
    html += '<div class="toolbar" style="margin-top:14px"><button class="btn" type="button" data-action="drift-report">Download drift report (.md)</button><button class="btn" type="button" data-action="goto-export">Merge into one bundle →</button></div>';
    return { html: html, drift: d };
  }
  function shortName(n) { var parts = n.split("/"); return parts.length > 2 ? "…/" + parts.slice(-2).join("/") : n; }

  function renderDrift(panel) {
    var r = driftHtml();
    if (!state.pro) {
      panel.innerHTML = lockCard("See exactly where your agent files disagree", "The drift report compares every loaded instruction file rule by rule, flags conflicts such as npm vs pnpm or named vs default exports, and lists rules that exist in only one file.") + '<div class="lock-preview" aria-hidden="true">' + r.html + "</div>";
      bindUnlock(panel); return;
    }
    panel.innerHTML = r.html;
    bindReportButtons(panel);
    var ge = $('[data-action="goto-export"]', panel); if (ge) ge.addEventListener("click", function () { state.tab = "export"; render(); });
  }
  function allAudits() { return state.files.map(function (f) { return A.auditFile(f.name, f.content); }); }
  function bindReportButtons(panel) {
    $$('[data-action="drift-report"]', panel).forEach(function (b) {
      b.addEventListener("click", function () {
        var d = state.files.length > 1 ? A.driftReport(state.files) : null;
        download("agent-rules-audit-report.md", A.auditReportMarkdown(allAudits(), d), "text/markdown;charset=utf-8");
        toast("Audit report downloaded");
      });
    });
  }

  function outFile(o, idx) {
    return '<div class="out-file"><div class="out-head"><span class="path">' + esc(o.path) + '</span><span class="out-actions"><button class="btn sm" type="button" data-copy="' + idx + '">Copy</button><button class="btn sm" type="button" data-dl="' + idx + '">Download</button></span></div><pre class="out">' + esc(o.content) + "</pre></div>";
  }
  function bindOutputs(panel, outputs) {
    $$("[data-copy]", panel).forEach(function (b) { b.addEventListener("click", function () { copyText(outputs[Number(b.getAttribute("data-copy"))].content); }); });
    $$("[data-dl]", panel).forEach(function (b) { b.addEventListener("click", function () { var o = outputs[Number(b.getAttribute("data-dl"))]; download(o.path.split("/").pop(), o.content, "text/markdown;charset=utf-8"); }); });
  }

  function renderConvert(panel) {
    var f = activeFile();
    var free = A.FREE_TARGETS, all = A.ALL_TARGETS;
    var opts = all.map(function (t) {
      var locked = !state.pro && free.indexOf(t) < 0;
      return '<option value="' + t + '"' + (t === state.convertTarget ? " selected" : "") + (locked ? " disabled" : "") + ">" + esc(A.FORMATS[t].label) + (locked ? " (Pro)" : "") + "</option>";
    }).join("");
    if (!state.pro && free.indexOf(state.convertTarget) < 0) state.convertTarget = "agents";
    var outputs = A.convert(f.name, f.content, state.convertTarget, {});
    var html = '<div class="toolbar"><label for="convert-target">Convert <b>' + esc(f.name) + '</b> to</label><select id="convert-target">' + opts + "</select>" +
      '<label class="check"><input type="checkbox" id="convert-link"' + (state.convertTarget === "claude" ? "" : " disabled") + "> CLAUDE.md as <code>@AGENTS.md</code> import</label></div>";
    if (!state.pro) html += '<p class="muted" style="font-size:13px;margin-top:-4px">Free: AGENTS.md, CLAUDE.md and Cursor .mdc. Pro adds Copilot, Gemini CLI, Cline, Windsurf and legacy .cursorrules.</p>';
    html += outputs.map(function (o, i) { return outFile(o, i); }).join("");
    panel.innerHTML = html;
    $("#convert-target", panel).addEventListener("change", function (e) { state.convertTarget = e.target.value; render(); });
    var link = $("#convert-link", panel);
    link.addEventListener("change", function () { if (link.checked) { var o = A.convert(f.name, f.content, "claude", { linkAgents: true }); panel.querySelector("pre.out").textContent = o[0].content; outputs[0] = o[0]; } else render(); });
    bindOutputs(panel, outputs);
  }

  function renderSlim(panel) {
    var f = activeFile();
    var s = A.slimFile(f.name, f.content);
    var saved = s.before.tokens - s.after.tokens;
    var body = '<div class="kpis">' +
      '<div class="kpi"><b>' + s.before.tokens + " → " + s.after.tokens + '</b><span>estimated tokens</span></div>' +
      '<div class="kpi"><b>' + (saved > 0 ? "−" : "") + Math.abs(saved) + '</b><span>tokens ' + (saved >= 0 ? "saved" : "added") + " per session</span></div>" +
      '<div class="kpi"><b>' + s.removed.length + '</b><span>rules removed</span></div>' +
      '<div class="kpi"><b>' + s.before.lines + " → " + s.after.lines + '</b><span>lines</span></div></div>';
    if (s.removed.length) {
      body += '<div class="subhead">Removed</div><div class="diff-removed">' + s.removed.map(function (r) { return '<div class="removed-item"><span class="reason">' + esc(r.reason) + "</span><s>" + esc(r.text.replace(/\s+/g, " ")) + "</s></div>"; }).join("") + "</div>";
    } else body += '<div class="all-good">Nothing to remove: no duplicates, vague rules or placeholders found.</div>';
    var outputs = [{ path: f.name.replace(/\\/g, "/").split("/").pop().replace(/(\.[^.]+)?$/, ".slim$1"), content: s.content }];
    body += '<div class="subhead">Slimmed file</div>' + outFile(outputs[0], 0);
    if (!state.pro) { panel.innerHTML = lockCard("Slim bloated instruction files", "Removes duplicate, near-duplicate and vague rules, shouting prefixes and TODO placeholders, and shows exactly what changed and how many tokens you save on every agent session.") + '<div class="lock-preview" aria-hidden="true">' + body + "</div>"; bindUnlock(panel); return; }
    panel.innerHTML = body;
    bindOutputs(panel, outputs);
  }

  function bundleOutputs() {
    var targets = Object.keys(state.bundleTargets).filter(function (t) { return state.bundleTargets[t]; });
    return A.buildBundle(state.files.map(function (f) { return { name: f.name, content: f.content }; }), { targets: targets, slim: state.bundleSlim });
  }
  function renderExport(panel) {
    var labels = { agents: "AGENTS.md", claude: "CLAUDE.md", cursor: "Cursor .cursor/rules", copilot: "GitHub Copilot", gemini: "Gemini CLI", cline: "Cline", windsurf: "Windsurf", cursorrules: "Legacy .cursorrules" };
    var bundle = bundleOutputs();
    var body = '<div class="subhead" style="margin-top:0">Targets</div><div class="target-grid">' + Object.keys(labels).map(function (t) {
      return '<label class="check"><input type="checkbox" data-target="' + t + '"' + (state.bundleTargets[t] ? " checked" : "") + "> " + esc(labels[t]) + "</label>";
    }).join("") + '</div><label class="check"><input type="checkbox" id="bundle-slim"' + (state.bundleSlim ? " checked" : "") + "> Slim while merging (drop duplicates, vague rules, TODO placeholders)</label>";
    body += '<div class="subhead">Bundle contents (' + bundle.length + ' files from ' + state.files.length + ' source' + (state.files.length > 1 ? "s" : "") + ')</div><ul class="bundle-list">' + bundle.map(function (o) { return "<li><span>" + esc(o.path) + '</span><span class="muted">' + o.content.split("\n").length + " lines</span></li>"; }).join("") + "</ul>";
    body += '<div class="toolbar"><button class="btn primary" type="button" data-action="zip">Download repo bundle (.zip)</button><button class="btn" type="button" data-action="drift-report">Download audit report (.md)</button></div>';
    var outputs = bundle.slice(0, 3);
    body += outputs.map(function (o, i) { return outFile(o, i); }).join("");
    body += templatesAndWorkspaces();
    if (!state.pro) { panel.innerHTML = lockCard("Export one consistent rule set for every agent", "Merges all loaded files into a single canonical rule set and writes AGENTS.md, CLAUDE.md, Cursor, Copilot, Gemini, Cline and Windsurf files into the right folders, zipped and ready to unzip at your repo root.") + '<div class="lock-preview" aria-hidden="true">' + body + "</div>"; bindUnlock(panel); return; }
    panel.innerHTML = body;
    $$("[data-target]", panel).forEach(function (c) { c.addEventListener("change", function () { state.bundleTargets[c.getAttribute("data-target")] = c.checked; render(); }); });
    $("#bundle-slim", panel).addEventListener("change", function (e) { state.bundleSlim = e.target.checked; render(); });
    $('[data-action="zip"]', panel).addEventListener("click", function () {
      var b = bundleOutputs();
      if (!b.length) { toast("Select at least one target"); return; }
      b.push({ path: "AGENT_RULES_AUDIT.md", content: A.auditReportMarkdown(allAudits(), state.files.length > 1 ? A.driftReport(state.files) : null) });
      b.push({ path: "INSTALL.txt", content: "Agent Rules Studio - repo bundle\n\nUnzip at your repository root. Existing files with the same names will be replaced, so commit first.\n\nFiles:\n" + b.map(function (o) { return "  " + o.path; }).join("\n") + "\n" });
      download("agent-rules-bundle.zip", A.createZip(b), "application/zip");
      toast("Bundle ZIP downloaded (" + b.length + " files)");
    });
    bindReportButtons(panel);
    bindOutputs(panel, outputs);
    bindTemplatesAndWorkspaces(panel);
  }
  function templatesAndWorkspaces() {
    var tpls = window.ARS_TEMPLATES || [];
    var ws = store(WORKSPACE_STORE_KEY) || [];
    var html = '<div class="subhead">Stack templates</div><div class="tpl-grid">' + tpls.map(function (t, i) { return '<button class="tpl" type="button" data-tpl="' + i + '"><b>' + esc(t.name) + "</b><span>" + esc(t.desc) + "</span></button>"; }).join("") + "</div>";
    html += '<div class="subhead">Saved workspaces</div><div class="toolbar"><input class="text-input" id="ws-name" placeholder="Workspace name, e.g. acme-dashboard" maxlength="60"><button class="btn" type="button" data-action="ws-save">Save current files</button></div>';
    html += '<div class="ws-list">' + (ws.length ? ws.map(function (w, i) { return '<div class="ws-item"><span>' + esc(w.name) + ' <span class="muted">· ' + w.files.length + " files · " + esc(w.savedAt) + '</span></span><span class="out-actions"><button class="btn sm" type="button" data-ws-load="' + i + '">Load</button><button class="btn sm" type="button" data-ws-export="' + i + '">Export .json</button><button class="btn sm ghost" type="button" data-ws-del="' + i + '">Delete</button></span></div>'; }).join("") : '<p class="muted" style="font-size:13px">No saved workspaces yet. Workspaces are stored only in this browser.</p>') + "</div>";
    return html;
  }
  function bindTemplatesAndWorkspaces(panel) {
    var tpls = window.ARS_TEMPLATES || [];
    $$("[data-tpl]", panel).forEach(function (b) {
      b.addEventListener("click", function () {
        var t = tpls[Number(b.getAttribute("data-tpl"))];
        var name = t.id.replace(/\.(CLAUDE\.md|cursor\.mdc|cursorrules)$/, function (m) { return m === ".CLAUDE.md" ? ".md" : m.replace(".cursor", ""); });
        addFile(uniqueName(name), t.content);
        toast("Template added: " + t.name);
      });
    });
    $('[data-action="ws-save"]', panel).addEventListener("click", function () {
      var name = $("#ws-name", panel).value.trim() || "Workspace " + new Date().toLocaleString();
      var ws = store(WORKSPACE_STORE_KEY) || [];
      ws = ws.filter(function (w) { return w.name !== name; });
      ws.unshift({ name: name, savedAt: new Date().toISOString().slice(0, 16).replace("T", " "), files: state.files.map(function (f) { return { name: f.name, content: f.content }; }) });
      store(WORKSPACE_STORE_KEY, ws.slice(0, 30)); render(); toast("Workspace saved");
    });
    $$("[data-ws-load]", panel).forEach(function (b) { b.addEventListener("click", function () {
      var w = (store(WORKSPACE_STORE_KEY) || [])[Number(b.getAttribute("data-ws-load"))]; if (!w) return;
      state.files = []; state.nextId = 1; w.files.forEach(function (f) { addFile(f.name, f.content, true); }); state.activeId = state.files.length ? state.files[0].id : null; render(); toast("Workspace loaded");
    }); });
    $$("[data-ws-export]", panel).forEach(function (b) { b.addEventListener("click", function () {
      var w = (store(WORKSPACE_STORE_KEY) || [])[Number(b.getAttribute("data-ws-export"))]; if (!w) return;
      download(w.name.replace(/[^\w.-]+/g, "-") + ".workspace.json", JSON.stringify(w, null, 2), "application/json");
    }); });
    $$("[data-ws-del]", panel).forEach(function (b) { b.addEventListener("click", function () {
      var ws = store(WORKSPACE_STORE_KEY) || []; ws.splice(Number(b.getAttribute("data-ws-del")), 1); store(WORKSPACE_STORE_KEY, ws); render();
    }); });
  }

  // ------------------------------------------------------------------ license
  function setPro(on, license) {
    state.pro = !!on; state.license = license || null;
    document.body.classList.toggle("is-pro", state.pro);
    $("#pro-label").textContent = state.pro ? "Pro ✓" : "Unlock Pro";
    $("#license-remove").hidden = !state.pro;
  }
  function openPro() {
    $("#pro-modal").hidden = false;
    $("#buy-link").href = GUMROAD_BUY_URL;
    setTimeout(function () { $("#license-input").focus(); }, 30);
  }
  function closePro() { $("#pro-modal").hidden = true; }
  $("#btn-pro").addEventListener("click", openPro);
  $("#btn-pro-pricing").addEventListener("click", openPro);
  $("#pro-close").addEventListener("click", closePro);
  $("#pro-modal").addEventListener("click", function (e) { if (e.target === $("#pro-modal")) closePro(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#pro-modal").hidden) closePro(); });

  function licenseMsg(text, kind) { var m = $("#license-msg"); m.textContent = text; m.className = "license-msg" + (kind ? " " + kind : ""); }

  // Returns {ok, reason, data}. Talks to Gumroad's public license verification endpoint.
  function verifyLicense(key) {
    if (!GUMROAD_PRODUCT_ID || false) return Promise.resolve({ ok: false, reason: "not-configured" });
    var body = new URLSearchParams();
    body.set("product_id", GUMROAD_PRODUCT_ID);
    body.set("license_key", key);
    body.set("increment_uses_count", "false");
    return fetch(GUMROAD_VERIFY_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" }, body: body.toString() })
      .then(function (res) { return res.json().catch(function () { return { success: false, message: "Unexpected response from Gumroad (" + res.status + ")" }; }).then(function (data) { return { res: res, data: data }; }); })
      .then(function (r) {
        var d = r.data || {};
        if (!d.success) return { ok: false, reason: r.res.status === 404 ? "invalid" : "error", message: d.message };
        var p = d.purchase || {};
        if (p.refunded) return { ok: false, reason: "refunded" };
        if (p.chargebacked) return { ok: false, reason: "chargebacked" };
        if (p.disputed && !p.dispute_won) return { ok: false, reason: "disputed" };
        if (p.subscription_cancelled_at || p.subscription_ended_at || p.subscription_failed_at) return { ok: false, reason: "subscription-ended" };
        return { ok: true, data: d };
      })
      .catch(function () { return { ok: false, reason: "network" }; });
  }
  var REASONS = {
    "not-configured": "License activation is not configured yet (Gumroad product id missing). Please contact support.",
    "invalid": "That license key was not found for this product. Check the key in your Gumroad receipt.",
    "refunded": "This purchase was refunded, so the license is no longer active.",
    "chargebacked": "This purchase was charged back, so the license is no longer active.",
    "disputed": "This purchase is under dispute, so the license is paused.",
    "subscription-ended": "This subscription has ended.",
    "network": "Could not reach Gumroad. Check your connection and try again.",
    "error": "Gumroad could not verify this key. Try again in a minute."
  };
  $("#license-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var key = $("#license-input").value.trim();
    if (!key) { licenseMsg("Enter your license key.", "err"); return; }
    var btn = $("#license-submit"); btn.disabled = true; licenseMsg("Checking with Gumroad…");
    verifyLicense(key).then(function (r) {
      btn.disabled = false;
      if (r.ok) {
        var lic = { key: key, verifiedAt: Date.now(), email: r.data.purchase && r.data.purchase.email ? r.data.purchase.email : null };
        store(LICENSE_STORE_KEY, lic); setPro(true, lic); licenseMsg("Pro unlocked. Thank you!", "ok"); render();
        setTimeout(closePro, 900);
      } else licenseMsg(REASONS[r.reason] || REASONS.error, "err");
    });
  });
  $("#license-remove").addEventListener("click", function () { unstore(LICENSE_STORE_KEY); setPro(false); licenseMsg("Pro deactivated on this browser."); render(); });

  function restoreLicense() {
    var lic = store(LICENSE_STORE_KEY);
    if (!lic || !lic.key) return;
    setPro(true, lic);
    if (Date.now() - (lic.verifiedAt || 0) > RECHECK_AFTER_MS && navigator.onLine !== false) {
      verifyLicense(lic.key).then(function (r) {
        if (r.ok) { lic.verifiedAt = Date.now(); store(LICENSE_STORE_KEY, lic); }
        else if (["invalid", "refunded", "chargebacked", "disputed", "subscription-ended"].indexOf(r.reason) >= 0) { unstore(LICENSE_STORE_KEY); setPro(false); render(); toast("Your Pro license is no longer active"); }
        // network / not-configured: keep the cached activation (offline friendly)
      });
    }
  }

  // expose a tiny API for automated tests
  window.ARS_APP = { state: state, verifyLicense: verifyLicense, addFile: addFile, loadExample: loadExample, render: render, GUMROAD_PRODUCT_ID: GUMROAD_PRODUCT_ID };

  restoreLicense();
  render();
})();
