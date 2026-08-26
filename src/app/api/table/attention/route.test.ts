import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, requireGuestSession } = vi.hoisted(() => ({ query: vi.fn(), requireGuestSession: vi.fn() }));
vi.mock('@/lib/db', () => ({ query }));
vi.mock('@/lib/guest-session', () => ({ requireGuestSession, isGuestFailure: (value: unknown) => value instanceof Response }));

import { POST } from './route';

const request = (body: Record<string, unknown>) => new Request('http://localhost/api/table/attention', { method: 'POST', body: JSON.stringify(body) });

describe('guest table attention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireGuestSession.mockResolvedValue({ sessionId: 'session-1', tableId: 'table-1' });
    query.mockResolvedValue({ rowCount: 1, rows: [] });
  });

  it('only turns attention on for the active guest table, even when a false value is posted', async () => {
    const response = await POST(request({ table_id: 'table-1', needs_attention: false }));

    expect(response.status).toBe(200);
    expect(requireGuestSession).toHaveBeenCalledWith(expect.any(Request), 'table-1');
    expect(query).toHaveBeenCalledWith(expect.stringContaining('SET needs_attention = $1'), [true, 'table-1', 'session-1']);
  });

  it('keeps expired guest sessions out of the attention update', async () => {
    requireGuestSession.mockResolvedValue(new Response(null, { status: 401 }));

    const response = await POST(request({ table_id: 'table-1' }));

    expect(response.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });
});
