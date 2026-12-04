-- Esaalat payment integration. Additive only; preserves all existing payment history.
alter table public.payment_transactions
  add column if not exists esaalat_intent_id uuid,
  add column if not exists esaalat_payment_code text,
  add column if not exists receipt_number text,
  add column if not exists verified_at timestamptz,
  add column if not exists esaalat_wallet_id uuid,
  add column if not exists esaalat_provider text;

alter table public.payment_transactions
  drop constraint if exists payment_transactions_provider_check;

alter table public.payment_transactions
  add constraint payment_transactions_provider_check
  check (provider in ('jeeb', 'alkuraimi', 'jawali', 'one_cash', 'floosak', 'manual', 'esaalat'));

create unique index if not exists payment_transactions_esaalat_intent_unique
  on public.payment_transactions(esaalat_intent_id)
  where esaalat_intent_id is not null;

create unique index if not exists payment_transactions_receipt_number_unique
  on public.payment_transactions(receipt_number)
  where receipt_number is not null;

create index if not exists payment_transactions_payer_created_idx
  on public.payment_transactions(payer_id, created_at desc);

comment on column public.payment_transactions.esaalat_intent_id is
  'Esaalat payment intent identifier; set only by trusted Edge Functions.';
comment on column public.payment_transactions.receipt_number is
  'Unique receipt number issued after verified payment only.';
