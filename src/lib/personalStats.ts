// 「不算進個人統計」的大項（例如公司代墊的帳）：帳照樣留在交易清單裡，
// 但本月總覽、預算合計、報表與月報都不把它算進去。
// 判斷依據是 category_groups.exclude_from_stats；欄位不存在或是 false 都當作「要算」。

import type { Category, CategoryGroup } from "./types";

type GroupFlag = Pick<CategoryGroup, "id" | "exclude_from_stats">;
type CategoryRef = Pick<Category, "id" | "category_group_id">;

export function isExcludedGroup(group: Pick<CategoryGroup, "exclude_from_stats"> | null | undefined): boolean {
  return group?.exclude_from_stats === true;
}

/** 屬於「不算進個人統計」大項的小項 id。 */
export function excludedCategoryIds(groups: GroupFlag[], categories: CategoryRef[]): Set<string> {
  const excludedGroupIds = new Set(groups.filter(isExcludedGroup).map((group) => group.id));
  if (excludedGroupIds.size === 0) return new Set();
  return new Set(
    categories.filter((category) => excludedGroupIds.has(category.category_group_id)).map((category) => category.id),
  );
}

/** 把屬於排除大項的列（交易、預算…）拿掉。 */
export function keepPersonal<T extends { category_id: string }>(rows: T[], excluded: ReadonlySet<string>): T[] {
  return excluded.size === 0 ? rows : rows.filter((row) => !excluded.has(row.category_id));
}

/** 一整組資料只留下個人的部分：排除的大項、它底下的小項、預算與交易都拿掉。 */
export function personalCollections<
  C extends {
    groups: CategoryGroup[];
    categories: Category[];
    budgets: { category_id: string }[];
    transactions: { category_id: string }[];
  },
>(collections: C): C {
  const excluded = excludedCategoryIds(collections.groups, collections.categories);
  if (excluded.size === 0) return collections;
  return {
    ...collections,
    groups: collections.groups.filter((group) => !isExcludedGroup(group)),
    categories: collections.categories.filter((category) => !excluded.has(category.id)),
    budgets: keepPersonal(collections.budgets, excluded),
    transactions: keepPersonal(collections.transactions, excluded),
  };
}
