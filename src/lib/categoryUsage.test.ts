import { describe, expect, it } from "vitest";

import { computeCategoryUsage } from "./categoryUsage";

const tx = (date: string, category_id: string) => ({ date, category_id });
const OLD = "2026-01-01T00:00:00Z";

describe("computeCategoryUsage", () => {
  it("counts only the last 90 days for sorting", () => {
    const usage = computeCategoryUsage(
      [{ id: "food", created_at: OLD }],
      [tx("2026-12-01", "food"), tx("2026-09-08", "food"), tx("2026-09-07", "food"), tx("2026-07-01", "food")],
      "2026-12-07",
    );

    expect(usage.food).toEqual({ recentCount: 2, rarelyUsed: false });
  });

  it("marks a category with no transaction in 180 days as rarely used", () => {
    const usage = computeCategoryUsage(
      [
        { id: "gas", created_at: OLD },
        { id: "rent", created_at: OLD },
      ],
      [tx("2026-06-10", "rent")],
      "2026-12-07",
    );

    expect(usage.gas).toEqual({ recentCount: 0, rarelyUsed: true });
    // 2026-06-10 正好是 180 天前，還算半年內
    expect(usage.rent).toEqual({ recentCount: 0, rarelyUsed: false });
  });

  it("does not hide a category created within the last 180 days even if it has never been used", () => {
    const usage = computeCategoryUsage([{ id: "work", created_at: "2026-12-01T03:00:00Z" }], [], "2026-12-07");

    expect(usage.work).toEqual({ recentCount: 0, rarelyUsed: false });
  });

  it("only reports categories it was given", () => {
    const usage = computeCategoryUsage([], [tx("2026-12-01", "ghost")], "2026-12-07");

    expect(usage).toEqual({});
  });
});
