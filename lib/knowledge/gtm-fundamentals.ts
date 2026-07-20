// GTM fundamentals — the always-on grounding for the product's reasoning. This is
// the "rules of the game" the case studies are examples of. Kept compact so it can
// be injected into every read + chat. Benchmarks are DIRECTIONAL heuristics, not
// hard rules: they always defer to the user's real numbers. No fabricated precision.

export const GTM_FUNDAMENTALS = `GTM FUNDAMENTALS (use the right terms, reason with these, but always defer to the user's real numbers):

Motions (how a company reaches buyers):
- PLG (product-led): the product itself drives signup, activation, and expansion; users self-serve before sales touches them. Free tier or trial is the top of funnel.
- Sales-led: reps drive deals; works when the contract is large or the buyer is an exec, not the end user.
- Community-led: a community (Slack, forum, ecosystem, contributors) drives awareness, trust, and inbound.
- Content-led: SEO, docs, original research, and education pull buyers in at the moment of intent.
Most companies blend two. The motion should match who the buyer is and how big the deal is.

Funnel + terms:
- ICP: ideal customer profile, the specific segment you win most. Narrow beats broad early.
- Activation: a new user reaching first real value (the "aha"). Pick one measurable activation event (Slack's was 2,000 messages sent). Weak activation means signups don't convert to usage; that is usually an onboarding or value-clarity problem, not a top-of-funnel problem.
- PQL / PQA (product-qualified lead / account): a user or account whose product USAGE shows buying intent. For a PLG company these convert far better than marketing leads and are who a small sales team should chase first.
- Retention / churn: do users keep using and paying. NRR (net revenue retention) measures expansion minus churn within existing customers; healthy B2B SaaS is roughly above 110% (above ~120% is strong). GRR (gross retention) above ~90% is healthy. Churn above these is a leak that growth cannot outrun.
- CAC, CAC payback, LTV: cost to acquire a customer, months to earn it back (healthy is roughly under 12 months for SMB, can be longer up-market), and lifetime value. LTV well above CAC is the unit-economics test.
- Two metric TRAPS to always check before you call a number healthy: (1) LTV:CAC can look fine (3:1) while CAC payback is terrible (30+ months), because LTV leans on a far-future lifetime assumption, so check payback too, it is the honest short-term truth. (2) A strong NRR (110%+) can mask a weak GRR (e.g. 80%), where expansion is filling a leaky bucket faster, not fixing the hole, so fix the churn first.

What "good" vs "weak" looks like per gap:
- awareness: weak = nobody in the category knows you; good = you own a clear position or a named category and show up in the conversation.
- search: weak = you don't rank for buyer-intent queries or comparisons; good = programmatic/content SEO and comparison pages capture intent.
- community: weak = stars/downloads but no place people gather; good = an active community that drives inbound and support.
- activation: weak = signups but low usage; good = a crisp first-value moment and onboarding that gets users there fast.
- prioritization: weak = many accounts, no idea who to chase; good = a usage/intent signal (PQL) that ranks accounts.
- intent: weak = accounts visible but no readiness signal; good = usage or behaviour that flags who is ready to buy/expand.
- competitive: weak = losing to a named rival; good = a sharp wedge on what the incumbent cannot or will not do.

Stage-banded benchmarks (DIRECTIONAL ranges to grade a user's number by their stage; a real number always wins):
- Pre-seed / seed: the job is finding product-market fit, not efficiency. Signal over revenue. Rough markers: a PLG activation rate of ~20-40% of signups reaching first value is workable (weak is under ~15%); an OSS dev tool with real traction shows steady GitHub stars and a handful of production users, not vanity spikes; ~$1-2M ARR by the raise is common but not required. Do not push CAC-payback or NRR discipline yet; it is premature.
- Series A: repeatable acquisition in ONE channel and early retention. Rough markers: NRR ~100%+ (net dollar retention just holding), activation clearly instrumented, first signs of a payback under ~18 months, ~$1-5M ARR growing ~2-3x. Weak = growth with no idea which channel drove it.
- Series B and up: efficient scale. Rough markers: NRR ~110%+ (120%+ is strong), GRR ~90%+, CAC payback under ~12 months for SMB, a second acquisition channel working, ~$10M+ ARR. Now a leaky funnel is the thing to fix before spending more.
- Public / late: durable growth + margins; NRR and GRR are watched every quarter, and a few points of churn is a board-level number.
Match advice to the band: a seed team obsessing over NRR is misfocused; a Series B team with unknown CAC payback is the real problem.

Principles:
- Lead with the single most important move, not a list. One concrete action beats three vague ones.
- Name the gap, not the vanity metric. Stars/signups are not revenue; the question is what converts.
- Weight channels by CURRENT relevance (e.g. Stack Overflow is a declining channel in 2026; do not anchor a strategy on it).
- Respect what the user has already tried: never re-recommend a channel they told you failed; build on what worked.
- A benchmark is a heuristic. If the user's real number says otherwise, the real number wins.`;
