import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireGuestVisit, setGuestCookie } = vi.hoisted(() => ({
  requireGuestVisit: vi.fn(), setGuestCookie: vi.fn(),
}));
vi.mock('@/lib/guest-session', () => ({
  requireGuestVisit,
  setGuestCookie,
  isGuestFailure: (value: unknown) => value instanceof Response,
}));

import { GET } from './route';

describe('GET /api/table/session', () => {
  beforeEach(() => vi.clearAllMocks());

  it('restores the visit and public mobile identity for the requested table', async () => {
    requireGuestVisit.mockResolvedValue({ tokenId: 'token-1', sessionId: 'session-1', guestId: 'guest-1', tableId: 'table-1', guestName: 'Ana', rawToken: 'secret-token' });
    const response = await GET(new Request('http://localhost/api/table/session?table_id=table-1'));
    expect(response.status).toBe(200);
    expect(requireGuestVisit).toHaveBeenCalledWith(expect.any(Request), 'table-1');
    expect(await response.json()).toEqual({ table_id: 'table-1', session_id: 'session-1', name: 'Ana' });
    expect(setGuestCookie).toHaveBeenCalledWith(expect.any(Response), 'secret-token');
  });

  it('returns 401 and preserves a cookie that may belong to a different table', async () => {
    requireGuestVisit.mockResolvedValue(new Response(null, { status: 401 }));
    const response = await GET(new Request('http://localhost/api/table/session?table_id=table-1'));
    expect(response.status).toBe(401);
    expect(response.headers.has('set-cookie')).toBe(false);
  });
});
