// Чистая локальная база: админ owner@test.io / test-pass-123, PayMaster ещё не приглашён.
import postgres from 'postgres'; import { newPass } from '../server/util.js'; const sql = postgres('postgres://nda@127.0.0.1:5499/nda', { connection: { search_path: 'nda' } });
await sql`insert into admins(role,email,lang,pass_hash,joined_at) values('owner','owner@test.io','ru',${await newPass('test-pass-123')},now())`; await sql.end();
