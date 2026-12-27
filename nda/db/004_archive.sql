-- Архив: удалённая сделка сначала лежит здесь, стереть её навсегда можно вторым действием.
alter table nda.deals add column trashed_at timestamptz;
