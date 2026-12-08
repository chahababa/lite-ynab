import { describe, expect, it } from "vitest";

import { excludedCategoryIds, keepPersonal, personalCollections } from "./personalStats";
import type { Category, CategoryGroup } from "./types";

const group = (id: string, exclude?: boolean): CategoryGroup => ({
  id,
  user_id: "user-1",
  name: id,
  sort_order: 10,
  ...(exclude === undefined ? {} : { exclude_from_stats: exclude }),
});

const category = (id: string, groupId: string): Category => ({
  id,
  user_id: "user-1",
  category_group_id: groupId,
  name: id,
  is_auto: false,
  auto_amount: 0,
  is_quick: false,
  sort_order: 10,
});

const groups = [group("personal"), group("company", true), group("family", false)];
const categories = [category("food", "personal"), category("pos", "company"), category("trip", "family")];

describe("personalStats", () => {
  it("finds the categories of groups marked exclude_from_stats", () => {
    expect([...excludedCategoryIds(groups, categories)]).toEqual(["pos"]);
  });

  it("treats a missing flag (column not created yet) as counted", () => {
    expect(excludedCategoryIds([group("personal"), group("company")], categories).size).toBe(0);
  });

  it("drops rows of excluded categories and keeps the rest", () => {
    const rows = [
      { category_id: "food", amount: 100 },
      { category_id: "pos", amount: 35400 },
    ];
    expect(keepPersonal(rows, new Set(["pos"]))).toEqual([{ category_id: "food", amount: 100 }]);
    expect(keepPersonal(rows, new Set())).toBe(rows);
  });

  it("removes excluded groups, categories, budgets and transactions from a collection but keeps other fields", () => {
    const result = personalCollections({
      groups,
      categories,
      budgets: [{ category_id: "food" }, { category_id: "pos" }],
      transactions: [{ category_id: "pos" }, { category_id: "trip" }],
      incomes: [{ amount: 150000 }],
    });

    expect(result.groups.map((item) => item.id)).toEqual(["personal", "family"]);
    expect(result.categories.map((item) => item.id)).toEqual(["food", "trip"]);
    expect(result.budgets).toEqual([{ category_id: "food" }]);
    expect(result.transactions).toEqual([{ category_id: "trip" }]);
    expect(result.incomes).toEqual([{ amount: 150000 }]);
  });
});
