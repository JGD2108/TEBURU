import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireRole, query, getPoolClient, ensureMenuImportBucket, menuImportStorage, dispatchMenuImportAnalysis } = vi.hoisted(() => ({
  requireRole: vi.fn(), query: vi.fn(), getPoolClient: vi.fn(), ensureMenuImportBucket: vi.fn(), menuImportStorage: vi.fn(), dispatchMenuImportAnalysis: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ requireRole, isAuthorizationFailure: (value: unknown) => value instanceof Response }));
vi.mock('@/lib/db', () => ({ query, getPoolClient }));
vi.mock('@/lib/menu-import-storage', () => ({
  menuImportBucket: 'menu-imports', ensureMenuImportBucket, menuImportStorage,
}));
vi.mock('@/lib/menu-import/dispatcher', () => ({ dispatchMenuImportAnalysis }));

import { GET as listImports, POST as createImport } from './route';
import { DELETE as deleteImport, GET as getImport } from './[id]/route';
import { GET as getSource } from './[id]/source/route';
import { PATCH as updateDraft } from './[id]/draft-items/[itemId]/route';
import { POST as publish } from './[id]/publish/route';
import { POST as retryImport } from './[id]/retry/route';
import { POST as authorizeUpload } from './upload-authorizations/route';
import { POST as finalizeUpload } from './finalize/route';
import { GET as publicSettings } from '@/app/api/public/settings/route';

const staff = { userId: 'admin-1', name: 'Admin', role: 'admin', restaurantId: 'restaurant-a', isPlatformAdmin: false };
const context = (id = 'import-a', itemId = 'item-a') => ({ params: Promise.resolve({ id, itemId }) });

function uploadRequest(file: File, analyzerVersion?: string) {
  const form = new FormData(); form.set('file', file);
  if (analyzerVersion) form.set('analyzerVersion', analyzerVersion);
  return new Request('http://localhost/api/admin/menu-import', { method: 'POST', body: form });
}

function jsonRequest(url: string, body: unknown, requestId = 'request-1') {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
    body: JSON.stringify(body),
  });
}

describe('PDF menu import APIs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue(staff);
  });

  it('rejects invalid PDF uploads before storage or draft creation', async () => {
    const response = await createImport(uploadRequest(new File(['not a pdf'], 'menu.txt', { type: 'text/plain' })));
    expect(response.status).toBe(400);
    expect(ensureMenuImportBucket).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('creates a restaurant-scoped import for a valid PDF', async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    ensureMenuImportBucket.mockResolvedValue({ storage: { from: vi.fn().mockReturnValue({ upload }) } });
    query.mockResolvedValue({ rows: [{ id: 'import-a', status: 'pending' }] });
    const response = await createImport(uploadRequest(new File(['%PDF-1.7'], 'menu.pdf', { type: 'application/pdf' })));
    expect(response.status).toBe(201);
    expect(upload).toHaveBeenCalledWith(expect.stringContaining('restaurants/restaurant-a/sources/'), expect.any(Uint8Array), expect.objectContaining({ contentType: 'application/pdf' }));
    expect(query.mock.calls[0][1]).toEqual(expect.arrayContaining(['restaurant-a', 'admin-1', 'menu.pdf']));
  });

  it('stores an explicitly selected text-only analyzer only when the server rollout is enabled', async () => {
    const originalEnabled = process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = 'true';
    try {
      const upload = vi.fn().mockResolvedValue({ error: null });
      ensureMenuImportBucket.mockResolvedValue({ storage: { from: vi.fn().mockReturnValue({ upload }) } });
      query.mockResolvedValue({ rows: [{ id: 'import-v5', status: 'pending', analyzer_version: 'menu-import-v5-text' }] });

      const response = await createImport(uploadRequest(new File(['%PDF-1.7'], 'menu.pdf', { type: 'application/pdf' }), 'menu-import-v5-text'));

      expect(response.status).toBe(201);
      expect(query.mock.calls[0][0]).toContain('analyzer_version');
      expect(query.mock.calls[0][1]).toEqual(expect.arrayContaining(['menu-import-v5-text']));
    } finally {
      if (originalEnabled === undefined) delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
      else process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = originalEnabled;
    }
  });

  it('preserves an omitted visual default without implicitly creating a V5 job', async () => {
    const originalVersion = process.env.MENU_IMPORT_ANALYZER_VERSION;
    const originalEnabled = process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    process.env.MENU_IMPORT_ANALYZER_VERSION = 'menu-import-v4-visual';
    process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = 'true';
    try {
      const upload = vi.fn().mockResolvedValue({ error: null });
      ensureMenuImportBucket.mockResolvedValue({ storage: { from: vi.fn().mockReturnValue({ upload }) } });
      query.mockResolvedValue({ rows: [{ id: 'import-v4', status: 'pending', analyzer_version: 'menu-import-v4-visual' }] });

      const response = await createImport(uploadRequest(new File(['%PDF-1.7'], 'menu.pdf', { type: 'application/pdf' })));

      expect(response.status).toBe(201);
      expect(query.mock.calls[0][1]).toEqual(expect.arrayContaining(['menu-import-v4-visual']));
    } finally {
      if (originalVersion === undefined) delete process.env.MENU_IMPORT_ANALYZER_VERSION;
      else process.env.MENU_IMPORT_ANALYZER_VERSION = originalVersion;
      if (originalEnabled === undefined) delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
      else process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = originalEnabled;
    }
  });

  it('does not expose analyzer models or keys in the authorized import list metadata', async () => {
    const originalEnabled = process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    try {
      query.mockResolvedValueOnce({ rows: [] });
      const response = await listImports(new Request('http://localhost/api/admin/menu-import'));
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data.analyzerOptions).toEqual([
        { version: 'menu-import-v3-visual', label: 'Visual V3' },
        { version: 'menu-import-v4-visual', label: 'Visual V4' },
      ]);
      expect(JSON.stringify(payload.data.analyzerOptions)).not.toMatch(/model|key/i);
    } finally {
      if (originalEnabled === undefined) delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
      else process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = originalEnabled;
    }
  });

  it('does not disclose another restaurant’s draft or source document', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const draftResponse = await getImport(new Request('http://localhost'), context());
    expect(draftResponse.status).toBe(404);
    expect(query.mock.calls[0][1]).toEqual(['import-a', 'restaurant-a']);

    query.mockReset(); query.mockResolvedValueOnce({ rows: [] });
    const sourceResponse = await getSource(new Request('http://localhost'), context());
    expect(sourceResponse.status).toBe(404);
    expect(menuImportStorage).not.toHaveBeenCalled();
    expect(query.mock.calls[0][1]).toEqual(['import-a', 'restaurant-a']);
  });

  it('issues a short-lived source URL only after restaurant authorization', async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://private.example/pdf' }, error: null });
    query.mockResolvedValue({ rows: [{ source_storage_path: 'restaurants/restaurant-a/sources/menu.pdf' }] });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ createSignedUrl }) } });
    const response = await getSource(new Request('http://localhost'), context());
    expect(response.status).toBe(200);
    expect(createSignedUrl).toHaveBeenCalledWith('restaurants/restaurant-a/sources/menu.pdf', 300);
  });

  it('keeps draft edits restaurant-scoped and rejects invalid prices', async () => {
    const invalid = await updateDraft(new Request('http://localhost', { method: 'PATCH', body: JSON.stringify({ price: -1 }) }), context());
    expect(invalid.status).toBe(400);
    expect(query).not.toHaveBeenCalled();

    query.mockResolvedValue({ rows: [{ id: 'item-a', name: 'Arepa', price: '9.5' }] });
    const response = await updateDraft(new Request('http://localhost', { method: 'PATCH', body: JSON.stringify({ name: ' Arepa ', price: 9.5, approved: true }) }), context());
    expect(response.status).toBe(200);
    expect(query.mock.calls[0][1]).toEqual(expect.arrayContaining(['Arepa', 9.5, 'item-a', 'import-a', 'restaurant-a']));
  });

  it('rolls back publication when an approved item is invalid', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ status: 'needs_review' }] }) // lock job
      .mockResolvedValueOnce({ rows: [{ id: 'item-a' }] }) // invalid items
      .mockResolvedValueOnce({ rows: [] }); // ROLLBACK
    const response = await publish(new Request('http://localhost', { method: 'POST', body: JSON.stringify({ mode: 'append' }) }), context());
    expect(response.status).toBe(422);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query.mock.calls[1][1]).toEqual(['import-a', 'restaurant-a']);
    expect(client.query.mock.calls.some((call: unknown[]) => {
      const [sql] = call as [string, ...unknown[]];
      return sql.includes('INSERT INTO menu_items');
    })).toBe(false);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('appends approved items in one transaction and marks the draft published', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    menuImportStorage.mockReturnValue(null);
    client.query
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ status: 'needs_review' }] })
      .mockResolvedValueOnce({ rows: [] }) // validation
      .mockResolvedValueOnce({ rows: [{ id: 'item-a', name: 'Arepa', description: null, price: '9.5', category_name: 'Entradas', image_id: null, storage_path: null, mime_type: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 'category-a' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'menu-item-a' }] })
      .mockResolvedValueOnce({ rows: [] }) // draft item
      .mockResolvedValueOnce({ rows: [] }) // draft categories
      .mockResolvedValueOnce({ rows: [] }) // job
      .mockResolvedValueOnce({ rows: [] }); // COMMIT
    const response = await publish(new Request('http://localhost', { method: 'POST', body: JSON.stringify({ mode: 'append' }) }), context());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expect.objectContaining({ data: { published: 1 }, published: 1, requestId: expect.any(String) }));
    expect(client.query.mock.calls.some((call: unknown[]) => {
      const [sql, params] = call as [string, unknown[]];
      return sql.includes('INSERT INTO menu_items') && params[0] === 'restaurant-a';
    })).toBe(true);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  it('cancels publication requests without opening a database transaction', async () => {
    const response = await publish(new Request('http://localhost', { method: 'POST', body: JSON.stringify({ mode: 'replace' }) }), context());
    expect(response.status).toBe(400);
    expect(getPoolClient).not.toHaveBeenCalled();
  });

  it('rolls back the complete publication when a downstream insert fails', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'needs_review' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'item-a', name: 'Arepa', description: null, price: '9.5', category_name: 'Entradas', image_id: null, storage_path: null, mime_type: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 'category-a' }] })
      .mockRejectedValueOnce(new Error('menu item insert failed'))
      .mockResolvedValueOnce({ rows: [] });

    const response = await publish(new Request('http://localhost', { method: 'POST', body: JSON.stringify({ mode: 'append' }) }), context());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(expect.objectContaining({ error: expect.objectContaining({ code: 'INTERNAL_ERROR' }) }));
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('deletes an unpublished scoped import and performs best-effort cleanup only for owned paths', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'needs_review', source_storage_path: 'restaurants/restaurant-a/pending/menu.pdf' }] })
      .mockResolvedValueOnce({ rows: [{ storage_path: 'restaurants/restaurant-a/assets/item.webp' }, { storage_path: 'restaurants/other/assets/ignored.webp' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const remove = vi.fn().mockResolvedValue({ error: null });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ remove }) } });

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());
    expect(response.status).toBe(200);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('DELETE FROM menu_import_upload_authorizations'))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('DELETE FROM menu_import_jobs'))).toBe(true);
    expect(remove).toHaveBeenCalledWith(['restaurants/restaurant-a/pending/menu.pdf', 'restaurants/restaurant-a/assets/item.webp']);
  });

  it.each([
    ['unauthenticated', new Response(null, { status: 401 })],
    ['mesero', new Response(null, { status: 403 })],
  ])('rejects DELETE for %s before opening a transaction', async (_label, denial) => {
    requireRole.mockResolvedValueOnce(denial);

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());

    expect(response.status).toBe(denial.status);
    expect(getPoolClient).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('accepts a selected-restaurant platform administrator', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    requireRole.mockResolvedValueOnce({ ...staff, userId: 'platform-1', restaurantId: 'restaurant-b', isPlatformAdmin: true });
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'failed', source_storage_path: 'restaurants/restaurant-b/sources/menu.pdf' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    menuImportStorage.mockReturnValue(null);

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE', headers: { 'x-restaurant-id': 'restaurant-b' } }), context());

    expect(response.status).toBe(200);
    expect(client.query.mock.calls[1][1]).toEqual(['import-a', 'restaurant-b']);
  });

  it('rejects a cross-tenant DELETE as not found and leaves storage untouched', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context('other-tenant-import'));

    expect(response.status).toBe(404);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(menuImportStorage).not.toHaveBeenCalled();
  });

  it('makes a repeated delete a safe not-found replay without a second job delete', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'failed', source_storage_path: 'restaurants/restaurant-a/source.pdf' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    menuImportStorage.mockReturnValue(null);

    const first = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());
    const second = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());

    expect(first.status).toBe(200);
    expect(second.status).toBe(404);
    expect(client.query.mock.calls.filter(([sql]) => String(sql).includes('DELETE FROM menu_import_jobs'))).toHaveLength(1);
  });

  it('rolls back deletion when the authoritative job delete fails', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'needs_review', source_storage_path: 'restaurants/restaurant-a/source.pdf' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('constraint failure'))
      .mockResolvedValueOnce({ rows: [] });

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());

    expect(response.status).toBe(500);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith('COMMIT');
    expect(menuImportStorage).not.toHaveBeenCalled();
  });

  it('keeps a committed deletion successful when storage cleanup fails', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'failed', source_storage_path: 'restaurants/restaurant-a/source.pdf' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const remove = vi.fn().mockResolvedValue({ error: new Error('storage unavailable') });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ remove }) } });

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());

    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(remove).toHaveBeenCalledWith(['restaurants/restaurant-a/source.pdf']);
  });

  it('does not clean traversal or cross-tenant storage keys after commit', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'failed', source_storage_path: 'restaurants/restaurant-a/../restaurant-b/source.pdf' }] })
      .mockResolvedValueOnce({ rows: [
        { storage_path: 'restaurants/restaurant-a/assets/ok.webp' },
        { storage_path: 'restaurants/restaurant-a/assets/../../other.webp' },
        { storage_path: 'restaurants/restaurant-b/assets/no.webp' },
      ] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const remove = vi.fn().mockResolvedValue({ error: null });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ remove }) } });

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());

    expect(response.status).toBe(200);
    expect(remove).toHaveBeenCalledWith(['restaurants/restaurant-a/assets/ok.webp']);
  });

  it('keeps deletion successful when storage cleanup throws after commit', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'failed', source_storage_path: 'restaurants/restaurant-a/source.pdf' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const remove = vi.fn().mockRejectedValue(new Error('storage timeout'));
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ remove }) } });

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());

    expect(response.status).toBe(200);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  it('rejects deletion while an import is processing', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'processing', source_storage_path: 'restaurants/restaurant-a/pending/menu.pdf' }] })
      .mockResolvedValueOnce({ rows: [] });
    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());
    expect(response.status).toBe(409);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('DELETE FROM menu_import_jobs'))).toBe(false);
  });

  it('allows deleting a published import without deleting published menu data', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'published', source_storage_path: 'restaurants/restaurant-a/pending/menu.pdf' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    menuImportStorage.mockReturnValue(null);

    const response = await deleteImport(new Request('http://localhost', { method: 'DELETE' }), context());
    expect(response.status).toBe(200);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('DELETE FROM menu_items'))).toBe(false);
  });

  it('replays a pending scoped import through the server dispatcher', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'import-a' }] });
    dispatchMenuImportAnalysis.mockResolvedValueOnce({ accepted: true, claimed: true, importId: 'import-a', analysisExecutionId: 'execution-a', outcome: 'needs_review' });

    const response = await retryImport(new Request('http://localhost', { method: 'POST' }), context());

    expect(response.status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status = 'pending' OR"), ['import-a', 'restaurant-a']);
    expect(dispatchMenuImportAnalysis).toHaveBeenCalledWith('import-a');
    expect(await response.json()).toEqual(expect.objectContaining({ data: { queued: true, id: 'import-a' } }));
  });

  it('does not dispatch an import outside the administrator restaurant', async () => {
    query.mockResolvedValueOnce({ rows: [] });

    const response = await retryImport(new Request('http://localhost', { method: 'POST' }), context());

    expect(response.status).toBe(409);
    expect(dispatchMenuImportAnalysis).not.toHaveBeenCalled();
  });

  it('returns an actionable error when replayed source validation fails', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'import-a' }] });
    dispatchMenuImportAnalysis.mockResolvedValueOnce({ accepted: false, reason: 'invalid_source' });

    const response = await retryImport(new Request('http://localhost', { method: 'POST' }), context());

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(expect.objectContaining({ error: expect.objectContaining({ code: 'IMPORT_UPLOAD_INCOMPLETE' }) }));
  });
});

describe('deployment-safe menu import upload APIs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRole.mockResolvedValue(staff);
  });

  it('keeps public settings valid JSON and reports import readiness without a table id', async () => {
    menuImportStorage.mockReturnValue(null);
    const response = await publicSettings(new Request('http://localhost/api/public/settings', { headers: { 'x-request-id': 'settings-1' } }));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      data: null,
      importReadiness: expect.objectContaining({
        available: false,
        code: 'IMPORT_STORAGE_UNAVAILABLE',
        maxPdfBytes: 20 * 1024 * 1024,
      }),
      requestId: 'settings-1',
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects an invalid upload authorization request with the JSON error envelope', async () => {
    const response = await authorizeUpload(jsonRequest('http://localhost/api/admin/menu-import/upload-authorizations', {
      filename: 'menu.pdf', size: 0, contentType: 'application/pdf',
    }));

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      error: expect.objectContaining({ code: 'IMPORT_UPLOAD_INVALID', requestId: 'request-1' }),
    });
    expect(ensureMenuImportBucket).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('returns a JSON database-unavailable response when the import-list query fails', async () => {
    query.mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));

    const response = await listImports(new Request('http://localhost/api/admin/menu-import', {
      headers: { 'x-request-id': 'list-db-down-1' },
    }));

    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      error: expect.objectContaining({ code: 'IMPORT_DATABASE_UNAVAILABLE', requestId: 'list-db-down-1' }),
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM menu_import_jobs'), ['restaurant-a']);
  });

  it('does not query PostgreSQL when storage credentials or the private bucket are unavailable', async () => {
    ensureMenuImportBucket.mockRejectedValueOnce(new Error('Bucket not found'));

    const response = await authorizeUpload(jsonRequest('http://localhost/api/admin/menu-import/upload-authorizations', {
      filename: 'menu.pdf', size: 100, contentType: 'application/pdf',
    }, 'storage-bucket-1'));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: expect.objectContaining({ code: 'IMPORT_STORAGE_UNAVAILABLE', requestId: 'storage-bucket-1' }),
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('reproduces a missing authorization migration after a successful storage handshake', async () => {
    const createSignedUploadUrl = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://storage.example/upload', token: 'storage-token' }, error: null });
    ensureMenuImportBucket.mockResolvedValue({ storage: { from: vi.fn().mockReturnValue({ createSignedUploadUrl }) } });
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    query.mockRejectedValueOnce(Object.assign(
      new Error('relation "menu_import_upload_authorizations" does not exist'),
      { code: '42P01' },
    ));

    const response = await authorizeUpload(jsonRequest('http://localhost/api/admin/menu-import/upload-authorizations', {
      filename: 'menu.pdf', size: 100, contentType: 'application/pdf',
    }, 'missing-migration-1'));

    // The route has reached the database only after creating the signed storage URL.
    // Production logs therefore distinguish this from a missing key/bucket failure.
    expect(createSignedUploadUrl).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO menu_import_upload_authorizations'), expect.any(Array));
    expect(response.status).toBe(503);
    const payload = await response.json();
    expect(payload).toEqual({
      error: expect.objectContaining({ code: 'IMPORT_DATABASE_UNAVAILABLE', requestId: 'missing-migration-1' }),
    });
    expect(JSON.stringify(payload)).not.toContain('42P01');
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('"databaseCode":"42P01"'));
    errorLog.mockRestore();
  });

  it('authorizes a configured-limit PDF through a small control request', async () => {
    const createSignedUploadUrl = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://storage.example/upload', token: 'storage-token' }, error: null });
    ensureMenuImportBucket.mockResolvedValue({ storage: { from: vi.fn().mockReturnValue({ createSignedUploadUrl }) } });
    query.mockResolvedValue({ rows: [{ expires_at: '2030-01-01T00:00:00.000Z' }] });
    const body = { filename: 'large-menu.pdf', size: 20 * 1024 * 1024, contentType: 'application/pdf' };

    const response = await authorizeUpload(jsonRequest('http://localhost/api/admin/menu-import/upload-authorizations', body));
    const payload = await response.json();

    expect(response.status).toBe(201);
    expect(JSON.stringify(body).length).toBeLessThan(200);
    expect(payload.data.authorization).toEqual(expect.objectContaining({
      uploadUrl: 'https://storage.example/upload', uploadToken: 'storage-token', maxBytes: 20 * 1024 * 1024, contentType: 'application/pdf',
    }));
    expect(createSignedUploadUrl).toHaveBeenCalledWith(expect.stringContaining('restaurants/restaurant-a/pending/'));
    expect(query.mock.calls[0][1]).toEqual(expect.arrayContaining(['restaurant-a', 'admin-1', 'large-menu.pdf', 20 * 1024 * 1024]));
  });

  it('does not finalize a missing or cross-restaurant authorization', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-b', token: 'token-b' }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.objectContaining({ code: 'IMPORT_UPLOAD_INVALID' }) });
    expect(client.query.mock.calls[1][1]).toEqual(['auth-b', 'restaurant-a']);
    expect(menuImportStorage).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('rejects text-only selection when its server rollout flag is disabled', async () => {
    const originalEnabled = process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    try {
      const token = 'token-a';
      const client = { query: vi.fn(), release: vi.fn() };
      getPoolClient.mockResolvedValue(client);
      client.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null }] })
        .mockResolvedValueOnce({ rows: [] });

      const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token, analyzerVersion: 'menu-import-v5-text' }));

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.objectContaining({ code: 'IMPORT_ANALYZER_UNAVAILABLE' }) });
      expect(menuImportStorage).not.toHaveBeenCalled();
      expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO menu_import_jobs'))).toBe(false);
    } finally {
      if (originalEnabled === undefined) delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
      else process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = originalEnabled;
    }
  });

  it('keeps an existing stored text-only analyzer authoritative after rollout is disabled', async () => {
    const originalEnabled = process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
    try {
      const token = 'token-a';
      const existing = { id: 'import-v5', status: 'pending', source_filename: 'menu.pdf', source_size_bytes: 100, analyzer_version: 'menu-import-v5-text', created_at: '2026-01-01T00:00:00.000Z' };
      const client = { query: vi.fn(), release: vi.fn() };
      getPoolClient.mockResolvedValue(client);
      client.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: existing.id }] })
        .mockResolvedValueOnce({ rows: [existing] })
        .mockResolvedValueOnce({ rows: [] });

      const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token, analyzerVersion: 'menu-import-v5-text' }));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { import: existing }, requestId: 'request-1' });
      expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO menu_import_jobs'))).toBe(false);
    } finally {
      if (originalEnabled === undefined) delete process.env.MENU_IMPORT_TEXT_ONLY_ENABLED;
      else process.env.MENU_IMPORT_TEXT_ONLY_ENABLED = originalEnabled;
    }
  });

  it('rejects an expired authorization without creating an import job', async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'auth-a', token_hash: createHash('sha256').update('token-a').digest('hex'), expires_at: '2000-01-01T00:00:00.000Z', import_job_id: null }] })
      .mockResolvedValueOnce({ rows: [] });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token: 'token-a' }));

    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ error: expect.objectContaining({ code: 'IMPORT_UPLOAD_EXPIRED' }) });
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO menu_import_jobs'))).toBe(false);
  });

  it('returns the stable incomplete-upload error when the authorized object is absent', async () => {
    const token = 'token-a';
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null }] })
      .mockResolvedValueOnce({ rows: [] });
    const info = vi.fn().mockResolvedValue({ data: null, error: new Error('not found') });
    const exists = vi.fn().mockResolvedValue({ data: false, error: new Error('not found') });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ info, exists }) } });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: expect.objectContaining({ code: 'IMPORT_UPLOAD_INCOMPLETE' }) });
    expect(exists).toHaveBeenCalledWith('restaurants/restaurant-a/pending/auth-a.pdf');
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO menu_import_jobs'))).toBe(false);
  });

  it('returns the stable incomplete-upload error when object metadata differs from its authorization', async () => {
    const token = 'token-a';
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null }] })
      .mockResolvedValueOnce({ rows: [] });
    const info = vi.fn().mockResolvedValue({ data: { size: 99, contentType: 'application/pdf' }, error: null });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ info }) } });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: expect.objectContaining({ code: 'IMPORT_UPLOAD_INCOMPLETE' }) });
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO menu_import_jobs'))).toBe(false);
  });

  it('normalizes the bigint size returned by Postgres before comparing Storage metadata', async () => {
    const token = 'token-a';
    const record = { id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: '7049549', expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null };
    const importJob = { id: 'import-a', status: 'pending', source_filename: 'menu.pdf', source_size_bytes: 7049549, created_at: '2026-01-01T00:00:00.000Z' };
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [record] })
      .mockResolvedValueOnce({ rows: [importJob] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const info = vi.fn().mockResolvedValue({ data: { size: 7049549, contentType: 'application/pdf' }, error: null });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ info }) } });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { import: importJob }, requestId: 'request-1' });
  });

  it('finalizes a visible object when Storage info metadata is unavailable', async () => {
    const token = 'token-a';
    const record = { id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null };
    const importJob = { id: 'import-a', status: 'pending', source_filename: 'menu.pdf', source_size_bytes: 100, created_at: '2026-01-01T00:00:00.000Z' };
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [record] })
      .mockResolvedValueOnce({ rows: [importJob] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const info = vi.fn().mockResolvedValue({ data: null, error: new Error('metadata unavailable') });
    const exists = vi.fn().mockResolvedValue({ data: true, error: null });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ info, exists }) } });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { import: importJob }, requestId: 'request-1' });
    expect(exists).toHaveBeenCalledWith(record.storage_path);
  });

  it('finalizes when Storage confirms the exact object exists after info is unavailable', async () => {
    const token = 'token-a';
    const record = { id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null };
    const importJob = { id: 'import-a', status: 'pending', source_filename: 'menu.pdf', source_size_bytes: 100, created_at: '2026-01-01T00:00:00.000Z' };
    const client = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [record] })
      .mockResolvedValueOnce({ rows: [importJob] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const info = vi.fn().mockResolvedValue({ data: null, error: new Error('not found') });
    const exists = vi.fn().mockResolvedValue({ data: true, error: null });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ info, exists }) } });

    const response = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { import: importJob }, requestId: 'request-1' });
    expect(info).toHaveBeenCalledWith(record.storage_path);
    expect(exists).toHaveBeenCalledWith(record.storage_path);
  });

  it('creates once and returns the same import when finalization is retried', async () => {
    const token = 'token-a';
    const record = { id: 'auth-a', storage_path: 'restaurants/restaurant-a/pending/auth-a.pdf', source_filename: 'menu.pdf', expected_size_bytes: 100, expires_at: '2030-01-01T00:00:00.000Z', token_hash: createHash('sha256').update(token).digest('hex'), import_job_id: null };
    const importJob = { id: 'import-a', status: 'pending', source_filename: 'menu.pdf', source_size_bytes: 100, created_at: '2026-01-01T00:00:00.000Z' };
    const firstClient = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValueOnce(firstClient);
    firstClient.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [record] })
      .mockResolvedValueOnce({ rows: [importJob] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    menuImportStorage.mockReturnValue({ storage: { from: vi.fn().mockReturnValue({ info: vi.fn().mockResolvedValue({ data: { size: 100, contentType: 'application/pdf' }, error: null }) }) } });

    const initial = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));
    expect(initial.status).toBe(201);
    expect(await initial.json()).toEqual({ data: { import: importJob }, requestId: 'request-1' });

    const retryClient = { query: vi.fn(), release: vi.fn() };
    getPoolClient.mockResolvedValueOnce(retryClient);
    retryClient.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...record, import_job_id: 'import-a' }] })
      .mockResolvedValueOnce({ rows: [importJob] })
      .mockResolvedValueOnce({ rows: [] });
    const retry = await finalizeUpload(jsonRequest('http://localhost/api/admin/menu-import/finalize', { authorizationId: 'auth-a', token }));

    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ data: { import: importJob }, requestId: 'request-1' });
    expect(retryClient.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO menu_import_jobs'))).toBe(false);
  });
});
