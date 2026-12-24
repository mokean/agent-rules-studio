/*!
 * Agent Rules Studio - core engine (parsing, audit, drift, conversion, slimming, ZIP).
 * 100% client-side. No dependencies. Works in the browser and in Node (for tests).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ARS = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FORMATS = {
    agents:     { id: "agents",     label: "AGENTS.md",                  path: "AGENTS.md" },
    claude:     { id: "claude",     label: "CLAUDE.md",                  path: "CLAUDE.md" },
    cursor:     { id: "cursor",     label: "Cursor rule (.mdc)",         path: ".cursor/rules/<name>.mdc" },
    cursorrules:{ id: "cursorrules",label: "Legacy .cursorrules",        path: ".cursorrules" },
    copilot:    { id: "copilot",    label: "Copilot instructions",       path: ".github/copilot-instructions.md" },
    copilotpath:{ id: "copilotpath",label: "Copilot path instructions",  path: ".github/instructions/<name>.instructions.md" },
    gemini:     { id: "gemini",     label: "GEMINI.md",                  path: "GEMINI.md" },
    cline:      { id: "cline",      label: "Cline rule",                 path: ".clinerules/<name>.md" },
    windsurf:   { id: "windsurf",   label: "Windsurf rules",             path: ".windsurf/rules/<name>.md" },
    markdown:   { id: "markdown",   label: "Markdown rules",             path: "rules.md" }
  };
  var FREE_TARGETS = ["agents", "claude", "cursor"];
  var ALL_TARGETS = ["agents", "claude", "cursor", "copilot", "gemini", "cline", "windsurf", "cursorrules"];

  function splitFrontmatter(text) {
    text = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    var lines = text.split("\n");
    if (lines[0] === undefined || lines[0].trim() !== "---") return { fm: null, body: text, fmLines: 0 };
    var end = -1;
    for (var i = 1; i < lines.length; i++) { if (/^(---|\.\.\.)\s*$/.test(lines[i])) { end = i; break; } }
    if (end === -1) return { fm: null, body: text, fmLines: 0 };
    var fm = {}, key = null;
    for (var j = 1; j < end; j++) {
      var line = lines[j];
      if (!line.trim() || /^\s*#/.test(line)) continue;
      var m = line.match(/^\s*-\s+(.*)$/);
      if (m && key) { if (!Array.isArray(fm[key])) fm[key] = []; fm[key].push(unquote(m[1])); continue; }
      var kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (kv) { key = kv[1]; fm[key] = kv[2].trim() === "" ? [] : parseScalar(kv[2]); }
    }
    return { fm: fm, body: lines.slice(end + 1).join("\n"), fmLines: end + 1 };
  }
  function unquote(v) {
    v = String(v).trim();
    if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) return v.slice(1, -1);
    return v;
  }
  function parseScalar(v) {
    v = v.trim();
    if (v === "true") return true;
    if (v === "false") return false;
    if (v[0] === "[" && v[v.length - 1] === "]") {
      var inner = v.slice(1, -1).trim();
      if (!inner) return [];
      var out = [], cur = "", q = null;
      for (var i = 0; i < inner.length; i++) {
        var c = inner[i];
        if (q) { cur += c; if (c === q) q = null; }
        else if (c === '"' || c === "'") { q = c; cur += c; }
        else if (c === ",") { out.push(unquote(cur)); cur = ""; }
        else cur += c;
      }
      if (cur.trim()) out.push(unquote(cur));
      return out;
    }
    return unquote(v);
  }
  function asList(v) {
    if (v === undefined || v === null) return [];
    if (Array.isArray(v)) return v.map(String).map(function (s) { return s.trim(); }).filter(Boolean);
    if (typeof v === "string") return v.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    return [String(v)];
  }

  function detectFormat(name, content) {
    var n = String(name || "").toLowerCase().replace(/\\/g, "/");
    var base = n.split("/").pop();
    if (/\.mdc$/.test(base) || /(^|\/)\.cursor\/rules\//.test(n)) return "cursor";
    if (/\.?cursorrules$/.test(base)) return "cursorrules";
    if (/\.instructions\.md$/.test(base)) return "copilotpath";
    if (/copilot-instructions\.md$/.test(base)) return "copilot";
    if (/^claude(\.local)?\.md$/.test(base)) return "claude";
    if (/^agents(\.override)?\.md$/.test(base)) return "agents";
    if (/^gemini\.md$/.test(base)) return "gemini";
    if (/\.clinerules/.test(n)) return "cline";
    if (/\.windsurf/.test(n) || /windsurfrules/.test(base)) return "windsurf";
    var fm = splitFrontmatter(content || "").fm;
    if (fm) {
      if ("alwaysApply" in fm || "globs" in fm) return "cursor";
      if ("applyTo" in fm) return "copilotpath";
    }
    return "markdown";
  }

  var BULLET = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;

  function parseFile(name, content) {
    var fmt = detectFormat(name, content);
    var sp = splitFrontmatter(content);
    var fm = sp.fm || {};
    var globs = [];
    if (fmt === "cursor") globs = asList(fm.globs);
    else if (fmt === "copilotpath") globs = asList(fm.applyTo);
    else globs = asList(fm.paths).concat(asList(fm.globs));
    var always = null;
    if ("alwaysApply" in fm) always = fm.alwaysApply === true || fm.alwaysApply === "true";
    var bodyLines = sp.body.split("\n");
    var blocks = [];
    var section = "";
    var inCode = false, codeBuf = null, cur = null;
    function closeCur() { if (cur) { blocks.push(cur); cur = null; } }
    for (var i = 0; i < bodyLines.length; i++) {
      var line = bodyLines[i];
      var lineNo = i + 1 + sp.fmLines;
      if (/^\s*(`{3}|~~~)/.test(line)) {
        if (!inCode) { closeCur(); inCode = true; codeBuf = { type: "code", text: line, line: lineNo, section: section }; }
        else { codeBuf.text += "\n" + line; inCode = false; blocks.push(codeBuf); codeBuf = null; }
        continue;
      }
      if (inCode) { codeBuf.text += "\n" + line; continue; }
      var h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (h) { closeCur(); section = h[2]; blocks.push({ type: "heading", level: h[1].length, text: h[2], line: lineNo, section: section }); continue; }
      var b = line.match(BULLET);
      if (b) {
        var indent = b[1].replace(/\t/g, "  ").length;
        if (cur && cur.type === "rule" && indent >= 2) { cur.text += "\n  " + line.trim(); continue; }
        closeCur();
        cur = { type: "rule", text: b[2].trim(), line: lineNo, section: section };
        continue;
      }
      if (!line.trim()) { closeCur(); continue; }
      if (/^\s*\|/.test(line)) {
        if (cur && cur.type === "raw") { cur.text += "\n" + line; continue; }
        closeCur(); cur = { type: "raw", text: line, line: lineNo, section: section }; continue;
      }
      if (/^\s*<(!--|\/?[a-z])/i.test(line) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { closeCur(); blocks.push({ type: "raw", text: line, line: lineNo, section: section }); continue; }
      if (cur && (cur.type === "rule" || cur.type === "para" || cur.type === "raw")) { cur.text += (cur.type === "raw" ? "\n" : " ") + line.trim(); continue; }
      closeCur();
      cur = { type: "para", text: line.replace(/^\s*>\s?/, "").trim(), line: lineNo, section: section };
    }
    if (inCode && codeBuf) blocks.push(codeBuf);
    closeCur();
    var norm = String(content || "").replace(/\r\n?/g, "\n");
    return {
      name: name || "pasted.md",
      format: fmt,
      frontmatter: fm,
      hasFrontmatter: !!sp.fm,
      description: typeof fm.description === "string" ? fm.description : "",
      globs: globs,
      alwaysApply: always,
      body: sp.body,
      blocks: blocks,
      rules: blocks.filter(function (b) { return b.type === "rule"; }),
      headings: blocks.filter(function (b) { return b.type === "heading"; }),
      text: norm,
      lineCount: norm.replace(/\n$/, "").split("\n").length,
      bytes: utf8Length(norm)
    };
  }

  function utf8Length(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
    return unescape(encodeURIComponent(s)).length;
  }
  function estimateTokens(s) { return Math.ceil(utf8Length(String(s || "")) / 3.8); }

  var STOP = {};
  "a an the to of and or in on for with is are be by as at it its this that from into your you our we use using used do does not no".split(" ").forEach(function (w) { STOP[w] = 1; });
  function plain(t) {
    return String(t || "")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*([^*]*)\*\*/g, "$1")
      .replace(/__([^_]*)__/g, "$1")
      .replace(/\*([^*]*)\*/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  }
  function stripEmphasis(t) {
    return String(t || "").replace(/^\s*(\*\*)?(IMPORTANT|CRITICAL|NOTE|WARNING|REMEMBER|ALWAYS|MUST)(\*\*)?\s*[:\-\u2013\u2014]\s*/i, "").replace(/^\s*\*\*(IMPORTANT|CRITICAL|NOTE|WARNING|REMEMBER)\*\*\s*/i, "");
  }
  function normRule(t) {
    return plain(stripEmphasis(t)).toLowerCase().replace(/[^a-z0-9\/_.\- ]+/g, " ").replace(/\s+/g, " ").trim();
  }
  function tokens(t) { return normRule(t).split(" ").filter(function (w) { return w && !STOP[w]; }); }
  function jaccard(a, b) {
    var A = {}, B = {}, i, inter = 0, union = 0;
    a.forEach(function (x) { A[x] = 1; }); b.forEach(function (x) { B[x] = 1; });
    for (i in A) { union++; if (B[i]) inter++; }
    for (i in B) { if (!A[i]) union++; }
    return union ? inter / union : 0;
  }
  function truncate(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + "\u2026" : s; }

  var VAGUE = [
    [/\b(follow|use|apply|adhere to)\s+(the\s+)?(best|good|standard|common|modern)\s+(practices?|patterns?|conventions?)\b/i, "best practices"],
    [/\bclean code\b/i, "clean code"],
    [/\bwrite (good|clean|quality|nice|readable) code\b/i, "write good code"],
    [/\b(as|when|if|where)\s+(needed|necessary|applicable)\b/i, "as needed"],
    [/\b(as|when|if|where)\s+appropriate\b/i, "when appropriate"],
    [/\b(be|stay)\s+(careful|mindful|aware)\b/i, "be careful"],
    [/\bmake sure (everything|it|things)\b/i, "make sure everything"],
    [/\bhigh[- ]quality\b/i, "high quality"],
    [/\bproperly\b/i, "properly"],
    [/\betc\.?(\s|$)/i, "etc."],
    [/\boptimi[sz]e (the )?(code|performance|everything)\b/i, "optimize the code"],
    [/\bkeep (it|things) simple\b/i, "keep it simple"],
    [/\bgood (naming|design|structure)\b/i, "good naming"]
  ];
  var EMPHASIS = /\b(IMPORTANT|CRITICAL|ALWAYS|NEVER|MUST|WARNING|REMEMBER)\b|!{2,}/g;
  var SECRET_PATTERNS = [
    [/\bsk-[A-Za-z0-9_-]{16,}\b/, "API secret key (sk-\u2026)"],
    [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/, "GitHub token"],
    [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/, "GitHub fine-grained token"],
    [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"],
    [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "Slack token"],
    [/\bAIza[0-9A-Za-z_-]{30,}\b/, "Google API key"],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key block"],
    [/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@\/]+:[^\s@\/]+@/i, "database URL with password"],
    [/\b(api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?[A-Za-z0-9_\-\/\+]{12,}["']?/i, "hardcoded credential assignment"]
  ];
  var SECRET_SAFE = /\$\{?[A-Za-z_]+\}?|process\.env|os\.environ|import\.meta\.env|<[^>]+>|your[_-]|x{4,}|\*\*\*|changeme|placeholder/i;

  var TOPICS = [
    { id: "semicolons", label: "semicolons",
      a: [/\buse\s+semicolons\b/i, /\bsemicolons?\s+(are\s+)?required\b/i, /\brequire\s+semicolons\b/i, /\balways\s+end .*semicolons?\b/i],
      b: [/\b(no|without|omit|avoid|never use|don'?t use|do not use)\s+semicolons\b/i] },
    { id: "quotes", label: "quote style", a: [/\bsingle quotes\b/i], b: [/\bdouble quotes\b/i] },
    { id: "indent", label: "indentation",
      a: [/\bindent\w*\s+(with\s+)?tabs\b/i, /\buse\s+tabs\b/i],
      b: [/\bindent\w*\s+(with\s+)?(\d[- ])?spaces\b/i, /\buse\s+\d?\s?spaces\b/i, /\b\d[- ]space indentation\b/i] },
    { id: "exports", label: "export style", a: [/\bnamed exports?\b/i], b: [/\bdefault exports?\b/i] },
    { id: "pkg", label: "package manager", multi: true }
  ];

  function sideOf(topic, text) {
    var t = plain(text);
    var a = topic.a.some(function (r) { return r.test(t); });
    var b = topic.b.some(function (r) { return r.test(t); });
    if (topic.id === "exports") {
      if (a && b) {
        if (/\b(not|no|avoid|never|instead of|over)\s+(using\s+)?default exports?/i.test(t) || /default exports?.*\b(avoid|forbidden|never)\b/i.test(t)) return "a";
        if (/\b(not|no|avoid|never|instead of|over)\s+(using\s+)?named exports?/i.test(t)) return "b";
        return null;
      }
      if (b && /\b(never|avoid|don'?t|do not|no)\b[^.;]*default exports?/i.test(t)) return "a";
      if (a && /\b(never|avoid|don'?t|do not|no)\b[^.;]*named exports?/i.test(t)) return "b";
    }
    if (topic.id === "quotes") {
      if (a && b) return null;
      if (a && /\b(no|avoid|never|don'?t)\b[^.;]*single quotes/i.test(t)) return "b";
      if (b && /\b(no|avoid|never|don'?t)\b[^.;]*double quotes/i.test(t)) return "a";
    }
    if (a && !b) return "a";
    if (b && !a) return "b";
    return null;
  }

  function findContradictions(ruleList) {
    var out = [];
    TOPICS.forEach(function (topic) {
      if (topic.multi) {
        var seen = {};
        ruleList.forEach(function (r) {
          var t = plain(r.text);
          var m = t.match(/\b(use|run|prefer|install with|always use)\s+(npm|pnpm|yarn|bun)\b/i);
          if (m && !/\b(never|don'?t|do not|avoid)\b/i.test(t)) { var k = m[2].toLowerCase(); (seen[k] = seen[k] || []).push(r); }
        });
        var keys = Object.keys(seen);
        for (var i = 0; i < keys.length; i++) for (var j = i + 1; j < keys.length; j++) out.push({ topic: topic.label, a: seen[keys[i]][0], b: seen[keys[j]][0] });
        return;
      }
      var A = [], B = [];
      ruleList.forEach(function (r) { var s = sideOf(topic, r.text); if (s === "a") A.push(r); else if (s === "b") B.push(r); });
      if (A.length && B.length) out.push({ topic: topic.label, a: A[0], b: B[0] });
    });
    var pos = {}, neg = [];
    ruleList.forEach(function (r) {
      var n = normRule(r.text);
      var m = n.match(/^(never|do not|don t|avoid)\s+(.*)$/);
      if (m) neg.push({ r: r, core: m[2].replace(/^(use|add|write|create)\s+/, "") });
      else { var k = n.replace(/^(always|use|prefer)\s+/, ""); if (!(k in pos)) pos[k] = r; }
    });
    neg.forEach(function (x) {
      var p = pos[x.core];
      if (p && p !== x.r && x.core.split(" ").length >= 2) out.push({ topic: "direct contradiction", a: p, b: x.r });
    });
    return out;
  }

  var SEV_WEIGHT = { critical: 25, high: 10, medium: 5, low: 2, info: 0 };

  function auditFile(name, content) {
    var f = parseFile(name, content);
    var findings = [];
    function add(sev, code, title, detail, line, fix, extra) {
      var o = { severity: sev, code: code, title: title, detail: detail, line: line || null, fix: fix || "", file: f.name };
      if (extra) for (var k in extra) o[k] = extra[k];
      findings.push(o);
    }
    var rules = f.rules.map(function (r) { return { text: r.text, line: r.line, file: f.name, section: r.section }; });

    if (f.lineCount > 200) add("high", "size", f.lineCount + " lines: over the 200-line ceiling", "Claude Code docs recommend keeping CLAUDE.md under 200 lines; longer files consume context and reduce adherence.", null, "Move task-specific procedures into skills or scoped rules, and delete rules the agent already follows.");
    else if (f.lineCount > 150) add("medium", "size", f.lineCount + " lines: over the ~150-line budget", "Instruction-following benchmarks show adherence declining past roughly 150 instructions.", null, "Trim to the rules that change agent behaviour; move the rest to scoped rules or skills.");
    if (f.bytes > 32 * 1024) add("high", "bytes", "Over 32 KiB", "Codex stops loading instruction files after 32 KiB combined.", null, "Split into nested AGENTS.md files per directory or cut content.");
    if (rules.length > 150) add("medium", "rule-count", rules.length + " individual rules", "Past ~150 instructions, models start silently dropping rules.", null, "Consolidate or scope rules.");

    var vagueCount = 0;
    rules.forEach(function (r) {
      var hits = [];
      VAGUE.forEach(function (v) { if (v[0].test(plain(r.text))) hits.push(v[1]); });
      if (hits.length) {
        vagueCount++;
        if (vagueCount <= 12) add("low", "vague", "Vague rule: \"" + hits[0] + "\"", "\"" + truncate(plain(r.text), 140) + "\" is not testable, so the agent cannot tell whether it complied.", r.line, "Replace with a concrete, checkable instruction (a command, a path, a named library, or a measurable limit).");
      }
    });
    if (vagueCount > 12) add("low", "vague", (vagueCount - 12) + " more vague rules", "Only the first 12 are listed.", null, "");

    var emph = 0;
    rules.forEach(function (r) { var m = plain(r.text).match(EMPHASIS); if (m) emph += m.length; });
    var capsWords = (plain(f.body).match(/\b[A-Z]{4,}\b/g) || []).filter(function (w) { return !/^(JSON|HTTP|HTTPS|HTML|UUID|CRUD|REST|CSRF|SQL|YAML|TODO|APIS|CORS|UTC|CLI|CSS|SDK|URL|URLS|README|NULL|TRUE|FALSE|POST|OAUTH)$/.test(w); }).length;
    if (emph >= 6 || (rules.length >= 8 && emph / rules.length > 0.3)) add("medium", "emphasis", "Emphasis inflation: " + emph + " ALWAYS/NEVER/IMPORTANT markers", "When many rules shout, none of them stands out and agents treat the markers as noise.", null, "Keep emphasis for at most 2-3 truly critical guardrails; phrase the rest plainly.");
    if (capsWords >= 10) add("low", "caps", capsWords + " ALL-CAPS words", "Heavy capitalisation adds noise without adding clarity.", null, "Use normal sentence case.");

    var seen = {}, dupGroups = 0;
    rules.forEach(function (r) {
      var k = normRule(r.text);
      if (!k) return;
      if (seen[k] !== undefined) { dupGroups++; if (dupGroups <= 10) add("medium", "duplicate", "Duplicate rule", "\"" + truncate(plain(r.text), 120) + "\" repeats line " + seen[k] + ".", r.line, "Delete the repeated rule."); }
      else seen[k] = r.line;
    });
    var near = 0;
    // Candidate generation through an inverted token index keeps this near-linear on large files.
    var toks = rules.map(function (r) { return tokens(r.text); });
    var norms = rules.map(function (r) { return normRule(r.text); });
    var inv = {};
    toks.forEach(function (t, i) { if (t.length < 4) return; var u = {}; t.forEach(function (w) { if (!u[w]) { u[w] = 1; (inv[w] = inv[w] || []).push(i); } }); });
    // Skip very common tokens as lookup keys (they create huge candidate lists without adding selectivity).
    var commonCap = Math.max(40, Math.ceil(rules.length * 0.05));
    var reported = {};
    for (var i = 0; i < rules.length; i++) {
      if (toks[i].length < 4) continue;
      var cand = {}, u2 = {};
      var keys = [];
      toks[i].forEach(function (w) { if (u2[w]) return; u2[w] = 1; if (inv[w]) keys.push(w); });
      keys.sort(function (a, b) { return inv[a].length - inv[b].length; });
      keys.forEach(function (w, ki) { if (ki >= 1 && inv[w].length > commonCap) return; if (inv[w].length > 400) return; inv[w].forEach(function (j) { if (j > i) cand[j] = 1; }); });
      Object.keys(cand).map(Number).sort(function (a, b) { return a - b; }).forEach(function (j) {
        if (toks[j].length < 4 || norms[i] === norms[j]) return;
        if (jaccard(toks[i], toks[j]) >= 0.75) {
          near++;
          if (near <= 8 && !reported[j]) { reported[j] = 1; add("low", "near-duplicate", "Near-duplicate rules", "Line " + rules[i].line + " and line " + rules[j].line + " say almost the same thing: \"" + truncate(plain(rules[j].text), 100) + "\"", rules[j].line, "Merge them into one rule."); }
        }
      });
    }

    findContradictions(rules).forEach(function (c) {
      add("high", "contradiction", "Conflicting rules about " + c.topic, "Line " + c.a.line + ": \"" + truncate(plain(c.a.text), 90) + "\" vs line " + c.b.line + ": \"" + truncate(plain(c.b.text), 90) + "\"", c.b.line, "Keep one convention and delete the other.", { otherLine: c.a.line });
    });

    f.text.split("\n").forEach(function (line, idx) {
      var hit = false;
      SECRET_PATTERNS.forEach(function (p) {
        if (!hit && p[0].test(line) && !SECRET_SAFE.test(line)) {
          hit = true;
          add("critical", "secret", "Possible secret: " + p[1], "Instruction files are committed to git and sent to model providers. Line " + (idx + 1) + " looks like it contains a credential.", idx + 1, "Remove it, rotate the credential, and reference an environment variable instead.");
        }
      });
    });

    var ph = f.text.match(/\b(TODO|TBD|FIXME|lorem ipsum)\b|\[insert[^\]]*\]|<your[^>]*>/i);
    if (ph) add("low", "placeholder", "Unfinished placeholder: " + ph[0], "Placeholder text wastes context and confuses agents.", f.text.slice(0, ph.index).split("\n").length, "Fill it in or delete it.");

    if (rules.length === 0 && f.blocks.filter(function (b) { return b.type === "para"; }).length === 0) add("high", "empty", "No rules found", "The file has no bullet rules or instruction paragraphs.", null, "Add rules, or check that the file is not empty.");
    if (f.headings.length === 0 && rules.length > 12) add("low", "structure", "Long flat list without headings", rules.length + " rules with no section headings.", null, "Group rules under headings such as Commands, Architecture, Testing, Guardrails.");
    var longRules = rules.filter(function (r) { return plain(r.text).length > 300; });
    if (longRules.length) add("low", "long-rule", longRules.length + " very long rule" + (longRules.length > 1 ? "s" : ""), "Rules over 300 characters usually bundle several instructions.", longRules[0].line, "Split into one instruction per bullet.");

    var hasCmd = /`[^`]*\b(npm|pnpm|yarn|bun|pytest|go test|cargo|make|ruff|vitest|jest|mvn|gradle|dotnet|uv|poetry|pip)\b[^`]*`/.test(f.body) || /\b(npm|pnpm|yarn|bun) (run |test|install)/.test(f.body);
    if (!hasCmd && ["agents", "claude", "gemini", "copilot", "markdown"].indexOf(f.format) >= 0 && !f.globs.length) add("info", "commands", "No build/test commands found", "Agents guess commands when they are not written down, which wastes turns.", null, "Add exact install, lint, type-check and test commands in backticks.");

    if (f.format === "cursor") {
      if (!f.hasFrontmatter) add("medium", "frontmatter", "Cursor .mdc rule has no frontmatter", "Cursor rules use YAML frontmatter (description, globs, alwaysApply).", 1, "Add frontmatter with description, globs and alwaysApply.");
      else {
        if (f.alwaysApply === false && f.globs.length === 0 && !f.description) add("medium", "frontmatter", "Rule is never applied automatically", "alwaysApply is false and there are no globs or description, so the rule only loads when mentioned manually.", 1, "Set alwaysApply: true, add globs, or add a description for agent-requested loading.");
        if (f.alwaysApply === true && f.globs.length) add("info", "frontmatter", "alwaysApply: true with globs", "When alwaysApply is true the globs are ignored.", 1, "Remove the globs or set alwaysApply: false.");
      }
    }
    if (f.format === "copilotpath" && f.globs.length === 0) add("medium", "frontmatter", "Path instructions without applyTo", "Copilot .instructions.md files need applyTo globs.", 1, "Add applyTo: \"**/*.ts\".");

    var score = 100;
    findings.forEach(function (x) { score -= SEV_WEIGHT[x.severity] || 0; });
    score = Math.max(0, Math.min(100, score));
    var counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    findings.forEach(function (x) { counts[x.severity]++; });
    return {
      file: f, findings: findings, score: score, grade: grade(score), counts: counts,
      stats: { lines: f.lineCount, bytes: f.bytes, tokens: estimateTokens(f.text), rules: rules.length, headings: f.headings.length, vague: vagueCount, emphasis: emph, format: f.format, globs: f.globs }
    };
  }
  function grade(s) { return s >= 90 ? "A" : s >= 80 ? "B" : s >= 70 ? "C" : s >= 55 ? "D" : "F"; }

  function driftReport(files) {
    var parsed = files.map(function (f) { var p = parseFile(f.name, f.content); p.audit = auditFile(f.name, f.content); return p; });
    var matrix = {};
    parsed.forEach(function (p, idx) {
      p.rules.forEach(function (r) {
        var k = normRule(r.text);
        if (!k) return;
        if (!matrix[k]) matrix[k] = { key: k, text: plain(r.text).replace(/\s+/g, " ").trim(), files: {} };
        if (!(idx in matrix[k].files)) matrix[k].files[idx] = r.line;
      });
    });
    var rows = Object.keys(matrix).map(function (k) { return matrix[k]; });
    var n = parsed.length;
    var shared = rows.filter(function (r) { return Object.keys(r.files).length === n; });
    var partial = rows.filter(function (r) { var c = Object.keys(r.files).length; return c > 1 && c < n; });
    var unique = parsed.map(function (_, idx) { return rows.filter(function (r) { var ks = Object.keys(r.files); return ks.length === 1 && Number(ks[0]) === idx; }); });
    var pairs = [];
    for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
      var a = 0, b = 0, both = 0;
      rows.forEach(function (r) { var ia = i in r.files, ib = j in r.files; if (ia) a++; if (ib) b++; if (ia && ib) both++; });
      pairs.push({ i: i, j: j, a: parsed[i].name, b: parsed[j].name, shared: both, similarity: (a + b - both) ? both / (a + b - both) : 1 });
    }
    var all = [];
    parsed.forEach(function (p, idx) { p.rules.forEach(function (r) { all.push({ text: r.text, line: r.line, file: p.name, idx: idx }); }); });
    var conflicts = findContradictions(all);
    var union = rows.length;
    var inSome = rows.filter(function (r) { return Object.keys(r.files).length >= 2; });
    var avgPair = pairs.length ? pairs.reduce(function (a, p) { return a + p.similarity; }, 0) / pairs.length : 1;
    var driftScore = pairs.length ? Math.round(100 * (1 - avgPair)) : 0;
    var similar = [];
    for (var x = 0; x < rows.length; x++) for (var y = x + 1; y < rows.length; y++) {
      var fx = Object.keys(rows[x].files), fy = Object.keys(rows[y].files);
      if (fx.length === 1 && fy.length === 1 && fx[0] === fy[0]) continue;
      var tx = tokens(rows[x].text), ty = tokens(rows[y].text);
      if (tx.length < 3 || ty.length < 3) continue;
      var sim = jaccard(tx, ty);
      if (sim >= 0.5) similar.push({ a: rows[x], b: rows[y], similarity: sim, aFiles: fx.map(Number), bFiles: fy.map(Number) });
    }
    similar.sort(function (p, q) { return q.similarity - p.similarity; });
    var intraDupes = [];
    parsed.forEach(function (p, idx) {
      var s2 = {};
      p.rules.forEach(function (r) { var k = normRule(r.text); if (s2[k] !== undefined) intraDupes.push({ file: p.name, idx: idx, line: r.line, firstLine: s2[k], text: r.text }); else s2[k] = r.line; });
    });
    return {
      files: parsed.map(function (p) { return { name: p.name, format: p.format, rules: p.rules.length, lines: p.lineCount, score: p.audit.score, tokens: estimateTokens(p.text) }; }),
      rows: rows, shared: shared, partial: partial, unique: unique, pairs: pairs, conflicts: conflicts,
      inSome: inSome, similar: similar, intraDupes: intraDupes, avgSimilarity: avgPair,
      totalRules: union, driftScore: driftScore
    };
  }

  function mergeFiles(files) {
    var sections = [], index = {}, seen = {};
    files.forEach(function (f) {
      var p = parseFile(f.name, f.content);
      var scoped = p.globs.length > 0 && p.alwaysApply !== true;
      p.blocks.forEach(function (b) {
        if (b.type === "heading") return;
        var secName = b.section || "";
        if (p.blocks[0] && p.blocks[0].type === "heading" && p.blocks[0].level === 1 && secName === p.blocks[0].text) secName = "";
        if (scoped) secName = "Scoped: " + p.globs.join(", ");
        if (!secName) secName = "General";
        var syn = secName.toLowerCase().replace(/[^a-z ]/g, "").trim();
        if (/^(setup|commands|build|development|scripts|dev commands|getting started)$/.test(syn)) secName = "Commands";
        else if (/^(git|workflow|commits|pull requests|reviews|review)$/.test(syn)) secName = "Workflow & Reviews";
        else if (/^(code style|style|conventions|coding style|formatting)$/.test(syn)) secName = "Code Style";
        else if (/^(testing|tests|test)$/.test(syn)) secName = "Testing";
        var existing = sections.filter(function (s) { return s.heading.toLowerCase() === secName.toLowerCase(); })[0];
        if (existing) secName = existing.heading;
        if (!(secName in index)) { index[secName] = sections.length; sections.push({ heading: secName, items: [] }); }
        var sec = sections[index[secName]];
        if (b.type === "rule") {
          var k = secName + "||" + normRule(b.text);
          if (seen[k]) return;
          seen[k] = 1;
          sec.items.push({ type: "rule", text: b.text });
        } else sec.items.push({ type: b.type, text: b.text });
      });
    });
    var global = {};
    sections.forEach(function (s) {
      s.items = s.items.filter(function (it) {
        if (it.type !== "rule") return true;
        var k = normRule(it.text); if (global[k]) return false; global[k] = 1; return true;
      });
    });
    return sections.filter(function (s) { return s.items.length; });
  }

  function slugify(s) { return String(s || "rule").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "rule"; }
  function titleFromName(name) {
    var base = String(name || "Project rules").replace(/\\/g, "/").split("/").pop().replace(/\.(mdc|md|cursorrules)$/i, "").replace(/^\./, "");
    if (/^(agents|claude|gemini|copilot-instructions|rules|cursorrules|claude\.local)$/i.test(base)) return "Project rules";
    return base.replace(/[-_]+/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }
  function yamlList(arr) { return "[" + arr.map(function (g) { return JSON.stringify(g); }).join(", ") + "]"; }
  function docTitle(p) {
    if (p.blocks[0] && p.blocks[0].type === "heading" && p.blocks[0].level === 1) return null;
    return titleFromName(p.name);
  }
  function renderBody(p, title) {
    var out = [];
    if (title) out.push("# " + title, "");
    p.blocks.forEach(function (b) {
      if (b.type === "heading") { if (out.length && out[out.length - 1] !== "") out.push(""); out.push(new Array(b.level + 1).join("#") + " " + b.text, ""); }
      else if (b.type === "rule") out.push("- " + b.text);
      else { if (out.length && out[out.length - 1] !== "") out.push(""); out.push(b.text, ""); }
    });
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }
  function scopeNote(globs) { return "> Applies only to files matching: " + globs.map(function (g) { return "`" + g + "`"; }).join(", ") + "\n\n"; }

  function convertParsed(p, target, opts) {
    opts = opts || {};
    var title = docTitle(p);
    var desc = p.description || (p.headings[0] ? p.headings[0].text : titleFromName(p.name));
    var body = renderBody(p, title);
    var baseName = titleFromName(p.name);
    var base = slugify(baseName === "Project rules" ? (p.headings[0] ? p.headings[0].text : "project-rules") : baseName);
    var scoped = p.globs.length > 0 && p.alwaysApply !== true;
    switch (target) {
      case "agents": return [{ path: "AGENTS.md", content: (scoped ? scopeNote(p.globs) : "") + body }];
      case "gemini": return [{ path: "GEMINI.md", content: (scoped ? scopeNote(p.globs) : "") + body }];
      case "copilot": return [{ path: ".github/copilot-instructions.md", content: (scoped ? scopeNote(p.globs) : "") + body }];
      case "windsurf": return [{ path: ".windsurf/rules/" + base + ".md", content: (scoped ? scopeNote(p.globs) : "") + body }];
      case "cursorrules": return [{ path: ".cursorrules", content: (scoped ? scopeNote(p.globs) : "") + body }];
      case "cline": {
        var c = body;
        if (scoped) c = "---\npaths:\n" + p.globs.map(function (g) { return "  - " + JSON.stringify(g); }).join("\n") + "\n---\n\n" + body;
        return [{ path: ".clinerules/" + base + ".md", content: c }];
      }
      case "claude": {
        if (opts.linkAgents) return [{ path: "CLAUDE.md", content: "@AGENTS.md\n\n<!-- Claude Code imports AGENTS.md above. Add Claude-only notes below. -->\n" }];
        return [{ path: "CLAUDE.md", content: (scoped ? scopeNote(p.globs) : "") + body }];
      }
      case "cursor": {
        var fm = "---\ndescription: " + JSON.stringify(desc) + "\n";
        if (scoped) fm += "globs: " + yamlList(p.globs) + "\nalwaysApply: false\n";
        else fm += "alwaysApply: true\n";
        fm += "---\n\n";
        return [{ path: ".cursor/rules/" + base + ".mdc", content: fm + body }];
      }
      case "copilotpath": {
        if (!scoped) return [{ path: ".github/copilot-instructions.md", content: body }];
        return [{ path: ".github/instructions/" + base + ".instructions.md", content: "---\napplyTo: " + JSON.stringify(p.globs.join(",")) + "\n---\n\n" + body }];
      }
    }
    throw new Error("Unknown target " + target);
  }
  function convert(name, content, target, opts) { return convertParsed(parseFile(name, content), target, opts); }

  function sectionsToMarkdown(sections, title) {
    var out = ["# " + title, ""];
    sections.forEach(function (s) {
      out.push("## " + s.heading, "");
      s.items.forEach(function (it) { if (it.type === "rule") out.push("- " + it.text); else out.push("", it.text, ""); });
      out.push("");
    });
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  function slimSections(sections) {
    var removed = [], seen = {}, kept = [];
    sections.forEach(function (s) {
      var items = [];
      s.items.forEach(function (it) {
        if (it.type !== "rule") { items.push(it); return; }
        var k = normRule(it.text);
        if (seen[k]) { removed.push({ text: it.text, reason: "duplicate" }); return; }
        var vague = VAGUE.some(function (v) { return v[0].test(plain(it.text)); });
        var specific = /`[^`]+`|\b[\w-]+\.(ts|tsx|js|py|go|rs|md|json|yml|yaml)\b|\b\d+\b/.test(it.text);
        if (vague && !specific) { removed.push({ text: it.text, reason: "vague / not testable" }); return; }
        seen[k] = 1;
        var t = it.text.replace(/^\*\*(IMPORTANT|CRITICAL|NOTE|WARNING|REMEMBER):?\*\*:?\s*/i, "").replace(/^(IMPORTANT|CRITICAL|NOTE|WARNING|REMEMBER):\s*/i, "");
        if (/^(TODO|TBD|FIXME)\b/i.test(t)) { removed.push({ text: it.text, reason: "unfinished placeholder" }); return; }
        if (t !== it.text && /^[a-z]/.test(t)) t = t[0].toUpperCase() + t.slice(1);
        items.push({ type: "rule", text: t });
      });
      var fin = [];
      items.forEach(function (it) {
        if (it.type === "rule") {
          var tk = tokens(it.text);
          var dup = tk.length >= 4 && fin.some(function (o) { return o.type === "rule" && tokens(o.text).length >= 4 && jaccard(tokens(o.text), tk) >= 0.8; });
          if (dup) { removed.push({ text: it.text, reason: "near-duplicate" }); return; }
        }
        fin.push(it);
      });
      if (fin.length) kept.push({ heading: s.heading, items: fin });
    });
    return { sections: kept, removed: removed };
  }
  function slimFile(name, content) {
    var p = parseFile(name, content);
    var sections = mergeFiles([{ name: name, content: content }]);
    var r = slimSections(sections);
    var t = docTitle(p) || p.blocks[0].text;
    var md = sectionsToMarkdown(r.sections, t);
    return { content: md, removed: r.removed, before: { lines: p.lineCount, tokens: estimateTokens(p.text) }, after: { lines: md.replace(/\n$/, "").split("\n").length, tokens: estimateTokens(md) } };
  }

  function buildBundle(files, options) {
    options = options || {};
    var targets = options.targets && options.targets.length ? options.targets : ["agents", "claude", "cursor", "copilot", "gemini", "cline", "windsurf"];
    var sections = mergeFiles(files);
    if (options.slim) sections = slimSections(sections).sections;
    var scopedSources = files.map(function (f) { return parseFile(f.name, f.content); }).filter(function (p) { return p.globs.length && p.alwaysApply !== true; });
    var globalSecs = scopedSources.length ? sections.filter(function (s) { return !/^Scoped: /.test(s.heading); }) : sections;
    if (!globalSecs.length) globalSecs = sections;
    var globalParsed = parseFile("AGENTS.md", sectionsToMarkdown(globalSecs, "Project rules for AI coding agents"));
    var hasAgents = targets.indexOf("agents") >= 0;
    var out = [];
    targets.forEach(function (t) {
      if (t === "claude" && hasAgents && options.linkClaude !== false) { out.push({ path: "CLAUDE.md", content: "@AGENTS.md\n\n<!-- Claude Code imports AGENTS.md above. Add Claude-only notes below. -->\n" }); return; }
      convertParsed(globalParsed, t, {}).forEach(function (o) {
        if (t === "windsurf") o.path = ".windsurf/rules/project-rules.md";
        if (t === "cline") o.path = ".clinerules/project-rules.md";
        out.push(o);
      });
      if ((t === "cursor" || t === "copilot" || t === "cline") && scopedSources.length) {
        scopedSources.forEach(function (sp) { convertParsed(sp, t === "copilot" ? "copilotpath" : t, {}).forEach(function (o) { out.push(o); }); });
      }
    });
    if (targets.indexOf("gemini") >= 0 && hasAgents) out.push({ path: ".gemini/settings.json", content: JSON.stringify({ context: { fileName: ["AGENTS.md", "GEMINI.md"] } }, null, 2) + "\n" });
    var seen = {}, res = [];
    out.forEach(function (o) {
      var p = o.path, k = 2;
      while (seen[p]) { p = o.path.replace(/(\.[^./]+)$/, "-" + k + "$1"); if (p === o.path) p = o.path + "-" + k; k++; }
      seen[p] = 1; res.push({ path: p, content: o.content });
    });
    return res;
  }

  function auditReportMarkdown(audits, drift) {
    var out = ["# Agent Rules Audit Report", "", "Generated by Agent Rules Studio on " + new Date().toISOString().slice(0, 10) + ".", ""];
    out.push("| File | Format | Score | Grade | Lines | ~Tokens | Rules | Findings |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
    audits.forEach(function (a) {
      out.push("| " + a.file.name + " | " + FORMATS[a.file.format].label + " | " + a.score + "/100 | " + a.grade + " | " + a.stats.lines + " | " + a.stats.tokens + " | " + a.stats.rules + " | " + a.findings.length + " |");
    });
    out.push("");
    audits.forEach(function (a) {
      out.push("## " + a.file.name + " \u2014 " + a.score + "/100 (" + a.grade + ")", "");
      if (!a.findings.length) out.push("No issues found.", "");
      a.findings.forEach(function (f) {
        out.push("- **" + f.severity.toUpperCase() + "** \u00b7 " + f.title + (f.line ? " (line " + f.line + ")" : "") + " \u2014 " + f.detail + (f.fix ? " _Fix:_ " + f.fix : ""));
      });
      out.push("");
    });
    if (drift && drift.files.length > 1) {
      out.push("## Drift between files", "", "Drift score: " + drift.driftScore + "% of distinct rules are not shared by every file.", "");
      drift.pairs.forEach(function (p) { out.push("- " + p.a + " vs " + p.b + ": " + Math.round(p.similarity * 100) + "% similar (" + p.shared + " shared rules)"); });
      out.push("");
      if (drift.conflicts.length) {
        out.push("### Conflicts", "");
        drift.conflicts.forEach(function (c) { out.push("- " + c.topic + ": " + c.a.file + " line " + c.a.line + " vs " + c.b.file + " line " + c.b.line); });
        out.push("");
      }
      drift.files.forEach(function (f, idx) {
        if (drift.unique[idx].length) {
          out.push("### Only in " + f.name, "");
          drift.unique[idx].forEach(function (r) { out.push("- " + r.text); });
          out.push("");
        }
      });
    }
    return out.join("\n");
  }

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function encodeUtf8(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s);
    return Uint8Array.from(unescape(encodeURIComponent(s)), function (c) { return c.charCodeAt(0); });
  }
  function createZip(entries, date) {
    date = date || new Date();
    var dosTime = ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() >> 1) & 31);
    var dosDate = (((date.getFullYear() - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31);
    var parts = [], central = [], offset = 0;
    entries.forEach(function (e) {
      var name = encodeUtf8(String(e.path).replace(/^\/+/, ""));
      var data = typeof e.content === "string" ? encodeUtf8(e.content) : e.content;
      var crc = crc32(data);
      var lh = new Uint8Array(30 + name.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true); dv.setUint16(8, 0, true);
      dv.setUint16(10, dosTime, true); dv.setUint16(12, dosDate, true); dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true); dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);
      var ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    var out = new Uint8Array(offset + cdSize + 22), pos = 0;
    parts.concat(central, [end]).forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }

  return {
    FORMATS: FORMATS, FREE_TARGETS: FREE_TARGETS, ALL_TARGETS: ALL_TARGETS,
    detectFormat: detectFormat, splitFrontmatter: splitFrontmatter, parseFile: parseFile,
    auditFile: auditFile, driftReport: driftReport, mergeFiles: mergeFiles,
    convert: convert, buildBundle: buildBundle, slimFile: slimFile, slimSections: slimSections,
    sectionsToMarkdown: sectionsToMarkdown, auditReportMarkdown: auditReportMarkdown,
    createZip: createZip, crc32: crc32, estimateTokens: estimateTokens, normRule: normRule, grade: grade
  };
});
