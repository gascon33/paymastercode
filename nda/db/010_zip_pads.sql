-- Копия в ZIP: отметка, что её скачали. Подпись с телефона: одноразовый код живёт 10 минут и не связан ни с кем.
alter table nda.chats add column zip_at timestamptz;
alter table nda.deals add column zip_at timestamptz;
create table nda.pads(k text primary key, sig_enc text, expires timestamptz not null);
alter table nda.pads enable row level security;
