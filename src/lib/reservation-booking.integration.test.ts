import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { createPublicReservation, reservationProposal } from './reservation-booking';

const url = process.env.RESERVATION_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('booking against PostgreSQL', () => {
  const pool = new Pool({ connectionString: url });
  const schema = `booking_test_${process.pid}`;
  beforeAll(async () => {
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(`SET search_path TO ${schema};
      CREATE TABLE restaurants (id uuid PRIMARY KEY, name text, slug text, status text);
      CREATE TABLE restaurant_settings (restaurant_id uuid, reservation_timezone text, reservation_minimum_notice_minutes int, reservation_duration_minutes int, reservation_early_open_minutes int);
      CREATE TABLE tables (id uuid PRIMARY KEY, restaurant_id uuid, capacity int, table_number int);
      CREATE TABLE table_reservations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid, customer_name text, customer_contact text, party_size int, starts_at timestamptz, ends_at timestamptz, status text, access_code text);
      CREATE TABLE reservation_tables (reservation_id uuid, table_id uuid);
      CREATE TABLE staff (user_id uuid, restaurant_id uuid);
      CREATE TABLE table_operation_events (restaurant_id uuid, actor_staff_id uuid, operation text, result text, table_ids uuid[], session_id uuid, reservation_id uuid, reason text, previous_state jsonb, next_state jsonb, metadata jsonb);
      INSERT INTO restaurants VALUES ('11111111-1111-1111-1111-111111111111', 'Ejemplo', 'ejemplo', 'active');
      INSERT INTO restaurant_settings VALUES ('11111111-1111-1111-1111-111111111111', 'America/Bogota', 0, 90, 15);
      INSERT INTO tables VALUES ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 4, 1);`);
  });
  afterAll(async () => { await pool.query(`DROP SCHEMA ${schema} CASCADE`); await pool.end(); });
  it('permits only one of two simultaneous requests for the last table', async () => {
    const a = await pool.connect(); const b = await pool.connect();
    try {
      await Promise.all([a.query(`SET search_path TO ${schema}`), b.query(`SET search_path TO ${schema}`)]);
      const input = { slug: 'ejemplo', starts_at: '2099-01-01T19:00', party_size: 4, customer_name: 'Ana', customer_contact: '123', table_ids: ['22222222-2222-2222-2222-222222222222'] };
      const preview = await reservationProposal(a, input);
      expect(preview.venue.starts_at.toISOString()).toBe('2099-01-02T00:00:00.000Z');
      await Promise.all([a.query('BEGIN'), b.query('BEGIN')]);
      const first = await createPublicReservation(a, input);
      const waiting = createPublicReservation(b, input);
      await a.query('COMMIT');
      const second = await waiting;
      await b.query('COMMIT');
      expect(first.conflict).toBe(false);
      expect(second.conflict).toBe(true);
      expect(second.proposal.tables).toBeNull();
    } finally { a.release(); b.release(); }
  });
});
