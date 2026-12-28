-- Личный кабинет админа и PayMaster: имя, где выполнен вход.
alter table nda.admins add column name_enc text;
alter table nda.sessions add column id uuid not null default gen_random_uuid(), add column device text, add column seen_at timestamptz;
