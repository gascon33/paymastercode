-- PayMasterCode Platform: сделки эскроу / прямая купля-продажа
-- Все таблицы pf_* доступны только через Edge Function platform (service role). RLS включён, политик нет.

create table if not exists pf_providers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'company' check (kind in ('company','bank')),
  country text,
  bank_name text,
  currencies text[] not null default '{}',
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists pf_provider_members (
  provider_id uuid not null references pf_providers(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (provider_id, user_id)
);

create table if not exists pf_deals (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  mode text check (mode in ('escrow','direct')),
  operation text not null check (operation in ('fiat_transfer','fiat_to_usdt','usdt_to_fiat')),
  status text not null default 'request' check (status in (
    'request','draft','invited','nda','kyc','contract','funding','exchange','releasing','completed','cancelled','rejected','dispute')),
  created_by uuid references users(id),
  client_user_id uuid references users(id),
  provider_id uuid references pf_providers(id),
  invite_token text unique,
  amount_send numeric,
  currency_send text,
  amount_receive numeric,
  currency_receive text,
  rate numeric,
  network text check (network in ('TRC20','ERC20')),
  client_wallet text,
  client_bank jsonb not null default '{}'::jsonb,
  sender_bank jsonb not null default '{}'::jsonb,
  details text,
  provider_note text,
  kyc_retention_days int not null default 90,
  deadline date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists pf_deals_client_idx on pf_deals(client_user_id);
create index if not exists pf_deals_provider_idx on pf_deals(provider_id);

create table if not exists pf_participants (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references pf_deals(id) on delete cascade,
  user_id uuid references users(id),
  role text not null check (role in ('client','provider','agent','paymaster')),
  side text check (side in ('client','paymaster')),
  label text,
  invite_token text unique,
  joined_at timestamptz,
  nda_signed_at timestamptz,
  payout_method text check (payout_method in ('usdt','bank')),
  payout_details jsonb not null default '{}'::jsonb,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pf_participants_deal_idx on pf_participants(deal_id);
create index if not exists pf_participants_user_idx on pf_participants(user_id);

-- Строки комиссий: кто получает, сколько, кто платит
create table if not exists pf_commissions (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references pf_deals(id) on delete cascade,
  recipient_participant_id uuid references pf_participants(id) on delete cascade, -- null = PayMaster
  kind text not null default 'percent' check (kind in ('percent','fixed')),
  value numeric not null check (value >= 0),
  payer text not null default 'client' check (payer in ('client','provider','split')),
  client_share_pct numeric not null default 100 check (client_share_pct between 0 and 100),
  confirmed_by_recipient_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pf_commissions_deal_idx on pf_commissions(deal_id);

-- Подтверждение каждой стороной своей части комиссий
create table if not exists pf_commission_acks (
  deal_id uuid not null references pf_deals(id) on delete cascade,
  participant_id uuid not null references pf_participants(id) on delete cascade,
  version int not null,
  acked_at timestamptz not null default now(),
  primary key (deal_id, participant_id, version)
);

-- KYC-файлы: зашифрованы AES-256-GCM ключом приложения до записи в хранилище
create table if not exists pf_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  deal_id uuid references pf_deals(id) on delete set null,
  uploaded_by uuid references users(id),
  kind text not null check (kind in ('passport','cis','director_passport','bank_statement','pof','contract_upload','other')),
  storage_path text,
  iv text,
  mime text,
  size_bytes int,
  original_name text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_comment text,
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  uploaded_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists pf_files_user_idx on pf_files(user_id);
create index if not exists pf_files_deal_idx on pf_files(deal_id);

create table if not exists pf_file_access (
  id bigint generated always as identity primary key,
  file_id uuid references pf_files(id) on delete set null,
  user_id uuid references users(id),
  action text not null,
  allowed boolean not null,
  created_at timestamptz not null default now()
);

create table if not exists pf_documents (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references pf_deals(id) on delete cascade,
  kind text not null check (kind in ('nda','contract')),
  version int not null default 1,
  body text not null,
  sha256 text not null,
  status text not null default 'signing' check (status in ('signing','signed','superseded')),
  created_at timestamptz not null default now(),
  signed_at timestamptz
);
create index if not exists pf_documents_deal_idx on pf_documents(deal_id);

create table if not exists pf_signatures (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references pf_documents(id) on delete cascade,
  participant_id uuid not null references pf_participants(id),
  user_id uuid not null references users(id),
  full_name text,
  doc_sha256 text not null,
  ip text,
  user_agent text,
  signed_at timestamptz not null default now(),
  unique (document_id, participant_id)
);

create table if not exists pf_otp (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  purpose text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pf_otp_user_idx on pf_otp(user_id, purpose);

-- Две "ноги" сделки: фиат и USDT
create table if not exists pf_legs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references pf_deals(id) on delete cascade,
  asset text not null check (asset in ('fiat','usdt')),
  payer_role text not null check (payer_role in ('client','provider')),
  expected_amount numeric not null,
  currency text not null,
  network text,
  pay_to jsonb not null default '{}'::jsonb,       -- куда платить (эскроу PayMaster или вторая сторона)
  reference text,                                  -- референс платежа / уникальная сумма
  received_amount numeric,
  status text not null default 'waiting' check (status in ('waiting','sent','received','locked','released','settled','refunded')),
  deposit_ref text,                                -- хэш / номер платежа поступления
  deposit_at timestamptz,
  payout_to jsonb not null default '{}'::jsonb,    -- куда выплачивается после обмена
  payout_amount numeric,
  payout_ref text,
  payout_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (deal_id, asset)
);

create table if not exists pf_confirmations (
  deal_id uuid not null references pf_deals(id) on delete cascade,
  participant_id uuid not null references pf_participants(id) on delete cascade,
  kind text not null default 'exchange',
  confirmed_at timestamptz not null default now(),
  primary key (deal_id, participant_id, kind)
);

create table if not exists pf_payouts (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references pf_deals(id) on delete cascade,
  participant_id uuid references pf_participants(id),
  purpose text not null check (purpose in ('principal','commission','refund')),
  asset text not null check (asset in ('fiat','usdt')),
  amount numeric not null,
  currency text not null,
  destination jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  ref text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pf_payouts_deal_idx on pf_payouts(deal_id);

create table if not exists pf_events (
  id bigint generated always as identity primary key,
  deal_id uuid references pf_deals(id) on delete cascade,
  actor_user_id uuid references users(id),
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  visibility text not null default 'all' check (visibility in ('all','staff')),
  created_at timestamptz not null default now()
);
create index if not exists pf_events_deal_idx on pf_events(deal_id, id);

-- Профиль KYC пользователя (тип лица, компания)
create table if not exists pf_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  entity text not null default 'personal' check (entity in ('personal','company')),
  company_name text,
  company_reg text,
  company_country text,
  kyc_status text not null default 'none' check (kyc_status in ('none','pending','approved','rejected')),
  kyc_reviewed_by uuid references users(id),
  kyc_reviewed_at timestamptz,
  payout_method text check (payout_method in ('usdt','bank')),
  payout_details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['pf_providers','pf_provider_members','pf_deals','pf_participants','pf_commissions','pf_commission_acks',
    'pf_files','pf_file_access','pf_documents','pf_signatures','pf_otp','pf_legs','pf_confirmations','pf_payouts','pf_events','pf_profiles']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

create or replace function pf_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists pf_deals_touch on pf_deals;
create trigger pf_deals_touch before update on pf_deals for each row execute function pf_touch();

-- Подписанные документы и подписи неизменяемы
create or replace function pf_forbid_change() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'immutable'; end $$;
drop trigger if exists pf_signatures_immutable on pf_signatures;
create trigger pf_signatures_immutable before update or delete on pf_signatures for each row execute function pf_forbid_change();

insert into storage.buckets (id, name, public, file_size_limit)
values ('pf-kyc', 'pf-kyc', false, 15728640)
on conflict (id) do nothing;
