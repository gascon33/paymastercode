-- Тестовый режим кабинета, у каждого админа свой. Пока PayMaster не подписал за компанию, режим действует всегда.
alter table nda.admins add column test_mode boolean not null default true;
