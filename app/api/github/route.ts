import { NextResponse } from 'next/server';
import { GitHubClient, GitHubRepository } from '@/lib/github-client';
import { loadConfig } from '@/lib/config';
import fs from 'fs/promises';
import path from 'path';

interface CacheData {
  success: boolean;
  data: GitHubRepository[];
  timestamp: string;
  warning?: string;
}

// Global lock to prevent multiple simultaneous GitHub API calls
let isRefreshing = false;
const refreshPromises = new Map<string, Promise<CacheData>>();

async function loadCache(): Promise<CacheData | null> {
  try {
    const cachePath = path.join(process.cwd(), 'data', 'cache.json');
    const cacheData = await fs.readFile(cachePath, 'utf8');
    const cache = JSON.parse(cacheData) as CacheData;
    return cache;
  } catch {
    return null;
  }
}

async function saveCache(data: GitHubRepository[]): Promise<CacheData> {
  const cacheData: CacheData = {
    success: true,
    data,
    timestamp: new Date().toISOString()
  };
  
  const cacheDir = path.join(process.cwd(), 'data');
  const cachePath = path.join(cacheDir, 'cache.json');
  
  // Ensure directory exists
  try {
    await fs.access(cacheDir);
  } catch {
    await fs.mkdir(cacheDir, { recursive: true });
  }
  
  await fs.writeFile(cachePath, JSON.stringify(cacheData, null, 2));
  return cacheData;
}

function isCacheFresh(cache: CacheData | null, maxAgeMinutes = 60): boolean {
  if (!cache || !cache.timestamp) return false;
  
  const cacheTime = new Date(cache.timestamp);
  const now = new Date();
  const ageMinutes = (now.getTime() - cacheTime.getTime()) / (1000 * 60);
  
  return ageMinutes < maxAgeMinutes;
}

export async function GET() {
  try {
    // Check if we have fresh cached data first
    const cache = await loadCache();
    if (cache && isCacheFresh(cache, 30)) { // 30 minute cache
      console.log(`📋 Using fresh cached data (${cache.data?.length || 0} repositories)`);
      return NextResponse.json(cache);
    }
    
    // If another request is already refreshing, wait for it
    const refreshKey = 'github-data';
    if (refreshPromises.has(refreshKey)) {
      console.log('⏳ Waiting for ongoing GitHub data refresh...');
      const result = await refreshPromises.get(refreshKey);
      return NextResponse.json(result);
    }
    
    // Prevent multiple simultaneous refreshes
    if (isRefreshing) {
      console.log('🔄 GitHub data refresh already in progress, returning cached data if available');
      if (cache) {
        return NextResponse.json(cache);
      }
      // If no cache, wait a bit and try again
      await new Promise(resolve => setTimeout(resolve, 2000));
      const freshCache = await loadCache();
      if (freshCache) {
        return NextResponse.json(freshCache);
      }
    }
    
    // Start the refresh process
    isRefreshing = true;
    console.log('🚀 Starting GitHub data refresh...');
    
    const refreshPromise = (async () => {
      try {
        const config = loadConfig();
        const client = new GitHubClient(config.github);
        
        console.log('🔄 Fetching fresh GitHub data...');
        const repositories = await client.getAllRepositoryData();
        
        const result = await saveCache(repositories);
        console.log(`💾 Cache updated with ${repositories.length} repositories`);
        
        // Log total commits for verification
        const totalCommits = repositories.reduce((sum, repo) => sum + (repo.commits?.length || 0), 0);
        console.log(`📊 Total commits cached: ${totalCommits}`);
        
        return result;
      } finally {
        isRefreshing = false;
      }
    })();
    
    // Store the promise so other concurrent requests can wait for it
    refreshPromises.set(refreshKey, refreshPromise);
    
    try {
      const result = await refreshPromise;
      return NextResponse.json(result);
    } finally {
      refreshPromises.delete(refreshKey);
    }
    
  } catch (error: unknown) {
    isRefreshing = false;
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('GitHub API Error:', errorMessage);
    
    // Try to return cached data as fallback
    const cache = await loadCache();
    if (cache) {
      console.log('⚠️ Returning cached data due to API error');
      return NextResponse.json({
        ...cache,
        warning: 'Using cached data due to API error'
      });
    }
    
    return NextResponse.json(
      { 
        success: false, 
        error: errorMessage 
      },
      { status: 500 }
    );
  }
}

export async function POST() {
  // Force refresh by clearing the cache freshness and calling GET
  console.log('🔄 Force refresh requested');
  return GET();
} 