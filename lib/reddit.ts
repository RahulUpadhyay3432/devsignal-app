// Reddit OAuth API client
// Endpoint: https://oauth.reddit.com
// Auth: OAuth2 client credentials flow (client_id + client_secret)
// Rate limit: 100 queries/minute with registered app
//
// Key functions:
//   getRedditToken(clientId, clientSecret) → string (bearer token)
//   fetchRedditData(toolName, subreddits?, credentials) → RedditData
//   searchAllReddit(toolName, token) → RedditPost[]
//   searchSubreddit(subreddit, query, token) → RedditPost[]
//
// Subreddit selection is driven by persona (see PersonaSelect for mapping).
// This is an optional module — returns { enabled: false } if no credentials.

import type { RedditData, RedditPost } from "./types";

const REDDIT_API = "https://oauth.reddit.com";
const REDDIT_TOKEN_URL = "https://www.reddit.com/api/v1/access_token";

export async function getRedditToken(
  clientId: string,
  clientSecret: string
): Promise<string> {
  // TODO: POST to REDDIT_TOKEN_URL with Basic auth (clientId:clientSecret)
  //       grant_type=client_credentials
  //       User-Agent: process.env.REDDIT_USER_AGENT
  void clientId; void clientSecret; void REDDIT_TOKEN_URL;
  throw new Error("getRedditToken not yet implemented");
}

export async function searchAllReddit(
  toolName: string,
  token: string
): Promise<RedditPost[]> {
  // TODO: GET /search?q={toolName}&sort=new&limit=25&t=year
  void toolName; void token; void REDDIT_API;
  throw new Error("searchAllReddit not yet implemented");
}

export async function searchSubreddit(
  subreddit: string,
  query: string,
  token: string
): Promise<RedditPost[]> {
  // TODO: GET /r/{subreddit}/search?q={query}&restrict_sr=on&sort=new&limit=25
  void subreddit; void query; void token;
  throw new Error("searchSubreddit not yet implemented");
}

export async function fetchRedditData(
  toolName: string,
  subreddits: string[],
  clientId: string,
  clientSecret: string
): Promise<RedditData> {
  // TODO: get token, parallel search all + each subreddit,
  //       build subredditBreakdown, run sentiment via LLM
  void toolName; void subreddits; void clientId; void clientSecret;
  throw new Error("fetchRedditData not yet implemented");
}
