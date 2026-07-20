// Run: node --test lib/signal/clean-company-name.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { cleanCompanyName } from "./util.ts";

test("strips URLs and parentheticals from HN hiring company names", () => {
  // the reported bugs
  assert.equal(cleanCompanyName("Smarkets ( https://smarkets.com"), "Smarkets");
  assert.equal(cleanCompanyName("ParadeDB (YC S23, https://paradedb.com"), "ParadeDB");
  // a bare trailing URL
  assert.equal(cleanCompanyName("Replicate https://replicate.com"), "Replicate");
  // clean names pass through untouched (including legit multi-word + internal caps)
  assert.equal(cleanCompanyName("Better Stack"), "Better Stack");
  assert.equal(cleanCompanyName("PostHog"), "PostHog");
  // a name that merely contains "http" mid-word is not truncated
  assert.equal(cleanCompanyName("Httpd Labs"), "Httpd Labs");
});
