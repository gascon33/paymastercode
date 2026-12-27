-- Перевод сообщений чата: выключатель в настройках админа, изначально выключен.
alter table nda.company add column chat_translate boolean not null default false;
