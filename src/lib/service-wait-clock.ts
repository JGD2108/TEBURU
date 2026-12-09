import type { PoolClient } from 'pg';

export async function readServiceWaitClock(client: PoolClient) {
  const { rows: [{ occurred_at }] } = await client.query<{ occurred_at: Date }>('SELECT clock_timestamp() AS occurred_at');
  return occurred_at;
}
