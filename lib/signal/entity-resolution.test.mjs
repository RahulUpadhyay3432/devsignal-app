import test from "node:test";
import assert from "node:assert/strict";
import { companyId, resolveCompanyName } from "./util.ts";

test("companyId merges legal-suffix variants of one company (entity resolution)", () => {
  assert.equal(companyId("Acme Corp"), companyId("Acme"));
  assert.equal(companyId("Databricks"), companyId("databricks"));
  assert.equal(companyId("Shakahl Ltd."), companyId("Shakahl"));
  assert.notEqual(companyId("Acme"), companyId("Globex"));
});

test("resolveCompanyName filters schools, students, and non-companies", () => {
  assert.equal(resolveCompanyName("Georgia Tech"), null);
  assert.equal(resolveCompanyName("en la escuela"), null);
  assert.equal(resolveCompanyName("University of Somewhere"), null);
  assert.equal(resolveCompanyName("Student at SomePlace"), null);
  assert.equal(resolveCompanyName("Freelance"), null);
  assert.equal(resolveCompanyName(""), null);
});

test("resolveCompanyName extracts the real company from a bio / handle", () => {
  assert.equal(resolveCompanyName("Platform whisperer @ Shakahl Ltd. • Made GitLab work"), "Shakahl Ltd");
  assert.equal(resolveCompanyName("@vercel"), "vercel");
  assert.equal(resolveCompanyName("Databricks"), "Databricks");
});
