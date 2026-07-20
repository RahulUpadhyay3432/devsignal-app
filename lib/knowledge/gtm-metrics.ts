// Deterministic GTM metrics diagnostic. PURE (no LLM, no server-only, client-importable,
// unit-testable). The founder enters their numbers; this computes the ratios EXACTLY and
// flags the classic traps (LTV:CAC hides a bad payback; a high NRR masks a leaky GRR;
// Rule of 40; default-alive vs dead). It never fabricates a number: if an input is
// missing it says what to enter, and computes only what the inputs allow. This is the
// honesty-first answer to "how are my numbers?" No em-dashes.

export interface MetricInputs {
  // Acquisition economics
  sAndM?: number;            // sales + marketing spend for the period
  newCustomers?: number;     // customers acquired in that period
  arpa?: number;             // annual revenue per account
  grossMarginPct?: number;   // gross margin, 0-100
  churnPct?: number;         // annual customer/revenue churn, 0-100
  cac?: number;              // override CAC directly if you already know it
  // Retention detail (for GRR / NRR)
  startMrr?: number;         // MRR at the start of the period
  churnedMrr?: number;       // MRR lost to full churn
  contractionMrr?: number;   // MRR lost to downgrades
  expansionMrr?: number;     // MRR gained from existing customers (upsell/expansion)
  // Rule of 40
  growthPct?: number;        // YoY revenue growth, %
  marginPct?: number;        // FCF (or operating) margin, %, can be negative
  // Runway / default-alive
  cash?: number;             // cash in the bank
  grossBurn?: number;        // monthly gross burn
  monthlyRevenue?: number;   // monthly revenue (to net off burn)
  monthlyGrowthPct?: number; // monthly revenue growth, % (for the default-alive race)
}

export type MetricVerdict = "good" | "watch" | "bad" | "info";

export interface MetricResult {
  key: string;
  label: string;
  value: string;             // formatted for display
  verdict: MetricVerdict;
  note: string;              // plain-language read + the trap when relevant
}

export interface MetricNeed {
  key: string;
  label: string;
  needs: string[];           // the inputs required to compute it
}

export interface MetricsDiagnosis {
  results: MetricResult[];   // what could be computed, with verdicts + traps
  missing: MetricNeed[];     // what could not, and what to enter
  headline: string;          // the one honest takeaway
  stage?: string;
}

// ── formatting helpers (unit-agnostic: the founder's own numbers, no currency assumed) ──
const round = (n: number, d = 1): number => {
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
};
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const pos = (v: number | undefined): number | undefined => (v !== undefined && v > 0 ? v : undefined);

/**
 * Diagnose a founder's GTM/finance metrics from whatever inputs they provide. Deterministic,
 * honest: computes only what the numbers allow, flags the classic traps, and grades by stage
 * where a stage is known. `stage` is a free string like "seed" / "series-a" / "series-b".
 */
export function diagnoseMetrics(input: MetricInputs, stage?: string): MetricsDiagnosis {
  const results: MetricResult[] = [];
  const missing: MetricNeed[] = [];
  const band = stageBand(stage);

  const sAndM = num(input.sAndM);
  const newCustomers = pos(num(input.newCustomers));
  const arpa = pos(num(input.arpa));
  const gm = num(input.grossMarginPct);
  const gmFrac = gm !== undefined ? gm / 100 : undefined;
  const churn = num(input.churnPct);

  // ── CAC ──
  let cac = num(input.cac);
  if (cac === undefined && sAndM !== undefined && newCustomers !== undefined) {
    cac = sAndM / newCustomers;
  }
  if (cac !== undefined) {
    results.push({ key: "cac", label: "CAC", value: fmt(cac), verdict: "info", note: "Fully loaded cost to acquire one customer." });
  } else {
    missing.push({ key: "cac", label: "CAC", needs: ["S&M spend", "new customers"] });
  }

  // ── Lifetime + LTV ──
  let lifetimeYrs: number | undefined;
  if (churn !== undefined && churn > 0) lifetimeYrs = 100 / churn;
  let ltv: number | undefined;
  if (arpa !== undefined && gmFrac !== undefined && lifetimeYrs !== undefined) {
    ltv = arpa * gmFrac * lifetimeYrs;
    results.push({ key: "ltv", label: "LTV", value: fmt(ltv), verdict: "info", note: `Gross-margin lifetime value, on a ${round(lifetimeYrs)}-year lifetime (1 / ${churn}% churn).` });
  } else {
    missing.push({ key: "ltv", label: "LTV", needs: ["ARPA", "gross margin %", "annual churn %"] });
  }

  // ── LTV:CAC ──
  let ratio: number | undefined;
  if (ltv !== undefined && cac !== undefined && cac > 0) {
    ratio = ltv / cac;
    const v: MetricVerdict = ratio >= 3 ? "good" : ratio >= 1 ? "watch" : "bad";
    results.push({ key: "ltv-cac", label: "LTV : CAC", value: `${round(ratio)} : 1`, verdict: v, note: v === "good" ? "Healthy on paper. Each customer returns well above what they cost." : v === "watch" ? "Thin. You recover the cost but there is little margin to fund growth." : "Underwater. Customers cost more than they return." });
  } else {
    missing.push({ key: "ltv-cac", label: "LTV : CAC", needs: ["LTV", "CAC"] });
  }

  // ── CAC payback ──
  let payback: number | undefined;
  if (cac !== undefined && arpa !== undefined && gmFrac !== undefined && arpa * gmFrac > 0) {
    payback = cac / (arpa * gmFrac / 12);
    const v: MetricVerdict = payback <= 12 ? "good" : payback <= 24 ? "watch" : "bad";
    let note = v === "good" ? "You earn a customer back inside a year." : v === "watch" ? "Slow. It takes over a year to earn a customer back." : "Long. Cash is tied up for years before a customer pays back.";
    // THE TRAP: a healthy ratio can hide a bad payback (LTV leans on a long-lifetime assumption).
    if (ratio !== undefined && ratio >= 3 && payback > 24) {
      note += ` Watch the trap: the ${round(ratio)}:1 ratio looks fine, but that leans on the ${lifetimeYrs ? round(lifetimeYrs) + "-year" : "long"} lifetime assumption. Payback of ${round(payback)} months is the honest short-term truth. If real churn is higher, the LTV (and the ratio) collapse.`;
    }
    results.push({ key: "payback", label: "CAC payback", value: `${round(payback)} months`, verdict: v, note });
  } else {
    missing.push({ key: "payback", label: "CAC payback", needs: ["CAC", "ARPA", "gross margin %"] });
  }

  // ── GRR + NRR ──
  const startMrr = pos(num(input.startMrr));
  const churnedMrr = num(input.churnedMrr) ?? 0;
  const contractionMrr = num(input.contractionMrr) ?? 0;
  const expansionMrr = num(input.expansionMrr) ?? 0;
  let grr: number | undefined;
  let nrr: number | undefined;
  if (startMrr !== undefined && (input.churnedMrr !== undefined || input.contractionMrr !== undefined || input.expansionMrr !== undefined)) {
    grr = ((startMrr - churnedMrr - contractionMrr) / startMrr) * 100;
    nrr = ((startMrr - churnedMrr - contractionMrr + expansionMrr) / startMrr) * 100;
    const gv: MetricVerdict = grr >= 90 ? "good" : grr >= 80 ? "watch" : "bad";
    results.push({ key: "grr", label: "GRR", value: `${round(grr)}%`, verdict: gv, note: gv === "good" ? "The base holds. Little gross leakage." : `${round(100 - grr)}% of the base is leaking each period before any expansion. That is a hole to fix.` });
    const nv: MetricVerdict = nrr >= 110 ? "good" : nrr >= 100 ? "watch" : "bad";
    let nnote = nrr >= 100 ? "Existing customers grow net of churn." : "Existing customers shrink net of churn.";
    // THE TRAP: a strong NRR can mask a leaky GRR (expansion papers over churn).
    if (nrr >= 105 && grr < 85) {
      nnote = `Looks great, but it is propped up by expansion. GRR of ${round(grr)}% means the base is churning hard underneath. Expansion is filling a leaky bucket faster, not fixing the hole. Fix the churn first, because expansion revenue is the riskier line.`;
    }
    results.push({ key: "nrr", label: "NRR", value: `${round(nrr)}%`, verdict: nrr >= 105 && grr < 85 ? "watch" : nv, note: nnote });
  } else {
    missing.push({ key: "nrr", label: "GRR / NRR", needs: ["start MRR", "churned MRR", "contraction MRR", "expansion MRR"] });
  }

  // ── Rule of 40 ──
  const growth = num(input.growthPct);
  const margin = num(input.marginPct);
  if (growth !== undefined && margin !== undefined) {
    const r40 = growth + margin;
    const v: MetricVerdict = r40 >= 40 ? "good" : "bad";
    const lever = margin < 0 ? `you could reach 40 by lifting margin from ${round(margin)}% toward ${round(40 - growth)}%, or by growing faster without proportionally more burn` : "grow faster without more burn, or lift margin";
    results.push({ key: "rule40", label: "Rule of 40", value: `${round(r40)}`, verdict: v, note: v === "good" ? "Above 40. The growth-vs-profit trade is efficient." : `Below 40 (growth ${round(growth)} + margin ${round(margin)}). Each point of growth is costing too much. To fix: ${lever}.` });
  } else {
    missing.push({ key: "rule40", label: "Rule of 40", needs: ["YoY growth %", "FCF margin %"] });
  }

  // ── Runway + default-alive ──
  const cash = pos(num(input.cash));
  const grossBurn = pos(num(input.grossBurn));
  const monthlyRev = num(input.monthlyRevenue) ?? 0;
  if (cash !== undefined && grossBurn !== undefined) {
    const netBurn = grossBurn - monthlyRev;
    if (netBurn <= 0) {
      results.push({ key: "runway", label: "Runway", value: "profitable", verdict: "good", note: "Revenue covers burn. You are default alive at current numbers." });
    } else {
      const runway = cash / netBurn;
      const v: MetricVerdict = runway >= 18 ? "good" : runway >= 9 ? "watch" : "bad";
      let note = `At a net burn of ${fmt(netBurn)}/mo you have about ${round(runway)} months.`;
      const mg = num(input.monthlyGrowthPct);
      if (mg !== undefined && mg > 0) {
        // Default-alive is a race: will revenue cover burn before cash runs out?
        note += ` Default-alive check: at ${round(mg)}%/mo revenue growth, revenue reaches this burn in about ${round(monthsToCover(monthlyRev, grossBurn, mg))} months. ${monthsToCover(monthlyRev, grossBurn, mg) < runway ? "That is before cash runs out, so you are default alive, keep going." : "That is AFTER cash runs out, so you are default dead at this pace. Cut burn or raise now."}`;
      } else {
        note += " Whether you are default alive depends on whether revenue catches burn before then. Add monthly growth % to check the race.";
      }
      results.push({ key: "runway", label: "Runway", value: `${round(runway)} months`, verdict: v, note });
    }
  } else {
    missing.push({ key: "runway", label: "Runway", needs: ["cash", "monthly gross burn"] });
  }

  return { results, missing, headline: buildHeadline(results, band), stage };
}

// Months for revenue to grow to cover gross burn at a monthly growth rate (0 if already covering).
function monthsToCover(rev: number, burn: number, growthPctMo: number): number {
  if (rev >= burn) return 0;
  if (rev <= 0 || growthPctMo <= 0) return Infinity;
  return Math.log(burn / rev) / Math.log(1 + growthPctMo / 100);
}

// A compact number formatter that keeps the founder's own scale readable.
function fmt(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e7) return `${round(n / 1e7, 2)} Cr`;
  if (a >= 1e5) return `${round(n / 1e5, 2)} L`;
  if (a >= 1e3) return `${round(n / 1e3, 1)}k`;
  return `${round(n, 2)}`;
}

type Band = "early" | "growth" | "scale" | "unknown";
function stageBand(stage?: string): Band {
  const s = (stage || "").toLowerCase();
  if (!s) return "unknown";
  if (/pre.?seed|seed|angel/.test(s)) return "early";
  if (/series\s*a|\ba\b/.test(s)) return "growth";
  if (/series\s*[b-z]|\bb\b|public|late|growth/.test(s)) return "scale";
  return "unknown";
}

function buildHeadline(results: MetricResult[], band: Band): string {
  if (!results.length) return "Enter a few numbers above and I will compute your ratios and flag the traps.";
  const bad = results.filter((r) => r.verdict === "bad");
  const watch = results.filter((r) => r.verdict === "watch");
  const trap = results.find((r) => /trap|propped up|leaky|honest short-term/i.test(r.note));
  if (trap) return `Read past the headline number: ${trap.label} carries the real story. See its note.`;
  if (bad.length) return `The weak spot is ${bad.map((r) => r.label).join(" and ")}. Fix that before spending more.`;
  if (watch.length) return `Mostly sound, watch ${watch.map((r) => r.label).join(" and ")}.`;
  if (band === "early") return "Numbers look sound. At your stage, signal and PMF matter more than efficiency, so do not over-optimize these yet.";
  return "Numbers look healthy across what you entered.";
}
