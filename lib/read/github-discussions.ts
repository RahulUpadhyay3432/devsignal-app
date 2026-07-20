// GitHub Discussions signal for the repo's own community health.
// Uses the existing GITHUB_PAT for GraphQL access.
// Degrades silently if Discussions are disabled on the repo or no PAT is set.

export interface GHDiscussionStats {
  totalCount: number;
  topTitles: string[];
  hasDiscussions: boolean;
}

const GH_GRAPHQL = "https://api.github.com/graphql";

export async function fetchGitHubDiscussions(
  owner: string,
  repo: string,
  pat?: string,
): Promise<GHDiscussionStats> {
  const empty: GHDiscussionStats = { totalCount: 0, topTitles: [], hasDiscussions: false };
  if (!pat) return empty;

  try {
    const query = `query($owner:String!,$name:String!){
      repository(owner:$owner,name:$name){
        discussions(first:10,orderBy:{field:CREATED_AT,direction:DESC}){
          totalCount
          nodes{ title }
        }
      }
    }`;
    const res = await fetch(GH_GRAPHQL, {
      method: "POST",
      headers: {
        Authorization: `bearer ${pat}`,
        "Content-Type": "application/json",
        "User-Agent": "DevSignal/1.0",
      },
      body: JSON.stringify({ query, variables: { owner, name: repo } }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return empty;

    const data = await res.json() as {
      data?: { repository?: { discussions?: { totalCount: number; nodes: { title: string }[] } } };
    };
    const disc = data.data?.repository?.discussions;
    if (!disc) return empty;

    return {
      totalCount: disc.totalCount,
      topTitles: disc.nodes.slice(0, 3).map((n) => n.title),
      hasDiscussions: disc.totalCount > 0,
    };
  } catch {
    return empty;
  }
}
