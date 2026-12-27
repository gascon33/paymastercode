-- Два вида чата: open - открытая ссылка для простого общения, deal - ссылка с параметрами: сколько агентов с каждой стороны и до какого срока.
alter table nda.chats add column mode text not null default 'deal' check(mode in('open','deal')), add column link jsonb;
alter table nda.seats add column name_enc text, drop constraint seats_role_check, add constraint seats_role_check check(role in('seller','buyer','agent','guest','owner','paymaster'));
