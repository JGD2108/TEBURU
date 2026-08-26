import { afterEach, describe, expect, it, vi } from 'vitest';

const { requireGuestSession, getPoolClient } = vi.hoisted(() => ({ requireGuestSession: vi.fn(), getPoolClient: vi.fn() }));
vi.mock('@/lib/guest-session', () => ({ requireGuestSession, isGuestFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/db', () => ({ getPoolClient }));

import { POST } from './route';

describe('POST /api/table/payer-roulette', () => {
  afterEach(() => vi.clearAllMocks());

  it('requires at least one selected participant before opening a database transaction', async () => {
    requireGuestSession.mockResolvedValue({ sessionId: 'session-1', guestId: 'guest-1' });
    const response = await POST(new Request('http://localhost/api/table/payer-roulette', { method: 'POST', body: JSON.stringify({ participant_ids: [] }) }));
    expect(response.status).toBe(400);
    expect(getPoolClient).not.toHaveBeenCalled();
  });

  it('rejects a request without a valid guest session', async () => {
    requireGuestSession.mockResolvedValue(new Response(JSON.stringify({ error: 'Sesión de mesa requerida' }), { status: 401 }));
    const response = await POST(new Request('http://localhost/api/table/payer-roulette', { method: 'POST', body: JSON.stringify({ participant_ids: ['guest-1'] }) }));
    expect(response.status).toBe(401);
  });
});
