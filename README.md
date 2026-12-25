# Agent Rules Studio

Free, 100% in-browser app to audit, score, de-drift and convert AI coding agent instruction files: `AGENTS.md`, `CLAUDE.md`, Cursor `.cursor/rules/*.mdc`, legacy `.cursorrules`, GitHub Copilot instructions, and rules for Gemini CLI, Cline and Windsurf. Your files are processed locally and never uploaded.

**Live app:** https://mokean.github.io/agent-rules-studio/

![Agent Rules Studio cover](cover.png)

## What it does

- **Audit (free):** a 0–100 quality score with line-level fixes. Checks include file length against a rough 150–200 line budget, vague rules such as "best practices", duplicate and near-duplicate rules, contradictions (package manager, quotes, semicolons, export style), emphasis inflation, possible leaked secrets, TODO placeholders, and Cursor frontmatter mistakes.
- **Convert (free):** turn a file into `AGENTS.md`, `CLAUDE.md` or a Cursor `.mdc` rule with correct frontmatter and glob scoping.
- **Drift report (Pro):** compare every instruction file in a repo with a rule-by-rule matrix, pairwise similarity, rules found in only one file, and direct conflicts.
- **Slim (Pro):** remove duplicates, vague rules and noise, with a change log and token savings.
- **Export (Pro):** a ZIP bundle with rule files for 7 agents in the right folders.

Scores are heuristic guidance, not a guarantee of how any agent will behave.

## Try it in 3 steps

1. Open the [live app](https://mokean.github.io/agent-rules-studio/).
2. Click **Load example** to load a sample repo with deliberate problems.
3. Read the score and the line-level fixes in the Audit tab, then switch between the loaded files.

## Screenshots

**Audit: score and line-level fixes**

![Audit view with a 0–100 score and line-level findings](screenshots/desktop-audit.png)

**Drift report (Pro): conflicts across files**

![Drift report comparing four instruction files and listing conflicts](screenshots/desktop-drift-pro-dark.png)

**Export (Pro): one bundle for every agent**

![Export tab with target agents and the bundle contents](screenshots/desktop-export-pro-dark.png)

## Free vs Pro

| | Free | Pro ($29 one-time) |
|---|---|---|
| Audit any single file with score and fixes | Yes | Yes |
| Convert to AGENTS.md, CLAUDE.md, Cursor .mdc | Yes | Yes |
| Load multiple files and switch between them | Yes | Yes |
| Drift report and conflict detection across files | | Yes |
| Slim / de-duplicate with change log | | Yes |
| Repo ZIP bundle for 7 agents | | Yes |
| Markdown audit report and saved workspaces | | Yes |
| Bonus pack on Gumroad: stack templates + CI drift-check script | | Yes |

**Pro:** https://ledgerstudiocompany.gumroad.com/l/agent-rules-studio-pro

**Launch offer:** 25% off Pro ($21.75) with code `NEWYEAR25` through Jan 1, 2027: [get Pro with the code applied](https://ledgerstudiocompany.gumroad.com/l/agent-rules-studio-pro/NEWYEAR25).

Pro is activated in the app with the license key from your Gumroad receipt.

## Run locally

The app is a static site with plain JavaScript and no build step or backend. Clone this repository and open `index.html` in a browser, or serve the folder with any static file server.

## License

The public Agent Rules Studio web app in this repository is MIT licensed (see [`LICENSE`](LICENSE)). The optional Pro bonus pack ZIP sold separately on Gumroad is not covered by this MIT license.

Built by [Ledger Studio Co.](https://ledgerstudiocompany.gumroad.com/)
