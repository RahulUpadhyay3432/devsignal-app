// Scoring Engine — pure computation, zero side effects, zero external calls.
// Implements all scoring algorithms from spec § 5.1–5.5 exactly.
// Every sub-score maps directly to a row in the spec tables.
//
// Module weights:
//   GitHub Health     0.25
//   Community Buzz    0.20
//   Content Landscape 0.20
//   Package Adoption  0.15
//   Search Visibility 0.20
//
// Grade: A+(90+) A(80+) B(65+) C(50+) D(30+) F(<30)

import { clamp, logNormalize } from "@/utils/normalize";
import type {
  GTMScore,
  GTMGrade,
  ModuleScore,
  SubScore,
  ModuleName,
  GitHubHealthData,
  CommunityBuzzData,
  ContentLandscapeData,
  PackageAdoptionData,
  SearchVisibilityData,
} from "./types";

const WEIGHTS: Record<ModuleName, number> = {
  github:    0.25,
  community: 0.20,
  content:   0.20,
  packages:  0.15,
  search:    0.20,
};

// ─── Utilities ────────────────────────────────────────────────────────────────

export function gradeFromScore(score: number): GTMGrade {
  if (score >= 90) return "A+";
  if (score >= 80) return "A";
  if (score >= 65) return "B";
  if (score >= 50) return "C";
  if (score >= 30) return "D";
  return "F";
}

function sub(label: string, value: number, weight: number, evidence: string): SubScore {
  return { label, value: clamp(Math.round(value), 0, 100), weight, evidence };
}

function weightedSum(subs: SubScore[]): number {
  const totalWeight = subs.reduce((s, x) => s + x.weight, 0);
  if (totalWeight === 0) return 0;
  const raw = subs.reduce((s, x) => s + x.value * x.weight, 0) / totalWeight;
  return clamp(Math.round(raw), 0, 100);
}

function makeModule(
  module: ModuleName,
  subs: SubScore[]
): ModuleScore {
  const rawScore = weightedSum(subs);
  const grade = gradeFromScore(rawScore);
  return {
    module,
    score: rawScore * WEIGHTS[module],
    rawScore,
    weight: WEIGHTS[module],
    subScores: subs,
    grade,
  };
}

// ─── § 5.1 GitHub Health ─────────────────────────────────────────────────────

export function scoreStarCount(stars: number): number {
  if (stars >= 50_000) return 100;
  if (stars >= 5_000)  return 80;
  if (stars >= 500)    return 60;
  if (stars >= 50)     return 30;
  return 10;
}

export function scoreStarVelocity(weeklyDeltas: number[]): number {
  if (weeklyDeltas.length < 2) return 0;
  const recent4 = weeklyDeltas.slice(-4);
  const prior4  = weeklyDeltas.slice(-8, -4);
  const recentAvg = recent4.reduce((s, n) => s + n, 0) / recent4.length;
  const priorAvg  = prior4.length ? prior4.reduce((s, n) => s + n, 0) / prior4.length : recentAvg;
  if (priorAvg === 0) return recentAvg > 0 ? 80 : 0;
  const growthPct = ((recentAvg - priorAvg) / priorAvg) * 100;
  // Normalize: >50% growth/week → 100, flat → 50, declining → 0
  return clamp(Math.round(50 + growthPct), 0, 100);
}

export function scoreForkStarRatio(forks: number, stars: number): number {
  if (stars === 0) return 0;
  const ratio = forks / stars;
  if (ratio >= 0.3) return 100;
  if (ratio >= 0.2) return 80;
  if (ratio >= 0.1) return 60;
  if (ratio >= 0.05) return 40;
  return 20;
}

export function scoreIssueAge(medianHours: number | null): number {
  if (medianHours === null) return 0;
  const days = medianHours / 24;
  if (days <= 7)  return 100;
  if (days <= 30) return 70;
  if (days <= 90) return 40;
  return 20;
}

export function scorePrMergeTime(medianHours: number | null): number {
  if (medianHours === null) return 0;
  if (medianHours <= 24)  return 100;
  if (medianHours <= 72)  return 70;
  if (medianHours <= 168) return 40; // 7 days
  return 20;
}

export function scoreContributorCount(count: number): number {
  if (count >= 200) return 100;
  if (count >= 50)  return 70;
  if (count >= 10)  return 40;
  if (count >= 1)   return 10;
  return 0;
}

export function scoreCommitFrequency(weeklyAvg: number): number {
  if (weeklyAvg >= 10) return 100;
  if (weeklyAvg >= 5)  return 70;
  if (weeklyAvg >= 1)  return 40;
  return 10;
}

export function scoreCommunityCommitPct(pct: number): number {
  if (pct >= 50) return 100;
  if (pct >= 30) return 70;
  if (pct >= 10) return 40;
  return 20;
}

export function scoreReleaseFrequency(avgDaysBetween: number | null): number {
  if (avgDaysBetween === null) return 10;
  if (avgDaysBetween <= 30)  return 100;
  if (avgDaysBetween <= 90)  return 70;
  if (avgDaysBetween <= 180) return 40;
  return 10;
}

export function scoreDiscussionHealth(
  totalCount: number,
  answerRate: number
): number {
  if (totalCount === 0) return 0;
  const countScore   = Math.min(100, (totalCount / 50) * 100);
  const answerScore  = answerRate * 100;
  return Math.round((countScore + answerScore) / 2);
}

export function computeGitHubScore(data: GitHubHealthData): ModuleScore {
  const { repo, derived, commitActivity, discussions, discussionsTotalCount, crossRepoMentions } = data;

  // Commit frequency: average over last 12 weeks
  const last12 = commitActivity.slice(-12);
  const weeklyAvg = last12.length
    ? last12.reduce((s, w) => s + w.total, 0) / last12.length
    : 0;

  // Star velocity from weekly totals (use commit activity weeks as proxy length if no stargazer ts)
  const starVelocity = scoreStarVelocity(last12.map((w) => w.total));

  // Discussion answer rate
  const answeredDiscussions = discussions?.filter((d) => d.hasAnswer).length ?? 0;
  const discussionAnswerRate =
    discussionsTotalCount > 0 ? answeredDiscussions / discussionsTotalCount : 0;

  // Cross-repo bonus (0–20 extra points, capped at 100 total)
  const crossRepoBonus = crossRepoMentions.length >= 50 ? 20
    : crossRepoMentions.length >= 10 ? 12
    : crossRepoMentions.length >= 1  ? 6
    : 0;

  const subs: SubScore[] = [
    sub("Star count",          scoreStarCount(repo.stars),                             0.15, `${repo.stars.toLocaleString()} stars`),
    sub("Star velocity",       starVelocity,                                            0.10, "Week-over-week commit momentum (proxy for star growth)"),
    sub("Fork/star ratio",     scoreForkStarRatio(repo.forks, repo.stars),             0.08, `${repo.forks} forks / ${repo.stars} stars = ${(repo.forks/Math.max(repo.stars,1)).toFixed(2)}`),
    sub("Issue response time", scoreIssueAge(derived.medianIssueAgeHours),              0.12, derived.medianIssueAgeHours !== null ? `Median open issue age: ${Math.round(derived.medianIssueAgeHours/24)}d` : "No open issues data"),
    sub("PR merge speed",      scorePrMergeTime(derived.medianPrMergeTimeHours),        0.12, derived.medianPrMergeTimeHours !== null ? `Median merge time: ${Math.round(derived.medianPrMergeTimeHours)}h` : "No PR data"),
    sub("Contributor count",   scoreContributorCount(derived.contributorCount),         0.12, `${derived.contributorCount} contributors`),
    sub("Commit frequency",    scoreCommitFrequency(weeklyAvg),                         0.12, `~${weeklyAvg.toFixed(1)} commits/week (last 12w)`),
    sub("Community commits",   scoreCommunityCommitPct(derived.communityCommitPct),     0.10, `${Math.round(derived.communityCommitPct)}% of commits from community`),
    sub("Release cadence",     scoreReleaseFrequency(derived.releaseFrequencyDays),     0.09, derived.releaseFrequencyDays !== null ? `~${Math.round(derived.releaseFrequencyDays)}d between releases` : "No releases"),
  ];

  if (discussionsTotalCount > 0) {
    subs.push(sub("Discussion health", scoreDiscussionHealth(discussionsTotalCount, discussionAnswerRate), 0.10, `${discussionsTotalCount} discussions, ${Math.round(discussionAnswerRate*100)}% answered`));
  }

  // Apply cross-repo bonus
  const base = makeModule("github", subs);
  const boosted = Math.min(100, base.rawScore + crossRepoBonus);
  return { ...base, rawScore: boosted, score: boosted * WEIGHTS.github, grade: gradeFromScore(boosted) };
}

// ─── § 5.2 Community Buzz ────────────────────────────────────────────────────

export function scoreHNStoryCount(count90d: number): number {
  if (count90d >= 10) return 100;
  if (count90d >= 4)  return 70;
  if (count90d >= 1)  return 40;
  return 0;
}

export function scoreHNAvgPoints(avg: number): number {
  if (avg >= 100) return 100;
  if (avg >= 20)  return 80;
  if (avg >= 5)   return 50;
  return 20;
}

export function scoreSOQuestionCount(total: number): number {
  if (total >= 1_000) return 100;
  if (total >= 100)   return 80;
  if (total >= 10)    return 60;
  if (total >= 1)     return 30;
  return 0;
}

export function scoreCrossRepoMentions(count: number): number {
  if (count >= 200) return 100;
  if (count >= 50)  return 80;
  if (count >= 10)  return 50;
  if (count >= 1)   return 20;
  return 0;
}

export function computeCommunityScore(
  data: CommunityBuzzData,
  crossRepoCount: number
): ModuleScore {
  const { hackernews: hn, stackoverflow: so, reddit, devto } = data;

  const subs: SubScore[] = [
    sub("HN stories (90d)",     scoreHNStoryCount(hn.recentStoryCount),                0.18, `${hn.recentStoryCount} HN stories in last 90 days`),
    sub("HN avg points",        scoreHNAvgPoints(hn.avgPoints),                         0.12, `Average ${hn.avgPoints.toFixed(0)} points per story`),
    sub("HN sentiment",         (hn.sentiment?.positive ?? 50),                         0.10, hn.sentiment ? `${hn.sentiment.positive.toFixed(0)}% positive sentiment` : "Sentiment not analyzed"),
    sub("SO question count",    scoreSOQuestionCount(so.derived.totalQuestions),        0.18, `${so.derived.totalQuestions} Stack Overflow questions`),
    sub("SO answer rate",       so.derived.answerRate,                                  0.12, `${so.derived.answerRate.toFixed(0)}% of questions answered`),
    sub("Cross-repo mentions",  scoreCrossRepoMentions(crossRepoCount),                 0.18, `${crossRepoCount} repos reference this tool`),
    sub("Dev.to traction",      Math.min(100, (devto.derived.totalArticles / 20) * 100), 0.12, `${devto.derived.totalArticles} Dev.to articles`),
  ];

  if (reddit.enabled && reddit.posts.length > 0) {
    subs.push(sub("Reddit mentions", Math.min(100, (reddit.posts.length / 30) * 100), 0.10, `${reddit.posts.length} Reddit mentions`));
  }

  return makeModule("community", subs);
}

// ─── § 5.3 Content Landscape ─────────────────────────────────────────────────

export function scoreTutorialCount(count: number): number {
  if (count >= 100) return 100;
  if (count >= 20)  return 80;
  if (count >= 5)   return 60;
  if (count >= 1)   return 30;
  return 0;
}

export function scoreTutorialViews(totalViews: number): number {
  // Logarithmic: 0 → 0, 1K → 20, 10K → 40, 100K → 60, 1M → 80, 10M+ → 100
  return Math.round(logNormalize(totalViews, 7)); // log10(10M) = 7
}

export function scoreTutorialRecency(latestDateISO: string | null): number {
  if (!latestDateISO) return 0;
  const daysSince = (Date.now() - new Date(latestDateISO).getTime()) / 86_400_000;
  if (daysSince <= 30)  return 100;
  if (daysSince <= 90)  return 70;
  if (daysSince <= 180) return 40;
  return 20;
}

export function scoreContentDiversity(platformCounts: Record<string, number>): number {
  const activePlatforms = Object.values(platformCounts).filter((c) => c > 0).length;
  const total = Object.keys(platformCounts).length;
  return total > 0 ? Math.round((activePlatforms / total) * 100) : 0;
}

export function computeContentScore(
  data: ContentLandscapeData,
  communityData: CommunityBuzzData
): ModuleScore {
  const { youtube, blogs } = data;

  const platformCounts: Record<string, number> = {
    youtube:      youtube.derived.totalVideos,
    medium:       blogs.byPlatform.medium.length,
    substack:     blogs.byPlatform.substack.length,
    hashnode:     blogs.byPlatform.hashnode.length,
    freecodecamp: blogs.byPlatform.freecodecamp.length,
    kaggle:       blogs.byPlatform.kaggle.length,
    devto:        communityData.devto.derived.totalArticles,
  };

  const totalContent = Object.values(platformCounts).reduce((s, c) => s + c, 0);
  // Content freshness: proxy using tutorial recency
  const freshPct = youtube.derived.latestVideoDate
    ? scoreTutorialRecency(youtube.derived.latestVideoDate)
    : 50;

  const subs: SubScore[] = [
    sub("YouTube tutorials",      scoreTutorialCount(youtube.derived.totalVideos),             0.20, `${youtube.derived.totalVideos} tutorials, ${youtube.derived.totalViews.toLocaleString()} total views`),
    sub("Tutorial views",         scoreTutorialViews(youtube.derived.totalViews),               0.12, `${youtube.derived.totalViews.toLocaleString()} total views`),
    sub("Content recency",        freshPct,                                                      0.12, youtube.derived.latestVideoDate ? `Latest tutorial: ${youtube.derived.latestVideoDate.slice(0,10)}` : "No tutorials found"),
    sub("Medium articles",        Math.min(100, (blogs.byPlatform.medium.length / 10) * 100),   0.10, `${blogs.byPlatform.medium.length} Medium articles`),
    sub("Substack coverage",      Math.min(100, (blogs.byPlatform.substack.length / 5) * 100),  0.10, `${blogs.byPlatform.substack.length} Substack articles`),
    sub("Hashnode articles",      Math.min(100, (blogs.byPlatform.hashnode.length / 5) * 100),  0.08, `${blogs.byPlatform.hashnode.length} Hashnode articles`),
    sub("Dev.to articles",        Math.min(100, (communityData.devto.derived.totalArticles / 10) * 100), 0.08, `${communityData.devto.derived.totalArticles} Dev.to articles`),
    sub("Content diversity",      scoreContentDiversity(platformCounts),                         0.10, `Active on ${Object.values(platformCounts).filter((c) => c > 0).length}/${Object.keys(platformCounts).length} platforms`),
    sub("Total content volume",   Math.min(100, (totalContent / 50) * 100),                     0.10, `${totalContent} total content pieces across all platforms`),
  ];

  return makeModule("content", subs);
}

// ─── § 5.4 Package Adoption ──────────────────────────────────────────────────

export function scoreWeeklyDownloads(downloads: number): number {
  if (downloads >= 1_000_000) return 100;
  if (downloads >= 100_000)   return 80;
  if (downloads >= 10_000)    return 60;
  if (downloads >= 1_000)     return 30;
  if (downloads >= 100)       return 10;
  return 0;
}

export function scoreDownloadGrowth(wowPct: number | null): number {
  if (wowPct === null) return 50; // neutral when data unavailable
  if (wowPct >= 20)   return 100;
  if (wowPct >= 5)    return 80;
  if (wowPct >= 0)    return 60;
  if (wowPct >= -10)  return 30;
  return 10;
}

export function scoreDependents(count: number): number {
  // Logarithmic: 0→0, 10→30, 100→60, 1K→80, 10K+→100
  if (count >= 10_000) return 100;
  if (count >= 1_000)  return 80;
  if (count >= 100)    return 60;
  if (count >= 10)     return 30;
  if (count >= 1)      return 10;
  return 0;
}

export function scoreSourcerank(rank: number): number {
  // Libraries.io sourcerank 0-30+ → 0-100
  return Math.min(100, Math.round((rank / 30) * 100));
}

export function computePackageScore(data: PackageAdoptionData): ModuleScore {
  const { npm, pypi, libraries, githubDependencyRepos } = data;

  // Use whichever registry is active
  const weeklyDownloads = npm.enabled ? npm.weeklyDownloads : pypi.enabled ? pypi.lastWeek : 0;
  const packageEnabled = npm.enabled || pypi.enabled;

  if (!packageEnabled) {
    // No package registry — score based on GitHub dependency search only
    const subs: SubScore[] = [
      sub("GitHub dependency usage", scoreCrossRepoMentions(githubDependencyRepos.length), 1.0,
        `${githubDependencyRepos.length} repos reference this package in their manifests`),
    ];
    return makeModule("packages", subs);
  }

  // Compute WoW growth from time series
  let wowGrowth: number | null = null;
  if (npm.enabled && npm.downloadTimeSeries.length >= 14) {
    const ts = npm.downloadTimeSeries;
    const recent7 = ts.slice(-7).reduce((s, p) => s + p.downloads, 0);
    const prior7  = ts.slice(-14, -7).reduce((s, p) => s + p.downloads, 0);
    wowGrowth = prior7 > 0 ? ((recent7 - prior7) / prior7) * 100 : null;
  }

  const subs: SubScore[] = [
    sub("Weekly downloads",   scoreWeeklyDownloads(weeklyDownloads),                  0.30, `${weeklyDownloads.toLocaleString()} weekly downloads`),
    sub("Download growth",    scoreDownloadGrowth(wowGrowth),                          0.20, wowGrowth !== null ? `${wowGrowth > 0 ? "+" : ""}${wowGrowth.toFixed(1)}% week-over-week` : "Growth data unavailable"),
    sub("Dependents count",   scoreDependents(libraries.dependentsCount),              0.20, `${libraries.dependentsCount.toLocaleString()} packages depend on this`),
    sub("Sourcerank",         scoreSourcerank(libraries.sourcerank),                   0.15, `Libraries.io sourcerank: ${libraries.sourcerank}/30`),
    sub("GitHub dep. repos",  scoreCrossRepoMentions(githubDependencyRepos.length),    0.15, `${githubDependencyRepos.length} repos use this in their manifest`),
  ];

  return makeModule("packages", subs);
}

// ─── § 5.5 Search Visibility ─────────────────────────────────────────────────

export function scorePrimaryKeywordRank(rank: number | null): number {
  if (rank === null) return 0;
  if (rank === 1)    return 100;
  if (rank <= 3)     return 80;
  if (rank <= 10)    return 50;
  return 20; // page 2+
}

export function scoreAvgKeywordRank(avgRank: number | null): number {
  if (avgRank === null) return 0;
  if (avgRank <= 3)  return 100;
  if (avgRank <= 5)  return 80;
  if (avgRank <= 10) return 60;
  if (avgRank <= 20) return 30;
  return 10;
}

export function computeSearchScore(data: SearchVisibilityData): ModuleScore {
  if (!data.enabled) {
    // Serper not configured — return zero score with explanation
    return {
      module: "search",
      score: 0,
      rawScore: 0,
      weight: WEIGHTS.search,
      subScores: [sub("Search visibility", 0, 1.0, "Serper API key not configured — search visibility not measured")],
      grade: "F",
    };
  }

  const { derived } = data;

  const bestOfScore  = derived.appearsInBestOfLists ? Math.min(100, derived.bestOfListCount * 20) : 0;
  const vsScore      = derived.appearsInVsComparisons ? 70 : 0;
  const howToScore   = derived.hasHowToContent ? 70 : 0;
  const altScore     = derived.appearsAsAlternative ? 60 : 0;
  const integScore   = derived.integrationPresence ? 60 : 0;

  const subs: SubScore[] = [
    sub("Primary keyword rank", scorePrimaryKeywordRank(derived.primaryKeywordRank),   0.25,
      derived.primaryKeywordRank ? `Ranks #${derived.primaryKeywordRank} for primary keyword` : "Not found in top results"),
    sub("Secondary keywords",   scoreAvgKeywordRank(derived.avgSecondaryKeywordRank),  0.20,
      derived.avgSecondaryKeywordRank ? `Avg position #${derived.avgSecondaryKeywordRank.toFixed(0)} across keywords` : "No keyword data"),
    sub('"Best of" list presence', bestOfScore,                                         0.20,
      derived.appearsInBestOfLists ? `Appears in ${derived.bestOfListCount} "best of" lists` : 'Missing from "best of" lists'),
    sub('"vs" comparison presence', vsScore,                                            0.12,
      derived.appearsInVsComparisons ? "Appears in comparison searches" : 'Not found in "{tool} vs" searches'),
    sub("How-to discoverability", howToScore,                                           0.12,
      derived.hasHowToContent ? "Tutorial/docs appear in how-to searches" : "Low discoverability for how-to queries"),
    sub("Alternative presence",   altScore,                                             0.06,
      derived.appearsAsAlternative ? "Appears in alternative searches" : "Not found as an alternative"),
    sub("Integration visibility", integScore,                                           0.05,
      derived.integrationPresence ? "Appears in integration/plugin searches" : "No integration search presence"),
  ];

  return makeModule("search", subs);
}

// ─── Composite GTM Score ──────────────────────────────────────────────────────

export function computeGTMScore(
  github: GitHubHealthData,
  community: CommunityBuzzData,
  content: ContentLandscapeData,
  packages: PackageAdoptionData,
  search: SearchVisibilityData
): GTMScore {
  const crossRepoCount = github.crossRepoMentions.length;

  const githubMod   = computeGitHubScore(github);
  const communityMod = computeCommunityScore(community, crossRepoCount);
  const contentMod  = computeContentScore(content, community);
  const packagesMod = computePackageScore(packages);
  const searchMod   = computeSearchScore(search);

  const composite = clamp(
    Math.round(
      githubMod.score +
      communityMod.score +
      contentMod.score +
      packagesMod.score +
      searchMod.score
    ),
    0,
    100
  );

  return {
    composite,
    grade: gradeFromScore(composite),
    modules: {
      github:    githubMod,
      community: communityMod,
      content:   contentMod,
      packages:  packagesMod,
      search:    searchMod,
    },
    computedAt: new Date().toISOString(),
  };
}
