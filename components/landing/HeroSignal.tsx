"use client";

// Hero artifact — an abstract flow diagram, accurate to the pitch:
//   LEFT  = the agent's raw list, UNJUDGED (every lead looks the same).
//   NODE  = DevSignal verifies + remembers.
//   RIGHT = the verdict only appears AFTER the node: leads fan up into VERIFIED
//           (green) and down into FILTERED (dim, with the reason). 2 of 5 real.
// Pure CSS/SVG, reduced-motion-safe. The 560x420 canvas scales to its column.

const CLAY = "#E2622B";
const GOOD = "#34D399";

// raw input list (order top -> bottom), shown neutral / unjudged
const LEADS = ["Georgia Tech", "Coinbase", "lodash", "the community", "Stripe"];
const LEAD_Y = [11, 30.5, 50, 69.5, 89]; // % centres

const VERIFIED = [
  { name: "Coinbase", reason: "data-intensive, fits" },
  { name: "Stripe",   reason: "real B2B, fits" },
];
const VER_Y = [21, 39];

const FILTERED = [
  { name: "Georgia Tech",  reason: "academic" },
  { name: "lodash",        reason: "OSS library" },
  { name: "the community", reason: "generic term" },
];
const FIL_Y = [61, 75, 89];

const NODE = { x: 280, y: 210 };
const pc = (p: number) => (p / 100) * 420; // % -> px on the 420-tall canvas

export function HeroSignal() {
  return (
    <div style={{ containerType: "inline-size", position: "relative", width: "100%", maxWidth: "560px", aspectRatio: "560 / 420" }}>
    <div style={{ position: "absolute", top: 0, left: 0, width: "560px", height: "420px", transformOrigin: "top left", transform: "scale(calc(100cqw / 560px))" }}>

      {/* glow behind the engine node */}
      <div aria-hidden style={{
        position: "absolute", left: "50%", top: "50%", width: "44%", height: "50%",
        transform: "translate(-50%,-50%)", zIndex: 0, pointerEvents: "none",
        background: "radial-gradient(circle, rgba(226,98,43,0.32), rgba(99,102,241,0.12) 55%, transparent 72%)",
        filter: "blur(34px)",
      }} />

      {/* connector paths */}
      <svg viewBox="0 0 560 420" width="100%" height="100%" fill="none"
        style={{ position: "absolute", inset: 0, zIndex: 1, overflow: "visible" }} aria-hidden>
        {/* raw list -> node : all identical + neutral (not yet judged) */}
        {LEAD_Y.map((p, i) => (
          <path key={i} d={`M110 ${pc(p)} C 178 ${pc(p)} 206 ${NODE.y} 246 ${NODE.y}`}
            stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
        ))}
        {/* node -> verified (up, green, flowing) */}
        {VER_Y.map((p, i) => (
          <path key={`v${i}`} d={`M314 ${NODE.y} C 362 ${NODE.y} 392 ${pc(p)} 432 ${pc(p)}`}
            stroke={GOOD} strokeWidth="2.5" className="lp-flow-line" opacity="0.95" />
        ))}
        {/* node -> filtered (down, dim red, dead/dashed) */}
        {FIL_Y.map((p, i) => (
          <path key={`f${i}`} d={`M314 ${NODE.y} C 360 ${NODE.y} 392 ${pc(p)} 432 ${pc(p)}`}
            stroke="rgba(224,106,83,0.34)" strokeWidth="1.5" strokeDasharray="3 6" />
        ))}
      </svg>

      {/* ── section labels ── */}
      <Label style={{ left: "0%", top: "1%" }}>agent&apos;s list</Label>
      <Label style={{ left: "100%", top: "1%", transform: "translateX(-100%)", color: "rgba(52,211,153,0.7)" }}>verified</Label>
      <Label style={{ left: "100%", top: "51.5%", transform: "translateX(-100%)", color: "rgba(224,106,83,0.6)" }}>filtered out</Label>

      {/* ── raw leads (neutral, unjudged) ── */}
      {LEADS.map((name, i) => (
        <div key={name + i} className="lp-flow-chip-in"
          style={{
            position: "absolute", left: "14%", top: `${LEAD_Y[i]}%`, transform: "translate(-50%,-50%)",
            zIndex: 3, whiteSpace: "nowrap",
            display: "inline-flex", alignItems: "center", gap: "8px",
            padding: "6px 11px", borderRadius: "8px",
            fontSize: "12px", fontWeight: 500,
            backgroundColor: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.11)",
            color: "rgba(255,255,255,0.74)",
            animationDelay: `${i * 80}ms`,
          }}>
          <span style={{ width: "5px", height: "5px", borderRadius: "999px", backgroundColor: "rgba(255,255,255,0.34)", flexShrink: 0 }} />
          {name}
        </div>
      ))}

      {/* ── DevSignal engine node ── */}
      <div style={{
        position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)",
        zIndex: 4, display: "flex", flexDirection: "column", alignItems: "center", gap: "5px",
        padding: "14px 18px", borderRadius: "14px",
        backgroundColor: "rgba(12,16,26,0.94)",
        border: `1px solid ${CLAY}`,
        boxShadow: `0 0 0 6px rgba(226,98,43,0.10), 0 16px 40px rgba(226,98,43,0.30)`,
      }}>
        <span className="lp-flow-node" style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
          <i className="ph-fill ph-diamond" style={{ fontSize: "12px", color: CLAY }} aria-hidden="true" />
          <span style={{ fontSize: "13px", fontWeight: 700, color: "#fff", letterSpacing: "0.01em" }}>
            DevSignal
          </span>
        </span>
        <span style={{ fontSize: "9.5px", color: "rgba(255,255,255,0.46)" }}>
          verify · remember
        </span>
      </div>

      {/* ── verified verdicts (green) ── */}
      {VERIFIED.map((o, i) => (
        <div key={o.name} className="lp-flow-chip-in"
          style={{
            position: "absolute", right: "1.5%", top: `${VER_Y[i]}%`, transform: "translateY(-50%)",
            zIndex: 3, whiteSpace: "nowrap",
            display: "flex", flexDirection: "column", gap: "2px",
            padding: "8px 12px", borderRadius: "9px",
            backgroundColor: "rgba(52,211,153,0.13)",
            border: "1px solid rgba(52,211,153,0.42)",
            boxShadow: "0 8px 22px rgba(8,12,20,0.4)",
            animationDelay: `${520 + i * 120}ms`,
          }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "7px", fontSize: "13px", fontWeight: 700, color: "#fff" }}>
            <i className="ph-fill ph-check-circle" style={{ fontSize: "14px", color: GOOD }} aria-hidden="true" />
            {o.name}
          </span>
          <span style={{ fontSize: "10px", color: "rgba(52,211,153,0.85)", paddingLeft: "21px" }}>
            {o.reason}
          </span>
        </div>
      ))}

      {/* ── filtered verdicts (dim, with reason) ── */}
      {FILTERED.map((o, i) => (
        <div key={o.name} className="lp-flow-chip-in"
          style={{
            position: "absolute", right: "1.5%", top: `${FIL_Y[i]}%`, transform: "translateY(-50%)",
            zIndex: 3, whiteSpace: "nowrap",
            display: "inline-flex", alignItems: "center", gap: "7px",
            padding: "6px 11px", borderRadius: "8px",
            backgroundColor: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(224,106,83,0.22)",
            animationDelay: `${640 + i * 110}ms`,
          }}>
          <i className="ph-fill ph-x-circle" style={{ fontSize: "13px", color: "rgba(224,106,83,0.7)", flexShrink: 0 }} aria-hidden="true" />
          <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.4)", textDecoration: "line-through", textDecorationColor: "rgba(224,106,83,0.5)" }}>
            {o.name}
          </span>
          <span style={{ fontSize: "10px", color: "rgba(255,255,255,0.34)" }}>
            {o.reason}
          </span>
        </div>
      ))}

      {/* ── footer count ── */}
      <div style={{
        position: "absolute", left: "14%", bottom: "-3%", transform: "translateX(-50%)",
        zIndex: 3, whiteSpace: "nowrap",
        display: "inline-flex", alignItems: "center", gap: "7px",
        fontSize: "11px", color: "rgba(255,255,255,0.5)",
      }}>
        <i className="ph-fill ph-funnel" style={{ fontSize: "11px", color: CLAY }} aria-hidden="true" />
        <span style={{ color: "#fff", fontWeight: 700 }}>2 of 5</span> are real buyers
      </div>
    </div>
    </div>
  );
}

function Label({ children, style }: { children: React.ReactNode; style: React.CSSProperties }) {
  return (
    <div style={{
      position: "absolute", zIndex: 3,
      fontSize: "9.5px", fontWeight: 600,
      color: "rgba(255,255,255,0.32)",
      ...style,
    }}>
      {children}
    </div>
  );
}
