import test from "node:test";
import assert from "node:assert/strict";
import { levenshtein, scoreProductMatch, tokenizeQuery } from "../lib/search";

test("tokenizeQuery and levenshtein normalize and measure typos", () => {
  assert.deepEqual(tokenizeQuery("  Monge! Dog, Adult 1.5kg "), [
    "monge",
    "dog",
    "adult",
    "5kg",
  ]);
  assert.equal(levenshtein("chiken", "chicken"), 1);
  assert.equal(levenshtein("salmn", "salmon"), 1);
});

test("scoreProductMatch ranks exact/multi-token matches higher and handles typos", () => {
  const salmonCat = {
    name: "B-Wild Grain Free Adult Salmon and Peas for Cats",
    brandName: "Monge",
    categoryName: "Dry Cat Food",
    petType: "Cat",
    isFeatured: true,
  };
  const chickenDog = {
    name: "Gemon Chunks Adult Medium Chicken",
    brandName: "Gemon",
    categoryName: "Wet Dog Food",
    petType: "Dog",
    isFeatured: false,
  };

  // Multi-token out-of-order search
  const s1 = scoreProductMatch(salmonCat, "monge salmon cat");
  const s2 = scoreProductMatch(chickenDog, "monge salmon cat");
  assert.ok(s1 > s2, `Expected salmonCat (${s1}) > chickenDog (${s2})`);

  // Typo-tolerant search ("chiken" -> "chicken")
  const typoScore = scoreProductMatch(chickenDog, "chiken");
  assert.ok(typoScore > 0, `Expected positive typo score, got ${typoScore}`);

  // Barcode scoring (admin search)
  assert.ok(scoreProductMatch({ name: "Test Food", barcode: "890123456" }, "890123456") >= 3500);
  assert.ok(scoreProductMatch({ name: "Test Food", barcode: "890123456" }, "890123") >= 3000);
});

