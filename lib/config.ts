export interface AppConfig {
  github: {
    token: string;
    username: string;
    repositories: string[];
  };
  dashboard: {
    refreshIntervalMs: number;
    dataRetentionDays: number;
  };
  budget: {
    total: number;
    currency: string;
    distributionMethod: 'nlpm' | 'equal';
  };
  nlpm: {
    baselineHours: number;
    accuracyThreshold: number;
    minCommitsForStats: number;
  };
}

function parseList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(): AppConfig {
  const token = process.env.GITHUB_TOKEN;
  const username = process.env.GITHUB_USERNAME;

  if (!token || !username) {
    throw new Error(
      'Missing required env vars. Set GITHUB_TOKEN and GITHUB_USERNAME (see .env.example).',
    );
  }

  return {
    github: {
      token,
      username,
      repositories: parseList(process.env.GITHUB_REPOS),
    },
    dashboard: {
      refreshIntervalMs: Number(process.env.DASHBOARD_REFRESH_INTERVAL_MS ?? 900_000),
      dataRetentionDays: Number(process.env.DASHBOARD_DATA_RETENTION_DAYS ?? 90),
    },
    budget: {
      total: Number(process.env.BUDGET_TOTAL ?? 50_000),
      currency: process.env.BUDGET_CURRENCY ?? 'USD',
      distributionMethod:
        (process.env.BUDGET_DISTRIBUTION_METHOD as 'nlpm' | 'equal') ?? 'nlpm',
    },
    nlpm: {
      baselineHours: Number(process.env.NLPM_BASELINE_HOURS ?? 50),
      accuracyThreshold: Number(process.env.NLPM_ACCURACY_THRESHOLD ?? 0.8),
      minCommitsForStats: Number(process.env.NLPM_MIN_COMMITS ?? 5),
    },
  };
}
