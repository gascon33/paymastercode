alter table pf_legs drop constraint if exists pf_legs_deal_id_asset_key;
alter table pf_legs add constraint pf_legs_deal_payer_key unique (deal_id, payer_role);
alter table pf_deals add column if not exists provider_accepted_at timestamptz;
alter table pf_deals add column if not exists provider_declined_reason text;
alter table pf_deals add column if not exists commission_version int not null default 1;
alter table pf_providers add column if not exists member_invite_token text unique;
alter table pf_providers add column if not exists payment_details jsonb not null default '{}'::jsonb;
