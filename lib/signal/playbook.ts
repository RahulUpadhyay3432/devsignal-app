// Compare tab — Playbook. Curated teardowns of how real DevTool companies broke
// out. Content is real and verifiable: derived from public blog posts, conference
// talks, GitHub history, and funding announcements. Seeded at 3 per spec §5
// ("Seed with 3 excellent teardowns, not 30"). Structure is ready to extend.

export interface Teardown {
  id: string;
  company: string;
  tagline: string;
  category: string;
  move: string;         // one-line GTM move (the headline)
  summary: string;      // 2-3 sentences — the quick read
  detail: string[];     // paragraphs — the full story (expand on click)
  outcome: string;      // publicly documented result
  sourceNote: string;   // where this information comes from
}

export const PLAYBOOK: Teardown[] = [
  {
    id: "supabase",
    company: "Supabase",
    tagline: "The open source Firebase alternative",
    category: "Database / BaaS",
    move: "Positioned against the dominant incumbent by name",
    summary:
      "Supabase launched in 2020 calling themselves 'the open source Firebase alternative' in every headline, Show HN post, and tweet. The framing borrowed Firebase's brand equity to set precise expectations, and gave frustrated Firebase users a clear reason to switch.",
    detail: [
      "They ran a series of Show HN launches — each one addressing a different Firebase pain point: auth, storage, realtime, database. Every launch trended. The 'Firebase alternative' framing did three things at once: it borrowed the incumbent's brand equity, set precise expectations about scope, and captured every developer already searching for a Firebase exit.",
      "Open-sourcing the full stack removed the commitment barrier. Developers self-hosted with zero upfront cost, succeeded, then brought Supabase into their companies. The PLG motion converted community traction into enterprise contracts without a traditional outbound sales motion. At the time, most database-as-a-service companies led with pricing pages and enterprise case studies; Supabase led with a GitHub repo and a HN post.",
    ],
    outcome:
      "75k+ GitHub stars; multiple funding rounds from community traction alone; enterprise contracts with Fortune 500 companies. Widely cited as one of the best-executed PLG plays in developer tools.",
    sourceNote:
      "Based on public Supabase blog posts, YC founder interviews, and archived HN launch threads.",
  },
  {
    id: "vercel",
    company: "Vercel",
    tagline: "Give away the framework; own the platform",
    category: "Deployment / Frontend Cloud",
    move: "Built the category-defining open-source framework as a distribution moat",
    summary:
      "Vercel bet that whoever owned the best React framework would own frontend deployment. They built Next.js, open-sourced it under MIT, and built a hosting platform optimized around it. By the time Next.js became the default React framework, Vercel was the obvious place to deploy it.",
    detail: [
      "The key insight: open-source frameworks create ecosystem lock-in that is stickier than features or price. As Next.js adoption grew, so did the body of tutorials, job postings, and courses that referenced it. That ecosystem pressure meant when a team chose Next.js, Vercel was the path of least resistance for deployment — no configuration, no guesswork.",
      "Vercel invested heavily on both sides: the framework (fast refresh, file-based routing, image optimization, server components) and the platform (instant preview deploys, edge compute, one-command CI). The DX advantage on the framework compounded the moat on the platform, making the combination hard to displace even at a premium price. Competitors who undercut on price found that the ecosystem value of Next.js kept teams on Vercel anyway.",
    ],
    outcome:
      "Raised $150M+ at a $2.5B valuation. Next.js became the most-used React framework with over 1 million developers. Enterprise contracts with major media, e-commerce, and financial services companies.",
    sourceNote:
      "Based on public Vercel blog posts, CEO talks at Next.js Conf, and Next.js GitHub repository history.",
  },
  {
    id: "posthog",
    company: "PostHog",
    tagline: "Open-source product analytics with transparent pricing",
    category: "Product Analytics",
    move: "Replaced 'contact sales' opacity with open source, public pricing, and a public company roadmap",
    summary:
      "PostHog launched as the open-source answer to Mixpanel and Amplitude — tools developers resented for opaque pricing and a PM-first design. By shipping to GitHub, posting all pricing publicly, and documenting their own growth in the open, PostHog built trust that incumbents could not credibly replicate.",
    detail: [
      "PostHog's insight: analytics tools had been captured by the product-manager buyer persona, which made developers — the people who actually integrate and maintain them — actively hostile to deploying them. By open-sourcing, they let engineers self-host with zero commitment. Succeed on self-hosted, then upgrade to cloud on your own terms. No sales call required.",
      "The public pricing page removed the 'schedule a demo to find out the cost' friction that developers specifically resent. Equally important: PostHog published their own company metrics — ARR, headcount, even mistakes — on their blog. That level of corporate transparency built unusual trust within the engineering community. The combination of technical openness (deploy it yourself) and corporate honesty (here is exactly what we charge and why) became a genuinely distinct brand position versus every incumbent in the category.",
    ],
    outcome:
      "50k+ self-hosted instances; raised $27M from YC and Andreessen Horowitz. Became the default product analytics tool for engineering-led startups.",
    sourceNote:
      "Based on PostHog's public blog (which documents their growth journey in detail), YC Demo Day materials, and their GitHub repository.",
  },
];
