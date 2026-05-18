import { NextResponse } from 'next/server';
import { GitHubRepository } from '@/lib/github-client';
import { loadConfig } from '@/lib/config';
import moment from 'moment';

interface Analytics {
  overview: {
    totalRepositories: number;
    totalCommits: number;
    thisWeekCommits: number;
    lastWeekCommits: number;
    mostActiveRepo: string;
    dateRange: string;
    filteredRepos: string[];
  };
  commitsByDay: Record<string, number>;
  commitsByRepo: Record<string, number>;
  commitsByAuthor: Record<string, number>;
  languages: Record<string, number>;
  weeklyTrend: Array<{ week: string; commits: number }>;
  monthlyTrend: Array<{ month: string; commits: number }>;
  contributorStats: Array<{
    author: string;
    commits: number;
    repos: string[];
    lastCommit: string;
    nlpm?: {
      netLines: number;
      estimatedHours: number;
      estimatedValue: number;
      avgNetLinesPerCommit: number;
      budgetShare: number;
      accuracy: number;
      totalAdditions: number;
      totalDeletions: number;
      commitsWithStats: number;
    };
  }>;
  repoDetails: Array<{
    name: string;
    commits: number;
    contributors: number;
    languages: Record<string, number>;
    lastActivity: string;
  }>;
  projectStats: {
    totalBudget: number;
    currency: string;
    distributedValue: number;
    averageAccuracy: number;
    totalNetLines: number;
  };
}

// Author normalization to merge duplicate identities.
// Supply aliases via env var AUTHOR_ALIASES as JSON, e.g.
//   AUTHOR_ALIASES='{"zach@example.com":"Zachary Jackson","zjones":"Zachary Jackson"}'
function loadAuthorAliases(): Record<string, string> {
  try {
    return JSON.parse(process.env.AUTHOR_ALIASES ?? '{}');
  } catch {
    console.warn('AUTHOR_ALIASES is not valid JSON; ignoring.');
    return {};
  }
}

const authorAliases = loadAuthorAliases();

function normalizeAuthor(authorName: string, authorEmail?: string): string {
  const normalizedName = authorName.toLowerCase().trim();
  const normalizedEmail = authorEmail?.toLowerCase().trim();

  if (authorAliases[normalizedName]) {
    return authorAliases[normalizedName];
  }

  if (normalizedEmail && authorAliases[normalizedEmail]) {
    return authorAliases[normalizedEmail];
  }

  return authorName;
}

function analyzeRepositories(
  repos: GitHubRepository[], 
  dateRange?: string,
  repoFilter?: string[]
): Promise<Analytics> {
  return new Promise(async (resolve) => {
    const config = loadConfig();
    
    // Apply repository filter
    const filteredRepos = repoFilter && repoFilter.length > 0 
      ? repos.filter(repo => repoFilter.includes(repo.name))
      : repos;

    // Determine date range
    const now = moment();
    let startDate = moment().subtract(1, 'year'); // Default: all time (1 year)
    
    switch (dateRange) {
      case '7d':
        startDate = now.clone().subtract(7, 'days');
        break;
      case '30d':
        startDate = now.clone().subtract(30, 'days');
        break;
      case '90d':
        startDate = now.clone().subtract(90, 'days');
        break;
      case 'all':
      default:
        startDate = moment().subtract(10, 'years'); // Extended to capture all historical data
        break;
    }

    const oneWeekAgo = now.clone().subtract(7, 'days');
    const twoWeeksAgo = now.clone().subtract(14, 'days');
    
    let totalCommits = 0;
    let thisWeekCommits = 0;
    let lastWeekCommits = 0;
    const commitsByDay: Record<string, number> = {};
    const commitsByRepo: Record<string, number> = {};
    const commitsByAuthor: Record<string, number> = {};
    const languages: Record<string, number> = {};
    const contributorMap = new Map<string, {
      commits: number;
      repos: Set<string>;
      lastCommit: string;
      totalAdditions: number;
      totalDeletions: number;
      commitsWithStats: number;
    }>();
    
    filteredRepos.forEach(repo => {
      const repoCommits = (repo.commits || []).filter(commit => {
        const commitDate = moment(commit.commit.author.date);
        return commitDate.isAfter(startDate);
      });
      
      commitsByRepo[repo.name] = repoCommits.length;
      totalCommits += repoCommits.length;
      
      // Analyze commits by time and author
      repoCommits.forEach(commit => {
        const commitDate = moment(commit.commit.author.date);
        const dayKey = commitDate.format('YYYY-MM-DD');
        const authorName = normalizeAuthor(commit.commit.author.name, commit.commit.author.email);
        
        commitsByDay[dayKey] = (commitsByDay[dayKey] || 0) + 1;
        commitsByAuthor[authorName] = (commitsByAuthor[authorName] || 0) + 1;
        
        // Track contributor stats
        if (!contributorMap.has(authorName)) {
          contributorMap.set(authorName, {
            commits: 0,
            repos: new Set(),
            lastCommit: commit.commit.author.date,
            totalAdditions: 0,
            totalDeletions: 0,
            commitsWithStats: 0
          });
        }
        
        const contributor = contributorMap.get(authorName)!;
        contributor.commits++;
        contributor.repos.add(repo.name);
        
        // Track diff stats for NLPM calculations
        if (commit.stats) {
          contributor.totalAdditions += commit.stats.additions;
          contributor.totalDeletions += commit.stats.deletions;
          contributor.commitsWithStats++;
        }
        
        // Update last commit if this is more recent
        if (moment(commit.commit.author.date).isAfter(moment(contributor.lastCommit))) {
          contributor.lastCommit = commit.commit.author.date;
        }
        
        if (commitDate.isAfter(oneWeekAgo)) {
          thisWeekCommits++;
        } else if (commitDate.isAfter(twoWeeksAgo)) {
          lastWeekCommits++;
        }
      });
      
      // Analyze languages
      if (repo.languages) {
        Object.entries(repo.languages).forEach(([lang, bytes]) => {
          languages[lang] = (languages[lang] || 0) + bytes;
        });
      }
    });
    
    // Find most active repo
    const mostActiveRepo = Object.entries(commitsByRepo)
      .sort(([,a], [,b]) => b - a)[0]?.[0] || 'None';
    
    // Generate weekly trend
    const weeklyTrend = [];
    const weeksToShow = dateRange === '7d' ? 4 : dateRange === '30d' ? 8 : 12;
    for (let i = weeksToShow - 1; i >= 0; i--) {
      const weekStart = now.clone().subtract(i, 'weeks').startOf('week');
      const weekEnd = weekStart.clone().endOf('week');
      const weekLabel = weekStart.format('MMM DD');
      
      let weekCommits = 0;
      Object.entries(commitsByDay).forEach(([day, count]) => {
        const dayMoment = moment(day);
        if (dayMoment.isBetween(weekStart, weekEnd, null, '[]')) {
          weekCommits += count;
        }
      });
      
      weeklyTrend.push({ week: weekLabel, commits: weekCommits });
    }

    // Generate monthly trend
    const monthlyTrend = [];
    const monthsToShow = dateRange === 'all' ? 12 : 6;
    for (let i = monthsToShow - 1; i >= 0; i--) {
      const monthStart = now.clone().subtract(i, 'months').startOf('month');
      const monthEnd = monthStart.clone().endOf('month');
      const monthLabel = monthStart.format('MMM YYYY');
      
      let monthCommits = 0;
      Object.entries(commitsByDay).forEach(([day, count]) => {
        const dayMoment = moment(day);
        if (dayMoment.isBetween(monthStart, monthEnd, null, '[]')) {
          monthCommits += count;
        }
      });
      
      monthlyTrend.push({ month: monthLabel, commits: monthCommits });
    }

    // Enhanced NLPM calculations with budget distribution
    const budget = config.budget || { total: 50000, currency: 'USD' };
    const nlmpConfig = config.nlmp || { baselineHours: 50, accuracyThreshold: 0.8, minCommitsForStats: 5 };
    
    // Calculate total project NLPM metrics
    let totalNetLines = 0;
    let totalAccuracyWeightedContributions = 0;
    const contributorsWithStats = Array.from(contributorMap.entries()).filter(([, stats]) => 
      stats.commitsWithStats >= nlmpConfig.minCommitsForStats
    );
    
    // First pass: calculate total net lines and accuracy weights
    contributorsWithStats.forEach(([, stats]) => {
      const netLines = stats.totalAdditions - stats.totalDeletions;
      const accuracy = stats.commitsWithStats / stats.commits; // Percentage of commits with stats
      const weightedContribution = Math.abs(netLines) * accuracy;
      
      totalNetLines += netLines;
      totalAccuracyWeightedContributions += weightedContribution;
    });

    // Update NLPM calculation logic
    const contributorStats = Array.from(contributorMap.entries())
      .map(([author, stats]) => {
        const baseStats = {
          author,
          commits: stats.commits,
          repos: Array.from(stats.repos),
          lastCommit: stats.lastCommit
        };

        // Calculate net lines
        const netLines = stats.totalAdditions - stats.totalDeletions;
        // Estimate hours based on net lines
        const estimatedHours = netLines / 50; // 50 net lines per hour
        // Calculate estimated value
        const estimatedValue = estimatedHours * 100; // $100/hour

        // Only include NLPM if we have sufficient stats data
        if (stats.commitsWithStats >= nlmpConfig.minCommitsForStats) {
          const accuracy = stats.commitsWithStats / stats.commits;
          const weightedContribution = Math.abs(netLines) * accuracy;
          const budgetShare = totalAccuracyWeightedContributions > 0 
            ? (weightedContribution / totalAccuracyWeightedContributions) * 100
            : 0;

          return {
            ...baseStats,
            nlpm: {
              netLines,
              estimatedHours: Math.round(estimatedHours * 10) / 10,
              estimatedValue: Math.round(estimatedValue),
              avgNetLinesPerCommit: stats.commitsWithStats > 0 ? 
                netLines / stats.commitsWithStats : 0,
              budgetShare: Math.round(budgetShare * 100) / 100,
              accuracy: Math.round(accuracy * 1000) / 10, // Percentage with 1 decimal
              totalAdditions: stats.totalAdditions,
              totalDeletions: stats.totalDeletions,
              commitsWithStats: stats.commitsWithStats
            }
          };
        }

        return baseStats;
      })
      .sort((a, b) => b.commits - a.commits);

    // Calculate project-level statistics  
    // Fix linter errors by ensuring the type check for 'nlpm' is correct
    const distributedValue = contributorStats
      .reduce((sum, c) => sum + ('nlpm' in c ? c.nlpm.estimatedValue : 0), 0);
    
    const contributorsWithNLPM = contributorStats.filter(c => 'nlpm' in c);
    const averageAccuracy = contributorsWithNLPM.length > 0
      ? contributorsWithNLPM.reduce((sum, c) => sum + (c.nlpm.accuracy || 0), 0) / contributorsWithNLPM.length
      : 0;

    // Generate repo details
    const repoDetails = filteredRepos.map(repo => {
      const repoCommits = (repo.commits || []).filter(commit => {
        const commitDate = moment(commit.commit.author.date);
        return commitDate.isAfter(startDate);
      });
      
      const contributors = new Set(repoCommits.map(c => normalizeAuthor(c.commit.author.name, c.commit.author.email)));
      
      return {
        name: repo.name,
        commits: repoCommits.length,
        contributors: contributors.size,
        languages: repo.languages || {},
        lastActivity: repo.pushed_at
      };
    }).sort((a, b) => b.commits - a.commits);

    resolve({
      overview: {
        totalRepositories: filteredRepos.length,
        totalCommits,
        thisWeekCommits,
        lastWeekCommits,
        mostActiveRepo,
        dateRange: dateRange || 'all',
        filteredRepos: filteredRepos.map(r => r.name)
      },
      commitsByDay,
      commitsByRepo,
      commitsByAuthor,
      languages,
      weeklyTrend,
      monthlyTrend,
      contributorStats,
      repoDetails,
      projectStats: {
        totalBudget: budget.total,
        currency: budget.currency,
        distributedValue: Math.round(distributedValue),
        averageAccuracy: Math.round(averageAccuracy * 10) / 10,
        totalNetLines
      }
    });
  });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const dateRange = searchParams.get('dateRange') || 'all';
    const repoFilter = searchParams.get('repos')?.split(',').filter(Boolean) || [];

    // Read from cache file
    const fs = await import('fs/promises');
    const path = await import('path');
    
    let repos: GitHubRepository[] = [];
    
    try {
      const cachePath = path.join(process.cwd(), 'data', 'cache.json');
      const cacheData = await fs.readFile(cachePath, 'utf8');
      const cache = JSON.parse(cacheData);
      repos = cache.data || [];
      console.log(`Loaded ${repos.length} repositories from cache for analysis`);
    } catch {
      console.log('No cache found, using empty data');
    }
    
    const analytics = await analyzeRepositories(repos, dateRange, repoFilter);
    
    return NextResponse.json({
      success: true,
      analytics,
      timestamp: new Date().toISOString()
    });
  } catch (error: unknown) {
    console.error('Analytics API error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
} 