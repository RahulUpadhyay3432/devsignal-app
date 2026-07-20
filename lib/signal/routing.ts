// The product's routing state machine — the single source of truth for "where
// does this session land?" Pure and deterministic so it can be unit-tested in
// isolation (no React, no network). The UI shell (SignalApp) reads auth + memory
// signals, hands them to resolveRoute, and renders the returned surface.
//
// The journey (spec §7):
//   un-signed-in    → read front door (acquisition, no gate)
//   signed-in       → cockpit shell; tab routing handles new-user state
//   account drilled → Home/tab + the account-detail panel over it
//
// Brand-new accounts land on the "your-read" tab (set in SignalApp boot effect).
// That tab hosts the signed-in read flow, which writes the baseline directly
// (no sessionStorage bridge). After the read the user clicks into Home.

export type AuthPhase = "loading" | "signedOut" | "signedIn";

export type RouteSurface = "loading" | "front-door" | "home";

export interface RouteInputs {
  auth: AuthPhase;
  hasScanned: boolean;
  hasAccounts: boolean;
  hasBaseline: boolean;
}

export function resolveRoute(i: RouteInputs): RouteSurface {
  if (i.auth === "loading") return "loading";
  if (i.auth === "signedOut") return "front-door";
  return "home";
}

export function isInProduct(surface: RouteSurface): boolean {
  return surface === "home";
}
