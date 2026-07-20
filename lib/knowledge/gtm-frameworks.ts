// GTM FRAMEWORKS + first-principles reasoning tools. This is the judgment layer that
// sits above GTM_FUNDAMENTALS: the metric TRAPS, the decision frameworks (motion,
// positioning, pricing, moats, estimation), and the high-value tactics a founder needs.
// Used two ways: (1) `GTM_FRAMEWORKS` (a compact string derived from the cards) is
// injected into the strategic reasoning prompts (chat + analyst) so answers are
// framework-grounded and trap-aware; (2) `GTM_FRAMEWORKS_DATA` renders the browsable
// Playbook library. These are reasoning tools + principles, NOT claims: every specific
// company stat lives in the sourced case studies, never here. No em-dashes.

export type FrameworkCategory = "metrics" | "motion" | "positioning" | "pricing" | "moats" | "estimation" | "tactics";

export interface FrameworkCard {
  id: string;
  category: FrameworkCategory;
  title: string;
  summary: string;   // one line: what it is
  how: string;       // how to apply it (plain, actionable)
  insight: string;   // the trap or first-principle (the thing that is easy to get wrong)
  caseId?: string;   // optional link to a real case study (lib/knowledge/case-studies.json id)
}

export const FRAMEWORK_CATEGORY_LABEL: Record<FrameworkCategory, string> = {
  metrics: "Metrics + traps",
  motion: "GTM motion",
  positioning: "Positioning",
  pricing: "Pricing",
  moats: "Moats",
  estimation: "Estimation",
  tactics: "Tactics",
};

export const GTM_FRAMEWORKS_DATA: FrameworkCard[] = [
  // ── Metrics + the traps ──
  {
    id: "ltv-cac-vs-payback", category: "metrics", title: "LTV:CAC vs CAC payback",
    summary: "The two unit-economics tests, and why the ratio can lie.",
    how: "Compute both. LTV:CAC = lifetime value / cost to acquire. Payback = CAC / monthly gross profit per customer.",
    insight: "LTV:CAC can look healthy (3:1) while payback is terrible (30+ months), because LTV leans on a far-future lifetime assumption. If real churn is higher, LTV collapses and the ratio was fiction. Payback is the honest short-term truth. Always check both.",
  },
  {
    id: "grr-vs-nrr", category: "metrics", title: "GRR vs NRR (the leaky bucket)",
    summary: "Gross vs net revenue retention, and the mask.",
    how: "GRR strips out expansion (does the base hold?). NRR adds expansion back (are existing customers net growing?).",
    insight: "A strong NRR (110%+) can hide a weak GRR (80%). Expansion is filling a leaky bucket faster, not fixing the hole. Fix the churn first, because expansion revenue is the riskier line and a leaky base compounds against you.",
    caseId: "datadog-land-expand",
  },
  {
    id: "rule-of-40", category: "metrics", title: "Rule of 40",
    summary: "The growth-vs-profit trade in one number.",
    how: "Add growth % + profit (FCF) margin %. Above 40 is efficient.",
    insight: "Below 40, each point of growth is costing too much. To fix it you either grow faster without proportionally more burn, or cut burn to lift margin. It forces the trade-off into a single, honest number.",
  },
  {
    id: "default-alive", category: "metrics", title: "Default alive vs default dead",
    summary: "Runway is a race, not a division.",
    how: "Runway = cash / net burn. Then ask: will revenue grow to cover burn BEFORE cash runs out?",
    insight: "Runway is not just cash / burn, it is a race between your growth curve and your cash-out date. If revenue catches burn in time you are default alive, keep going. If not, you are default dead, so raise or cut now, do not wait.",
  },
  {
    id: "ai-gross-margin", category: "metrics", title: "AI gross margin (the unit-cost problem)",
    summary: "Why an AI product runs at 45% margin, not 80%.",
    how: "Fix it per-request: route easy queries to a small model, cache repeated answers, trim prompt tokens, batch, and move to usage-based pricing so cost passes through.",
    insight: "Every request has a variable inference cost classic SaaS does not, so COGS scales with usage. It is a unit-cost problem, not a headcount problem. Fix it at the per-request level and in pricing, not by cutting OpEx.",
  },
  {
    id: "one-metric", category: "metrics", title: "The one metric that matters",
    summary: "The single number your stage should obsess over.",
    how: "Pick the ONE metric that reflects real value delivered at your stage: early = activation / PMF signal; growth = repeatable acquisition + retention; scale = efficient NRR + payback.",
    insight: "Stars, signups, and downloads are vanity until they convert. Name the gap, not the vanity metric. A seed team obsessing over NRR is misfocused; a Series B team with unknown CAC payback is the real problem.",
  },

  // ── GTM motion ──
  {
    id: "plg-vs-sales", category: "motion", title: "PLG vs sales-led",
    summary: "Which motion, decided from first principles.",
    how: "Decide on three variables: friction to first value (low favours PLG), ACV (low can't fund reps, high can), and buyer (bottom-up user vs top-down exec). Rule of thumb: ACV under ~$15-25k = self-serve; higher = add sales but keep the PLG on-ramp.",
    insight: "Motion follows how value is discovered and who holds budget, not preference. Force-fitting sales onto a self-serve product kills the funnel; force-fitting self-serve onto a large enterprise sale leaves money on the table. Most winners blend two.",
    caseId: "snyk-developer-first-security",
  },
  {
    id: "land-and-expand", category: "motion", title: "Land and expand (PQL-led)",
    summary: "Land small, grow inside the account.",
    how: "Land bottom-up (free or one team), then let usage drive expansion. Sales-assist chases the product-qualified accounts (usage shows intent), not cold marketing leads.",
    insight: "PQLs convert far better than MQLs because usage is real intent. Sales should assist expansion, not gate entry. This is how a low-friction product funds a high-ACV outcome.",
    caseId: "datadog-land-expand",
  },
  {
    id: "first-90-days", category: "motion", title: "First 90 days (a GTM hire's plan)",
    summary: "Learn, then define, then build the motion.",
    how: "Days 1-30 Learn (talk to 15-20 users + churned ones, read who converts/expands/churns). 30-60 Define ICP + motion + channel. 60-90 build the pipeline engine + ship 2-3 repeatable plays, instrument the funnel.",
    insight: "Do not import a motion. Find who feels the pain most, match the motion to how they already discover and try tools, and earn the first repeatable plays before scaling spend.",
  },

  // ── Positioning ──
  {
    id: "dunford-positioning", category: "positioning", title: "Dunford's 5-part positioning",
    summary: "Why a great product still is not selling.",
    how: "Check in order: (1) competitive alternatives (what do they do today, often a spreadsheet or nothing), (2) your unique attributes, (3) the value those create, (4) the customers who care most, (5) the market category that makes the value obvious. Lead with value, not features.",
    insight: "\"Not selling\" is usually a category/positioning problem, not a product one. Buyers have no frame for the value, so great tech reads as \"nice, but why do I need it?\". Fix the frame and the pain, features do not sell.",
    caseId: "gong-revenue-intelligence-category",
  },
  {
    id: "category-design", category: "positioning", title: "Category: create or enter",
    summary: "Pick the frame the buyer already understands, or name a new one.",
    how: "Either position into a category the buyer already gets (fast, borrowed demand), or clearly name and own a new one (slow, but you set the rules). Own the definition + the content that defines it.",
    insight: "A clear frame makes great tech obvious; no frame makes it invisible. Category creation is a content + evangelism motion, not a feature.",
    caseId: "dbt-community-category",
  },

  // ── Pricing ──
  {
    id: "value-based-pricing", category: "pricing", title: "Value-based pricing",
    summary: "Price on value delivered, not cost.",
    how: "Ask what one good outcome is worth to the buyer, then price a fraction of that. Anchor to the outcome (one closed deal, one saved hire), not your cost to deliver.",
    insight: "Pricing is value capture, not cost recovery. Cost-plus leaves almost all the value on the table, especially when your marginal cost is near zero. If the outcome is worth lakhs, a few thousand a month is trivial and the ROI story sells itself.",
  },
  {
    id: "value-metric", category: "pricing", title: "Pick the right value metric",
    summary: "The axis you charge on should scale with the value they get.",
    how: "Choose seats, usage, or outcomes so that as the customer gets more value, they naturally pay more. Then package good/better/best and make the middle tier the default.",
    insight: "The wrong value metric caps your upside or punishes adoption (charging per action when adoption is the goal). The right one aligns your revenue with their success, so growth is automatic.",
    caseId: "snowflake-consumption-pricing",
  },

  // ── Moats ──
  {
    id: "real-moats", category: "moats", title: "What is actually a moat",
    summary: "AI is not a moat. These are.",
    how: "Build one of: a proprietary DATA flywheel (usage makes the product better), WORKFLOW lock-in (embedded in the daily operation), DISTRIBUTION (you own the channel/relationship), or SWITCHING COSTS (integrations, history, trained team).",
    insight: "The model is not the moat, everyone calls the same API. Defensibility is where it has always been: data, distribution, or workflow. If the honest answer is \"none yet\", say so and name which you will build first (usually the data flywheel or workflow depth).",
    caseId: "mongodb-developer-led",
  },

  // ── Estimation ──
  {
    id: "bottom-up-sizing", category: "estimation", title: "Bottom-up market sizing",
    summary: "Build the number from countable units.",
    how: "Decompose into atomic units (target companies x annual price, or people x actions x cost), attach a defensible number to each, multiply, then sanity-check. State every assumption out loud.",
    insight: "Top-down inflates; bottom-up is defensible. The method matters more than the final digit. Often the real insight is the conclusion (\"India-only TAM is too small, this must be global\"), not the number.",
  },

  // ── Tactics (the high-value plays) ──
  {
    id: "activation-first-value", category: "tactics", title: "Activation: define the aha",
    summary: "Get a new user to first real value, fast.",
    how: "Pick ONE measurable activation event (the moment the product's value is felt) and ruthlessly cut time-to-value to reach it. Instrument the drop-off before it.",
    insight: "Weak activation is signups but low usage, and that is an onboarding / value-clarity problem, not a top-of-funnel one. Pouring more signups into a leaky activation step just wastes them.",
    caseId: "superhuman-pmf-onboarding",
  },
  {
    id: "founder-led-sales", category: "tactics", title: "Founder-led sales (0 to 1)",
    summary: "The founder is the best salesperson early.",
    how: "Do things that do not scale: founder DMs, hand-onboard the first users, sign a few design partners, sit in every call. The goal is learning + reference customers, not efficiency.",
    insight: "Early GTM is a search for what works, not a machine to optimize. Manual, unscalable effort is how you find the repeatable play worth scaling later. Automate only what you have already proven by hand.",
    caseId: "airbnb-supply-quality",
  },
  {
    id: "signal-based-outbound", category: "tactics", title: "Signal-based outbound",
    summary: "Reach out on a real trigger, in the window.",
    how: "Watch for trigger events (funding, hiring in your space, a launch, adopting a competitor's OSS, a tech-stack change) and act inside the timing window with a note tied to the specific signal.",
    insight: "Signal-to-action latency is the #1 lever. Acting fast on a dated, specific trigger lifts reply rates several-fold over a generic pitch. The signal is the timing; fit is whether they can buy at all, check both.",
  },
  {
    id: "channel-by-buyer", category: "tactics", title: "Meet the buyer where they are",
    summary: "Pick the channel by how they already discover tools.",
    how: "Go where the buyer already is: developers via GitHub, HN, docs, and communities; execs via peers, events, and referrals. Weight channels by CURRENT relevance, not habit.",
    insight: "Do not import an enterprise motion into a bottom-up product, or vice versa. The buyer is the developer for a dev tool, adoption is earned not sold, and the winning channel matches how they already find and try things.",
    caseId: "supabase-launch-week",
  },
  {
    id: "sharp-icp", category: "tactics", title: "Sharpen the ICP by pain",
    summary: "Narrow beats broad early.",
    how: "Define the ICP as who feels the pain MOST and can act on it, not everyone who could use it. Use your won customers as the template (same sector, scale, and problem shape).",
    insight: "A vague ICP makes every downstream decision (channel, message, pricing) mushy. A sharp one, anchored to who you already win, makes them all easier and makes outbound land.",
  },
];

// A compact, injectable version of the frameworks: one tight line per card, grouped by
// category. Reasoning tools for the LLM, kept small enough to sit above GTM_FUNDAMENTALS
// in the strategic prompts. The VOICE rule keeps it invisible: apply, do not lecture.
export const GTM_FRAMEWORKS: string = buildFrameworksPrompt();

function buildFrameworksPrompt(): string {
  const order: FrameworkCategory[] = ["metrics", "motion", "positioning", "pricing", "moats", "estimation", "tactics"];
  const lines: string[] = [];
  for (const cat of order) {
    const cards = GTM_FRAMEWORKS_DATA.filter((c) => c.category === cat);
    if (!cards.length) continue;
    lines.push(`${FRAMEWORK_CATEGORY_LABEL[cat]}:`);
    for (const c of cards) lines.push(`- ${c.title}: ${c.insight}`);
  }
  return `GTM FRAMEWORKS (sharper reasoning tools, use these to be RIGHT and to catch the traps; a real number always wins over a heuristic):

${lines.join("\n")}

VOICE: reason WITH these frameworks, but answer in plain founder language. Name a framework only when naming it genuinely helps the founder act. Never dump or lecture a framework, apply it to their situation. When they share a metric, apply the relevant trap check (LTV:CAC vs payback, NRR vs GRR) before you call it healthy.`;
}
