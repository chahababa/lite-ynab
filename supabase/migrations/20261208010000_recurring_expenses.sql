-- 固定費用自動記帳：每月固定要付、但沒有刷卡通知信的費用（房租、轉帳的定期存款…）。
-- 這張表只存設定；實際入帳由 App 的排程端點 /api/cron/recurring-expenses 寫進 transactions，
-- 交易帶 source = 'recurring'、source_id = '<這張表的 id>:<YYYY-MM>'，
-- 靠既有的 (user_id, source, source_id) 唯一性保證同一條費用同一個月只會有一筆。
-- 不改動任何既有的交易資料。
create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  amount integer not null check (amount > 0),
  -- 每月幾號入帳；該月沒有這一天（例如 2 月 31 號）時由 App 改用當月最後一天。
  day_of_month smallint not null check (day_of_month between 1 and 31),
  category_id uuid not null references public.categories(id) on delete cascade,
  payment_method_id uuid not null references public.payment_methods(id) on delete cascade,
  -- fixed：到期直接入帳；variable：到期只提醒，使用者確認實際金額後才入帳。
  amount_mode text not null default 'fixed' check (amount_mode in ('fixed', 'variable')),
  enabled boolean not null default true,
  -- 從哪個月開始記（YYYY-MM）；更早的月份不會自動補記。
  start_month text not null check (start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now()),
  unique (user_id, name)
);

alter table public.recurring_expenses enable row level security;

-- 只能讀寫自己的設定；指定的分類與付款方式也必須是自己的。
create policy recurring_expenses_select_own on public.recurring_expenses
  for select using (user_id = (select auth.uid()));
create policy recurring_expenses_insert_own on public.recurring_expenses
  for insert with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.categories c where c.id = category_id and c.user_id = (select auth.uid()))
    and exists (select 1 from public.payment_methods p where p.id = payment_method_id and p.user_id = (select auth.uid()))
  );
create policy recurring_expenses_update_own on public.recurring_expenses
  for update using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.categories c where c.id = category_id and c.user_id = (select auth.uid()))
    and exists (select 1 from public.payment_methods p where p.id = payment_method_id and p.user_id = (select auth.uid()))
  );
create policy recurring_expenses_delete_own on public.recurring_expenses
  for delete using (user_id = (select auth.uid()));

revoke all on public.recurring_expenses from public, anon;
grant select, insert, update, delete on public.recurring_expenses to authenticated;
grant all on public.recurring_expenses to service_role;

-- 交易來源多允許一種 'recurring'。清單是既有的五種加上新的一種，現有資料列都符合。
alter table public.transactions drop constraint transactions_source_check;
alter table public.transactions add constraint transactions_source_check
  check (source in ('legacy', 'manual', 'ynab_import', 'hermes', 'email_import', 'recurring'));
