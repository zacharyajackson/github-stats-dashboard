import axios from 'axios';

export interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  description: string | null;
  language: string | null;
  size: number;
  pushed_at: string;
  created_at: string;
  updated_at: string;
  commits?: GitHubCommit[];
  languages?: Record<string, number>;
}

export interface GitHubCommit {
  sha: string;
  commit: {
    author: {
      name: string;
      email: string;
      date: string;
    };
    message: string;
  };
  author: {
    login: string;
    avatar_url: string;
  } | null;
  stats?: {
    total: number;
    additions: number;
    deletions: number;
  };
}

export interface GitHubConfig {
  token: string;
  username: string;
  repositories: string[];
}

export class GitHubClient {
  private client: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  private username: string;
  private repositories: string[];

  constructor(config: GitHubConfig) {
    this.username = config.username;
    this.repositories = config.repositories;
    
    this.client = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': `token ${config.token}`,
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'GitHub-Dashboard-NextJS'
      }
    });
  }

  async getRepositories(): Promise<GitHubRepository[]> {
    try {
      console.log('Fetching repositories...');
      
      // Try to get all accessible repositories
      const response = await this.client.get('/user/repos', {
        params: {
          visibility: 'all',
          affiliation: 'owner,collaborator,organization_member',
          sort: 'updated',
          direction: 'desc',
          per_page: 100
        }
      });
      
      console.log(`Found ${response.data.length} total repositories`);

      // If GITHUB_REPOS is empty, include every accessible repository.
      // Otherwise, filter down to the configured list.
      const filteredRepos: GitHubRepository[] =
        this.repositories.length === 0
          ? response.data
          : response.data.filter((repo: GitHubRepository) =>
              this.repositories.includes(repo.name),
            );

      console.log(`Filtered to ${filteredRepos.length} repositories`);
      
      // If no repos found via /user/repos, try direct access
      if (filteredRepos.length === 0) {
        console.log('Trying direct repository access...');
        const directRepos: GitHubRepository[] = [];
        
        for (const repoName of this.repositories) {
          try {
            const repoResponse = await this.client.get(`/repos/${this.username}/${repoName}`);
            directRepos.push(repoResponse.data);
            console.log(`✅ Successfully accessed ${repoName}`);
          } catch (error: unknown) {
            const errorMessage = error instanceof Error ? error.message : 'Unknown error';
            console.log(`❌ Could not access ${repoName}: ${errorMessage}`);
          }
        }
        
        return directRepos;
      }
      
      return filteredRepos;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('Error fetching repositories:', errorMessage);
      throw error;
    }
  }

  async getRepositoryCommits(repoName: string, since?: string): Promise<GitHubCommit[]> {
    try {
      const allCommits: GitHubCommit[] = [];
      const seenCommits = new Set<string>(); // Track commit SHAs to avoid duplicates
      
      console.log(`📡 Fetching all commits from ALL branches for ${repoName}...`);
      
      try {
        // First, get all branches
        const branchesResponse = await this.client.get(`/repos/${this.username}/${repoName}/branches`);
        const branches = branchesResponse.data;
        console.log(`🌿 Found ${branches.length} branches for ${repoName}: ${branches.map((b: { name: string }) => b.name).slice(0, 5).join(', ')}${branches.length > 5 ? '...' : ''}`);
        
        // Fetch commits from each branch
        for (const branch of branches) {
          console.log(`📡 Fetching commits from branch: ${branch.name}`);
          let page = 1;
          const perPage = 100;
          let branchCommits = 0;

          while (true) {
            const params: Record<string, unknown> = { 
              per_page: perPage,
              page: page,
              sha: branch.name // Specify the branch
            };
            if (since) params.since = since;

            try {
              const response = await this.client.get(
                `/repos/${this.username}/${repoName}/commits`,
                { params }
              );

              const commits = response.data;
              
              if (commits.length === 0) {
                break; // No more commits in this branch
              }
              
              // Filter out duplicate commits (same SHA across branches)
              const newCommits = commits.filter((commit: { sha: string }) => {
                if (seenCommits.has(commit.sha)) {
                  return false;
                }
                seenCommits.add(commit.sha);
                return true;
              });
              
              allCommits.push(...newCommits);
              branchCommits += newCommits.length;
              
              console.log(`📄 Branch ${branch.name} - Page ${page}: ${newCommits.length} new commits (branch total: ${branchCommits})`);
              
              // If we got fewer commits than per_page, we've reached the end of this branch
              if (commits.length < perPage) {
                break;
              }
              
              page++;
              
              // Safety limit per branch
              if (page > 50) {
                console.log(`⚠️  Reached page limit (50) for branch ${branch.name}`);
                break;
              }
              
              // Rate limiting between pages
              await new Promise(resolve => setTimeout(resolve, 300));
            } catch (branchError: unknown) {
              console.log(`⚠️  Could not fetch from branch ${branch.name}:`, branchError instanceof Error ? branchError.message : 'Unknown error');
              break;
            }
          }
          
          console.log(`✅ Branch ${branch.name}: ${branchCommits} unique commits fetched`);
          
          // Rate limiting between branches  
          await new Promise(resolve => setTimeout(resolve, 500));
        }
             } catch {
         console.log(`⚠️  Could not fetch branches for ${repoName}, falling back to default branch only`);
        
        // Fallback: fetch from default branch only
        let page = 1;
        const perPage = 100;

        while (true) {
          const params: Record<string, unknown> = { 
            per_page: perPage,
            page: page
          };
          if (since) params.since = since;

          const response = await this.client.get(
            `/repos/${this.username}/${repoName}/commits`,
            { params }
          );

          const commits = response.data;
          
          if (commits.length === 0) {
            break;
          }

          allCommits.push(...commits);
          console.log(`📄 Page ${page}: ${commits.length} commits (total: ${allCommits.length})`);

          if (commits.length < perPage) {
            break;
          }

          page++;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
      
      console.log(`✅ Total unique commits fetched for ${repoName}: ${allCommits.length}`);
      return allCommits;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`Error fetching commits for ${repoName}:`, errorMessage);
      return [];
    }
  }

  async getLanguages(repoName: string): Promise<Record<string, number>> {
    try {
      const response = await this.client.get(`/repos/${this.username}/${repoName}/languages`);
      return response.data;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`Error fetching languages for ${repoName}:`, errorMessage);
      return {};
    }
  }

  async enrichCommitsWithStats(repoName: string, commits: GitHubCommit[]): Promise<GitHubCommit[]> {
    try {
      console.log(`📊 Enriching ${commits.length} commits with diff stats for ${repoName}...`);
      
      const enrichedCommits: GitHubCommit[] = [];
      
      for (let i = 0; i < commits.length; i++) {
        const commit = commits[i];
        try {
          const response = await this.client.get(
            `/repos/${this.username}/${repoName}/commits/${commit.sha}`
          );
          
          const commitWithStats = {
            ...commit,
            stats: response.data.stats
          };
          
          enrichedCommits.push(commitWithStats);
          
          // Progress logging every 50 commits
          if ((i + 1) % 50 === 0) {
            console.log(`📊 Enriched ${i + 1}/${commits.length} commits with stats`);
          }
          
          // Rate limiting to avoid hitting GitHub API limits (reduced to 150ms for faster processing)
          await new Promise(resolve => setTimeout(resolve, 150));
        } catch (error) {
          console.log(`⚠️ Could not get stats for commit ${commit.sha.substring(0, 8)}: ${error instanceof Error ? error.message : 'Unknown error'}`);
          // If we can't get stats for a commit, keep it without stats
          enrichedCommits.push(commit);
        }
      }
      
      const commitsWithStats = enrichedCommits.filter(c => c.stats).length;
      const accuracy = commits.length > 0 ? Math.round((commitsWithStats / commits.length) * 100) : 0;
      
      console.log(`✅ Enriched ${commitsWithStats}/${commits.length} commits with stats (${accuracy}% success rate)`);
      return enrichedCommits;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`Error enriching commits for ${repoName}:`, errorMessage);
      return commits; // Return original commits if enrichment fails
    }
  }

  async getAllRepositoryData(): Promise<GitHubRepository[]> {
    const repos = await this.getRepositories();
    const repoData: GitHubRepository[] = [];

    console.log(`Processing ${repos.length} repositories...`);

    for (const repo of repos) {
      console.log(`Fetching data for ${repo.name}...`);
      
      const [commits, languages] = await Promise.all([
        this.getRepositoryCommits(repo.name),
        this.getLanguages(repo.name)
      ]);

      // Enrich commits with diff stats for NLPM calculations
      const enrichedCommits = await this.enrichCommitsWithStats(repo.name, commits);

      repoData.push({
        ...repo,
        commits: enrichedCommits,
        languages
      });

      // Rate limiting
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    console.log(`Completed processing ${repoData.length} repositories`);
    return repoData;
  }
} 