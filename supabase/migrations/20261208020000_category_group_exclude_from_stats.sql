-- 大項可以標成「不算進個人統計」（例如公司代墊的帳）。
-- 標了之後，帳照樣留在交易清單，但預算合計、本月總覽、報表與月報都不把這個大項算進去。
-- 只加一個欄位，預設 false（跟現在一樣全部都算）；不改動任何既有資料。
-- 讀寫權限沿用 category_groups 既有的 RLS（只能改自己的大項）。
alter table public.category_groups
  add column if not exists exclude_from_stats boolean not null default false;

comment on column public.category_groups.exclude_from_stats is
  'true：這個大項不算進個人統計（預算合計、本月總覽、報表、月報）。';
