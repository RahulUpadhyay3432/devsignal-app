// ============================================================
// DevSignal — Central Type Definitions
// All data models derived from Architecture Spec v2
// ============================================================

// -----------------------------------------------------------
// ENUMS & LITERALS
// -----------------------------------------------------------

export type DeveloperPersona =
  | "backend"
  | "frontend"
  | "devops"
  | "data-engineer"
  | "ml-engineer"
  | "fullstack"
  | "platform"
  | "security";

export type PackageEcosystem =
  | "npm"
  | "pypi"
  | "crates"
  | "go"
  | "maven"
  | "unknown";

export type LLMProvider = "groq" | "openai" | "anthropic";

export type GTMGrade = "A+" | "A" | "B" | "C" | "D" | "F";

export type RecommendationEffort = "low" | "medium" | "high";

export type RecommendationTimeline =
  | "this week"
  | "this month"
  | "this quarter";

export type ModuleName =
  | "github"
  | "community"
  | "content"
  | "packages"
  | "search";

export type ProgressStatus = "pending" | "loading" | "done" | "error";

// -----------------------------------------------------------
// INPUT MODELS
// -----------------------------------------------------------

/** Raw form values submitted by the user */
export interface UserInput {
  /** e.g. "https://github.com/apache/kafka" */
  repoUrl: string;
  /** One-sentence description of what the tool does */
  description: string;
  /** Target developer persona */
  persona: DeveloperPersona;
  /** Overrides from Advanced expand section */
  advanced?: AdvancedInput;
  /** BYO API keys (never persisted server-side) */
  apiKeys?: ApiKeys;
}

/** Advanced (collapsed) form overrides */
export interface AdvancedInput {
  keywords?: string[];
  packageName?: string;
  competitorRepoUrls?: string[];
  websiteUrl?: string;
  twitterHandle?: string;
  discordInvite?: string;
  slackUrl?: string;
  linkedinCompanyPage?: string;
}

/** User-provided BYO API keys (stored in sessionStorage, never in the DB) */
export interface ApiKeys {
  // Search + data providers
  githubPat?: string;
  serperApiKey?: string;
  braveApiKey?: string;
  tavilyApiKey?: string;
  exaApiKey?: string;
  jinaApiKey?: string;
  youtubeApiKey?: string;
  librariesIoApiKey?: string;
  stackExchangeApiKey?: string;
  redditClientId?: string;
  redditClientSecret?: string;
  productHuntApiKey?: string;
  // LLM providers
  llmProvider?: LLMProvider;
  llmApiKey?: string;        // active provider's key (resolved from the three below)
  groqApiKey?: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
}

// -----------------------------------------------------------
// AUTO-DETECTION MODELS
// -----------------------------------------------------------

/** Parsed GitHub URL components */
export interface ParsedRepoUrl {
  owner: string;
  repo: string;
  fullName: string;
}

/** Output of the auto-detect engine (Phase 1) */
export interface AutoDetectResult {
  repoName: string;
  orgName: string;
  description: string;
  primaryLanguage: string;
  ecosystem: PackageEcosystem;
  homepageUrl: string | null;
  license: string | null;
  topics: string[];
  hasDiscussions: boolean;
  /** LLM-extracted keywords */
  keywords: string[];
  /** LLM-inferred product category */
  category: string;
  /** LLM-suggested competitors */
  competitors: string[];
  /** LLM-suggested target persona */
  suggestedPersona: DeveloperPersona;
  /** LLM-suggested subreddits */
  relevantSubreddits: string[];
  /** LLM-suggested Stack Overflow tags */
  relevantSoTags: string[];
  /** Problem statement for search queries */
  problemStatement: string;
  /** Auto-detected package name */
  packageName: string | null;
  /** Auto-detected from README */
  twitterHandle: string | null;
  discordInvite: string | null;
  slackUrl: string | null;
  docsUrl: string | null;
}

// -----------------------------------------------------------
// GITHUB MODELS
// -----------------------------------------------------------

export interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  description: string | null;
  language: string | null;
  license: string | null;
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  size: number;
  homepage: string | null;
  topics: string[];
  hasDiscussions: boolean;
  createdAt: string;
  pushedAt: string;
  defaultBranch: string;
}

/** Weekly commit activity (last 52 weeks) */
export interface CommitActivity {
  week: number; // Unix timestamp
  total: number;
  days: number[]; // [sun, mon, tue, wed, thu, fri, sat]
}

/** Contributor stats */
export interface ContributorStats {
  login: string;
  totalCommits: number;
  weeks: {
    week: number;
    additions: number;
    deletions: number;
    commits: number;
  }[];
}

/** Owner vs community participation */
export interface ParticipationStats {
  owner: number[]; // 52 weeks
  all: number[]; // 52 weeks (owner + community)
}

export interface Release {
  tagName: string;
  name: string | null;
  publishedAt: string;
  draft: boolean;
  prerelease: boolean;
}

export interface PullRequest {
  number: number;
  title: string;
  state: string;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  user: string;
}

export interface GitHubIssue {
  number: number;
  title: string;
  state: string;
  createdAt: string;
  closedAt: string | null;
  comments: number;
  user: string;
  firstResponseAt: string | null;
}

export interface GitHubDiscussion {
  title: string;
  createdAt: string;
  commentsCount: number;
  hasAnswer: boolean;
  categoryName: string;
}

export interface CrossRepoMention {
  type: "issue" | "pr" | "code" | "readme";
  repoFullName: string;
  title: string;
  url: string;
  stars?: number;
  createdAt?: string;
}

/** Aggregated GitHub Health data for the scoring module */
export interface GitHubHealthData {
  repo: GitHubRepo;
  commitActivity: CommitActivity[];
  contributors: ContributorStats[];
  participation: ParticipationStats;
  releases: Release[];
  pullRequests: PullRequest[];
  issues: GitHubIssue[];
  discussions: GitHubDiscussion[] | null;
  discussionsTotalCount: number;
  crossRepoMentions: CrossRepoMention[];
  stargazerTimestamps: string[]; // ISO dates for star velocity chart
  readmeContent: string | null;
  /** Computed derived metrics */
  derived: {
    medianPrMergeTimeHours: number | null;
    medianIssueAgeHours: number | null;
    medianIssueFirstResponseHours: number | null;
    weeklyStarVelocity: number[]; // stars per week
    contributorCount: number;
    communityCommitPct: number; // % of commits from non-owners
    releaseFrequencyDays: number | null; // avg days between releases
  };
}

// -----------------------------------------------------------
// COMMUNITY MODELS
// -----------------------------------------------------------

export interface HackerNewsStory {
  objectID: string;
  title: string;
  url: string | null;
  author: string;
  points: number;
  numComments: number;
  createdAt: string;
  storyUrl: string;
}

export interface HackerNewsComment {
  objectID: string;
  author: string;
  text: string;
  createdAt: string;
  storyId: string;
}

export interface HackerNewsData {
  stories: HackerNewsStory[];
  comments: HackerNewsComment[];
  /** LLM sentiment analysis of top comments */
  sentiment: {
    positive: number; // percentage
    neutral: number;
    negative: number;
    keyThemes: string[];
  } | null;
  /** Stories in last 90 days */
  recentStoryCount: number;
  avgPoints: number;
}

export interface StackOverflowQuestion {
  questionId: number;
  title: string;
  score: number;
  viewCount: number;
  answerCount: number;
  isAnswered: boolean;
  createdDate: number; // Unix timestamp
  tags: string[];
  link: string;
}

export interface StackOverflowTagInfo {
  name: string;
  count: number;
}

export interface StackOverflowData {
  questions: StackOverflowQuestion[];
  tagInfo: StackOverflowTagInfo | null;
  unansweredQuestions: StackOverflowQuestion[];
  derived: {
    totalQuestions: number;
    answerRate: number; // percentage
    medianScore: number;
    questionTrend: "growing" | "stable" | "declining";
  };
}

export interface RedditPost {
  id: string;
  title: string;
  subreddit: string;
  score: number;
  numComments: number;
  createdUtc: number;
  url: string;
  selftext: string;
  isSelf: boolean;
}

export interface RedditData {
  posts: RedditPost[];
  subredditBreakdown: Record<string, number>; // subreddit → mention count
  sentiment: {
    positive: number;
    neutral: number;
    negative: number;
  } | null;
  enabled: boolean; // false if no Reddit API keys configured
}

export interface DevToArticle {
  id: number;
  title: string;
  url: string;
  positiveReactionsCount: number;
  commentsCount: number;
  publishedAt: string;
  readingTimeMinutes: number;
  authorName: string;
  tags: string[];
}

export interface DevToData {
  articles: DevToArticle[];
  derived: {
    totalArticles: number;
    totalReactions: number;
    latestPublishedAt: string | null;
  };
}

/** All community signal data aggregated */
export interface CommunityBuzzData {
  hackernews: HackerNewsData;
  stackoverflow: StackOverflowData;
  reddit: RedditData;
  devto: DevToData;
}

// -----------------------------------------------------------
// CONTENT LANDSCAPE MODELS
// -----------------------------------------------------------

export interface YouTubeVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  thumbnailUrl: string;
}

export interface YouTubeData {
  tutorials: YouTubeVideo[];
  recentVideos: YouTubeVideo[];
  derived: {
    totalVideos: number;
    totalViews: number;
    latestVideoDate: string | null;
    avgViewsPerVideo: number;
    topCreators: { channel: string; totalViews: number }[];
  };
  enabled: boolean;
}

/** Generic blog post (Medium, Substack, Hashnode, etc.) */
export interface BlogPost {
  title: string;
  url: string;
  source: "medium" | "substack" | "hashnode" | "freecodecamp" | "kaggle" | "other";
  snippet: string;
  date: string | null;
  position: number; // SERP position
}

export interface BlogsData {
  byPlatform: {
    medium: BlogPost[];
    substack: BlogPost[];
    hashnode: BlogPost[];
    freecodecamp: BlogPost[];
    kaggle: BlogPost[];
  };
  derived: {
    totalByPlatform: Record<string, number>;
    freshContentPct: number; // % from last 90 days
    contentDiversityScore: number; // 0-1 based on platform spread
  };
}

export interface ProductHuntLaunch {
  name: string;
  tagline: string;
  votesCount: number;
  commentsCount: number;
  createdAt: string;
  url: string;
  topics: string[];
}

export interface ProductHuntData {
  launches: ProductHuntLaunch[];
  enabled: boolean;
}

/** Aggregated Content Landscape data */
export interface ContentLandscapeData {
  youtube: YouTubeData;
  blogs: BlogsData;
  producthunt: ProductHuntData;
}

// -----------------------------------------------------------
// PACKAGE ADOPTION MODELS
// -----------------------------------------------------------

export interface NpmDownloadPoint {
  day: string; // "YYYY-MM-DD"
  downloads: number;
}

export interface NpmData {
  packageName: string;
  weeklyDownloads: number;
  monthlyDownloads: number;
  downloadTimeSeries: NpmDownloadPoint[];
  latestVersion: string | null;
  totalVersions: number;
  maintainers: string[];
  dependencyCount: number;
  enabled: boolean; // false if no npm package detected
}

export interface PyPIDownloadPoint {
  date: string;
  downloads: number;
}

export interface PyPIData {
  packageName: string;
  lastDay: number;
  lastWeek: number;
  lastMonth: number;
  downloadTimeSeries: PyPIDownloadPoint[];
  latestVersion: string | null;
  python3Share: number; // percentage
  enabled: boolean;
}

export interface LibrariesIoData {
  platform: string;
  packageName: string;
  dependentsCount: number;
  dependentReposCount: number;
  sourcerank: number;
  latestReleaseNumber: string | null;
  latestReleasePublishedAt: string | null;
  repositoryUrl: string | null;
  keywords: string[];
  enabled: boolean;
}

/** Aggregated Package Adoption data */
export interface PackageAdoptionData {
  npm: NpmData;
  pypi: PyPIData;
  libraries: LibrariesIoData;
  /** GitHub code search: repos with package in dependency file */
  githubDependencyRepos: CrossRepoMention[];
}

// -----------------------------------------------------------
// SEARCH VISIBILITY MODELS
// -----------------------------------------------------------

export interface SerperSearchResult {
  position: number;
  title: string;
  link: string;
  snippet: string;
  date: string | null;
  displayedLink: string;
}

export interface SerperQuery {
  query: string;
  /** Category for grouping results */
  category:
    | "direct"
    | "platform"
    | "category-intent"
    | "integration"
    | "community";
  results: SerperSearchResult[];
  toolRank: number | null; // position of the tool in results (null if not found)
}

export interface SearchVisibilityData {
  queries: SerperQuery[];
  derived: {
    primaryKeywordRank: number | null;
    avgSecondaryKeywordRank: number | null;
    appearsInBestOfLists: boolean;
    bestOfListCount: number; // how many "best X" lists it appears in
    appearsInVsComparisons: boolean;
    hasHowToContent: boolean;
    appearsAsAlternative: boolean;
    integrationPresence: boolean;
  };
  enabled: boolean;
}

// -----------------------------------------------------------
// SCORING MODELS
// -----------------------------------------------------------

export interface SubScore {
  label: string;
  value: number; // 0-100
  weight: number; // 0-1
  evidence: string;
}

export interface ModuleScore {
  module: ModuleName;
  score: number; // 0-100, weighted
  rawScore: number; // 0-100, unweighted
  weight: number; // global weight (0-1)
  subScores: SubScore[];
  grade: GTMGrade;
}

export interface GTMScore {
  composite: number; // 0-100
  grade: GTMGrade;
  modules: Record<ModuleName, ModuleScore>;
  computedAt: string; // ISO timestamp
}

// Grade thresholds from spec:
// 90-100 = A+, 80-89 = A, 65-79 = B, 50-64 = C, 30-49 = D, 0-29 = F

// -----------------------------------------------------------
// LLM ANALYSIS MODELS
// -----------------------------------------------------------

/** Output of LLM Call 1 — keyword extraction */
export interface KeywordExtractionResult {
  keywords: string[];
  category: string;
  competitors: string[];
  targetPersona: string;
  relevantSubreddits: string[];
  relevantSoTags: string[];
  problemStatement: string;
}

export interface Strength {
  title: string;
  evidence: string;
  dataPoints: string[];
}

export interface Gap {
  title: string;
  evidence: string;
  opportunity: string;
  dataPoints: string[];
}

export interface CrossSignalInsight {
  insight: string;
  signals: ModuleName[];
  implication: string;
}

export interface Recommendation {
  priority: number; // 1 = highest
  action: string;
  expectedImpact: string;
  effort: RecommendationEffort;
  timeline: RecommendationTimeline;
  /** 2-4 concrete execution steps shown in the "How to execute" expander. */
  howTo?: string[];
}

export interface ContentLandscapeSummary {
  whereDevelopersYouFindYou: Partial<Record<string, number>>;
  contentGaps: string[];
  topContentCreators: string[];
}

/** Output of LLM Call 2 — cross-signal analysis */
export interface CrossSignalAnalysis {
  executiveSummary: string;
  overallGradeRationale: string;
  strengths: Strength[];
  gaps: Gap[];
  crossSignalInsights: CrossSignalInsight[];
  recommendations: Recommendation[];
  contentLandscapeSummary: ContentLandscapeSummary;
  competitivePositioning: string;
}

/** Output of LLM Call 3 — README quality */
export interface ReadmeQuality {
  score: number; // 0-100
  checks: {
    hasValueProp: boolean;
    hasInstallInstructions: boolean;
    hasQuickStart: boolean;
    hasBadges: boolean;
    hasApiDocs: boolean;
    hasScreenshot: boolean;
    hasContributingGuide: boolean;
    hasCommunityLinks: boolean;
    hasComparisonSection: boolean;
    hasSeoKeywords: boolean;
  };
  improvements: string[];
}

// -----------------------------------------------------------
// ORCHESTRATION MODELS
// -----------------------------------------------------------

/** Full input passed to /api/analyze */
export interface AnalysisInput {
  parsed: ParsedRepoUrl;
  userInput: UserInput;
  autoDetect: AutoDetectResult;
}

/** Progress update for progressive loading on the frontend */
export interface ProgressUpdate {
  module: ModuleName | "auto-detect" | "scoring" | "insights";
  status: ProgressStatus;
  message?: string;
  data?: unknown;
}

/** Saved report record (Supabase row) */
export interface ReportRecord {
  id: string; // UUID — used in /report/[id]
  createdAt: string;
  repoFullName: string;
  repoUrl: string;
  toolDescription: string;
  persona: DeveloperPersona;
  score: GTMScore;
  githubData: GitHubHealthData;
  communityData: CommunityBuzzData;
  contentData: ContentLandscapeData;
  packagesData: PackageAdoptionData;
  searchData: SearchVisibilityData;
  analysis: CrossSignalAnalysis;
  readmeQuality: ReadmeQuality;
  autoDetect: AutoDetectResult;
}

/** Lightweight summary for list views (no full raw data) */
export interface ReportSummary {
  id: string;
  createdAt: string;
  repoFullName: string;
  repoUrl: string;
  compositeScore: number;
  grade: GTMGrade;
}
