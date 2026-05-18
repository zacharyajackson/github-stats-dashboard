# github-stats-dashboard

A self-hosted Next.js dashboard for visualizing GitHub activity across your repositories. Commit frequency, language distribution, contributor stats, and an optional NLPM (Net Lines Per Minute) budget model for estimating contributor value.

Built with Next.js 15, Recharts, and the GitHub REST API.

## Features

- **Commit analytics** — by day, week, month, repo, and author
- **Language distribution** — across all selected repos, weighted by bytes
- **Contributor leaderboard** — with email-aliased identity merging
- **NLPM budget model** — distribute a budget by net-lines-per-minute contribution
- **In-process caching** — 30-minute fresh-data window, with stale fallback on API errors
- **Concurrent-refresh lock** — multiple dashboard tabs share a single in-flight API refresh

## Quick start

```bash
git clone https://github.com/zacharyajackson/github-stats-dashboard
cd github-stats-dashboard
cp .env.example .env.local
# fill in GITHUB_TOKEN and GITHUB_USERNAME
npm install
npm run dev
```

Open http://localhost:3000.

## Configuration

All configuration is via environment variables — see [`.env.example`](./.env.example).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GITHUB_TOKEN` | yes | — | GitHub PAT with `repo` scope |
| `GITHUB_USERNAME` | yes | — | Your GitHub username |
| `GITHUB_REPOS` | no | (all) | Comma-separated repo names. Empty means *every accessible repo* |
| `DASHBOARD_REFRESH_INTERVAL_MS` | no | `900000` | UI auto-refresh interval |
| `DASHBOARD_DATA_RETENTION_DAYS` | no | `90` | Historical window |
| `BUDGET_TOTAL` | no | `50000` | Budget pool to distribute |
| `BUDGET_CURRENCY` | no | `USD` | ISO currency code |
| `BUDGET_DISTRIBUTION_METHOD` | no | `nlpm` | `nlpm` or `equal` |
| `NLPM_BASELINE_HOURS` | no | `50` | Hours per contributor baseline |
| `NLPM_ACCURACY_THRESHOLD` | no | `0.8` | Min commit-stat coverage to trust |
| `NLPM_MIN_COMMITS` | no | `5` | Min commits before a contributor counts |
| `AUTHOR_ALIASES` | no | `{}` | JSON map of name/email → canonical name for identity merging |

## How NLPM works

Most "value per developer" estimates use lines-of-code, which is wrong for two reasons: it rewards verbose code, and it punishes refactors. NLPM (Net Lines Per Minute) instead measures *net* lines (additions − deletions) divided by elapsed wall-clock time between commits, then distributes the configured budget proportionally. It still isn't a perfect signal — but it's much harder to game than raw commit counts.

You can disable NLPM by setting `BUDGET_DISTRIBUTION_METHOD=equal`.

## Deploy

Works on any Node 20+ runtime. For Vercel:

```bash
vercel
# then set environment variables in the dashboard
```

## License

MIT — see [LICENSE](./LICENSE).
