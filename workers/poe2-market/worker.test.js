import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOverview, normalizeLeagues, MARKET_CATEGORIES, STASH_ITEM_CATEGORIES } from "./worker.js";

test("merges metadata-only currencies with priced lines", () => {
  const result = normalizeOverview({
    items: [
      { id: "1", name: "Orb of Augmentation", detailsId: "orb-of-augmentation", icon: "/augmentation.png" },
      { id: "2", name: "Exalted Orb" }
    ],
    lines: [
      { id: "2", primaryValue: 12.5, listingCount: 500 }
    ]
  });
  assert.equal(result.items.length, 2);
  const aug = result.items.find(x => x.name === "Orb of Augmentation");
  assert.ok(aug);
  assert.equal(aug.priced, false);
  assert.equal(aug.primaryValue, null);
  assert.equal(aug.icon, "/augmentation.png");
  assert.equal(result.items.find(x => x.name === "Exalted Orb").priced, true);
});

test("accepts object-shaped core.items metadata", () => {
  const result = normalizeOverview({
    core: { items: {
      "abc": { name: "Orb of Augmentation", detailsId: "orb-of-augmentation" }
    }},
    lines: []
  });
  assert.equal(result.items[0].id, "abc");
  assert.equal(result.items[0].name, "Orb of Augmentation");
});

test("merges metadata and price lines by ID", () => {
  const result = normalizeOverview({
    items: [{ id: "x", name: "Greater Exalted Orb", icon: "/x.png" }],
    lines: [{ id: "x", primaryValue: 3.2, variant: "Greater" }]
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].name, "Greater Exalted Orb");
  assert.equal(result.items[0].variant, "Greater");
  assert.equal(result.items[0].priced, true);
});

test("supports metadata-only payloads without dropping entries", () => {
  const result = normalizeOverview({ items: [{ id: "a", name: "Unpriced currency" }], lines: [] });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].priced, false);
});

test("normalizes league list, preserves IDs, and respects explicit current flag", () => {
  const leagues = normalizeLeagues([
    { id: "Conquerors of Wraeclast", name: "Conquerors of Wraeclast", current: true },
    { id: "Standard", name: "Standard", current: false }
  ]);
  assert.equal(leagues[0].id, "Conquerors of Wraeclast");
  assert.equal(leagues[0].current, true);
  assert.equal(leagues[1].current, false);
});

test("keeps exchange and stash-item categories distinct", () => {
  assert.ok(MARKET_CATEGORIES.includes("Currency"));
  assert.ok(MARKET_CATEGORIES.includes("Delirium"));
  assert.ok(MARKET_CATEGORIES.includes("Fragments"));
  assert.equal(MARKET_CATEGORIES.some(x => x.startsWith("Unique")), false);
  assert.deepEqual(STASH_ITEM_CATEGORIES, [
    "UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks",
    "UniqueCharms", "UniqueJewels", "UniqueSanctumRelics", "UniqueTablets",
    "PrecursorTablets"
  ]);
});

test("normalizes PoE2 stash item overview lines", () => {
  const result = normalizeOverview({
    lines: [
      { id: 101, itemId: "unique-tablet-id", name: "Test Unique Tablet", baseType: "Test Tablet", detailsId: "test-unique-tablet", primaryValue: 2.5, listingCount: 12, icon: "https://example.com/tablet.png" },
      { id: 102, itemId: "precursor-tablet-id", name: "Test Precursor Tablet", baseType: "Precursor Tablet", primaryValue: 0 }
    ]
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.items.find(x => x.name === "Test Unique Tablet").priced, true);
  assert.equal(result.items.find(x => x.name === "Test Unique Tablet").icon, "https://example.com/tablet.png");
  assert.equal(result.items.find(x => x.name === "Test Precursor Tablet").priced, false);
});
