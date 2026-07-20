// ShareBar — report sharing controls
// Provides: copy shareable link, tweet / X post, LinkedIn share.
// The shareable URL is /report/[id] — server-rendered for proper OG tags.
//
// TODO: implement with shadcn Button + toast for "link copied" feedback
//       Pre-compose Twitter/LinkedIn share text using repo name + score

"use client";

interface ShareBarProps {
  reportId: string;
  repoUrl: string;
  repoName: string;
  compositeScore: number;
  grade: string;
}

export function ShareBar({ reportId, repoName, compositeScore, grade }: ShareBarProps) {
  const shareUrl = `${process.env.NEXT_PUBLIC_APP_URL}/report/${reportId}`;
  const tweetText = `I just analyzed ${repoName} with @DevSignal and got a GTM score of ${compositeScore}/100 (${grade}). Check it out:`;

  async function copyLink() {
    await navigator.clipboard.writeText(shareUrl);
    // TODO: show toast "Link copied!"
  }

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <span className="text-sm text-muted-foreground">Share this report:</span>

      <button
        onClick={copyLink}
        className="text-sm px-3 py-1.5 rounded-lg border hover:bg-muted transition-colors"
      >
        Copy link
      </button>

      <a
        href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(shareUrl)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm px-3 py-1.5 rounded-lg border hover:bg-muted transition-colors"
      >
        Share on X
      </a>

      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm px-3 py-1.5 rounded-lg border hover:bg-muted transition-colors"
      >
        Share on LinkedIn
      </a>
    </div>
  );
}
