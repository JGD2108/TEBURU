import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { expect, it } from 'vitest';

const databaseUrl = process.env.RECOVERY_TEST_DATABASE_URL;

it.skipIf(!databaseUrl)('backfills legacy guest identities and provisions new ones without pgcrypto on the search path', async () => {
  const url = new URL(databaseUrl!);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !url.pathname.startsWith('/teburu_')) {
    throw new Error('Use a disposable local Teburu database.');
  }
  const client = new Client({ connectionString: databaseUrl });
  const schema = 'test_recovery_' + randomUUID().replaceAll('-', '');
  const guestId = randomUUID();
  const tokenHash = createHash('sha256').update(randomBytes(32)).digest('hex');
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path TO ${schema}`);
    const { rows: [capability] } = await client.query("SELECT to_regprocedure('gen_random_bytes(integer)') AS random_bytes");
    expect(capability.random_bytes).toBeNull();
    await client.query(`
      CREATE TABLE session_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
      CREATE TABLE guest_access_tokens (session_user_id uuid REFERENCES session_users (id), token_hash text NOT NULL);
    `);
    await client.query('INSERT INTO session_users (id) VALUES ($1)', [guestId]);
    await client.query('INSERT INTO guest_access_tokens (session_user_id, token_hash) VALUES ($1, $2)', [guestId, tokenHash]);

    const migration = await readFile(new URL('../../../../../supabase/migrations/20261209042000_guest_recovery_credentials.sql', import.meta.url), 'utf8');
    await client.query(migration);
    const { rows: [legacy] } = await client.query(`
      SELECT guest.id, access.token_hash, credential.recovery_id, credential.code
      FROM session_users guest
      JOIN guest_access_tokens access ON access.session_user_id = guest.id
      JOIN guest_recovery_credentials credential ON credential.session_user_id = guest.id
      WHERE guest.id = $1`, [guestId]);
    expect(legacy).toEqual({
      id: guestId, token_hash: tokenHash, recovery_id: expect.stringMatching(/^[0-9A-F]{12}$/),
      code: expect.stringMatching(/^[0-9]{4}$/),
    });

    const { rows: [newGuest] } = await client.query('INSERT INTO session_users DEFAULT VALUES RETURNING id');
    const { rows: [created] } = await client.query('SELECT recovery_id, code FROM guest_recovery_credentials WHERE session_user_id = $1', [newGuest.id]);
    expect(created).toEqual({ recovery_id: expect.stringMatching(/^[0-9A-F]{12}$/), code: expect.stringMatching(/^[0-9]{4}$/) });
    expect(created.recovery_id).not.toBe(legacy.recovery_id);
  } finally {
    await client.query('ROLLBACK').finally(() => client.end());
  }
});
