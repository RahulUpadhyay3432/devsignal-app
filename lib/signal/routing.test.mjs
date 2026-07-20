import test from "node:test";
import assert from "node:assert/strict";
import { resolveRoute, isInProduct } from "./routing.ts";

const inputs = (over) => ({
  auth: "signedIn",
  hasScanned: false,
  hasAccounts: false,
  firstRunHandled: false,
  ...over,
});

// ─── Un-signed-in → the public scorecard front door ─────────────────────────────

test("loading auth → loading surface", () => {
  assert.equal(resolveRoute(inputs({ auth: "loading" })), "loading");
});

test("signed out → front door (no gate, acquisition surface)", () => {
  assert.equal(resolveRoute(inputs({ auth: "signedOut" })), "front-door");
});

test("signed out wins even if memory somehow has data", () => {
  assert.equal(
    resolveRoute(inputs({ auth: "signedOut", hasScanned: true, hasAccounts: true })),
    "front-door",
  );
});

// ─── First sign-in (the one-time wow) ──────────────────────────────────────────

test("first sign-in, no scans + no accounts → first-run", () => {
  assert.equal(resolveRoute(inputs()), "first-run");
});

test("first-run only happens once: once handled, route to Home", () => {
  assert.equal(resolveRoute(inputs({ firstRunHandled: true })), "home");
});

// ─── Every return → straight to Home ───────────────────────────────────────────

test("returning user with prior scans → Home (no re-setup)", () => {
  assert.equal(resolveRoute(inputs({ hasScanned: true })), "home");
});

test("accounts but zero scans (seeded/imported) → Home, not first-run", () => {
  assert.equal(resolveRoute(inputs({ hasAccounts: true })), "home");
});

test("returning user, both signals present → Home", () => {
  assert.equal(resolveRoute(inputs({ hasScanned: true, hasAccounts: true })), "home");
});

// ─── isInProduct: which surfaces get the cockpit shell ──────────────────────────

test("home and first-run are in-product; loading and front-door are bare", () => {
  assert.equal(isInProduct("home"), true);
  assert.equal(isInProduct("first-run"), true);
  assert.equal(isInProduct("front-door"), false);
  assert.equal(isInProduct("loading"), false);
});
