-- Общая ссылка на чат: ею делятся оба админа, роль человек выбирает при входе. Убранный участник теряет доступ, его сообщения остаются.
alter table nda.chats add column join_hash text unique, add column join_enc text;
alter table nda.seats add column gone_at timestamptz;
