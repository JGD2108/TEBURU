import { isAuthorizationFailure, requireRole } from '@/lib/auth';
import { jsonAuthorizationError, jsonError, jsonSuccess } from '@/lib/api-response';
import { getPoolClient, query } from '@/lib/db';
import { logger } from '@/lib/logger';
import { menuImportBucket, menuImportStorage } from '@/lib/menu-import-storage';

const deletableImportStatuses = new Set(['pending', 'needs_review', 'failed', 'published']);
const MAX_AUDIT_FAILURE_LENGTH = 200;

/** Storage paths are opaque object keys, never URL paths. Keep cleanup in the job's tenant subtree. */
function isOwnedImportStoragePath(path: unknown, restaurantId: string): path is string {
  if (typeof path !== 'string' || !path.startsWith(`restaurants/${restaurantId}/`)) return false;
  const segments = path.split('/');
  return segments.length >= 3 && !segments.some((segment) => !segment || segment === '.' || segment === '..');
}

function boundedFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? 'unknown');
  return message.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_AUDIT_FAILURE_LENGTH);
}

export async function GET(request: Request, context: RouteContext<'/api/admin/menu-import/[id]'>) {
  try {
    const staff = await requireRole(request, 'admin');
    if (isAuthorizationFailure(staff)) return jsonAuthorizationError(request, staff.status);
    const { id } = await context.params;
    const imported = await query(`SELECT id, status, source_filename, source_size_bytes, failure_reason, source_sha256, analyzer_version, analysis_execution_id, analysis_attempt_count, analysis_lease_expires_at, created_at, updated_at, published_at FROM menu_import_jobs WHERE id = $1 AND restaurant_id = $2`, [id, staff.restaurantId]);
    if (!imported.rows[0]) return jsonError(request, 'IMPORT_UPLOAD_NOT_FOUND', 'Importación no encontrada.', 404);
    const [categories, items, evidence, images, priceVariants, metadata, lineageEvents] = await Promise.all([
      query(`SELECT * FROM menu_import_draft_categories WHERE import_job_id = $1 AND restaurant_id = $2 ORDER BY sort_order, name`, [id, staff.restaurantId]),
      query(`SELECT * FROM menu_import_draft_items WHERE import_job_id = $1 AND restaurant_id = $2 ORDER BY created_at`, [id, staff.restaurantId]),
      query(`SELECT e.* FROM menu_import_source_evidence e JOIN menu_import_draft_items i ON i.id = e.draft_item_id WHERE e.import_job_id = $1 AND i.restaurant_id = $2`, [id, staff.restaurantId]),
      query(`SELECT * FROM menu_import_image_suggestions WHERE import_job_id = $1 AND restaurant_id = $2`, [id, staff.restaurantId]),
      query(`SELECT v.* FROM menu_import_draft_price_variants v WHERE v.import_job_id = $1 AND v.restaurant_id = $2 ORDER BY v.draft_item_id, v.sort_order`, [id, staff.restaurantId]),
      query(`SELECT * FROM menu_import_document_metadata WHERE import_job_id = $1 AND restaurant_id = $2`, [id, staff.restaurantId]),
      // Safe inspection projection: raw provider payloads and arbitrary diagnostics remain private.
      query(`SELECT analysis_execution_id, event_stage, source_kind, page_number, attempt_id, parent_attempt_id,
        candidate_id, extracted_item_id, section_id, reconciled_section_id, retry_reason, region_id,
        event_data->>'validationStatus' AS validation_status,
        event_data->'validationReasons' AS validation_reasons,
        event_data->'metadata'->>'rawName' AS name,
        raw_payload_hash, raw_payload_expires_at, created_at
        FROM menu_import_analysis_lineage_events
        WHERE import_job_id = $1 AND restaurant_id = $2
        ORDER BY created_at, id`, [id, staff.restaurantId]),
    ]);
    const lineage = await query(`SELECT analysis_execution_id, attempt, status, source_sha256, analyzer_version,
      structure_provider, structure_model, structure_fallback_reason, prompt_version, page_count, provider_call_count,
      retry_count, duration_ms, input_tokens, output_tokens, suspicious_pages, extracted_item_count, review_item_count,
      fallback_reasons, structural_metrics, started_at, completed_at, error_code
      FROM menu_import_analysis_runs WHERE import_job_id = $1 AND restaurant_id = $2 ORDER BY attempt DESC`, [id, staff.restaurantId]);
    // Deliberately return nullable draft fields and raw evidence: review must not
    // manufacture a category, currency, or zero price for an incomplete item.
    const extractionIssues = (lineageEvents.rows ?? [])
      .filter((event) => event.event_stage === 'validation' && event.validation_status === 'invalid')
      .map((event) => ({ id: event.candidate_id, candidate_id: event.candidate_id, name: event.name, source_page: event.page_number, validation_reasons: event.validation_reasons ?? [], retry_reason: event.retry_reason }));
    const draft = { categories: categories.rows, items: items.rows, evidence: evidence.rows, priceVariants: priceVariants.rows, metadata: metadata.rows[0] ?? null, imageSuggestions: images.rows, extraction_issues: extractionIssues };
    return jsonSuccess(request, { import: imported.rows[0], draft, lineage: lineage.rows, lineageEvents: lineageEvents.rows ?? [] }, {}, { import: imported.rows[0], draft, lineage: lineage.rows, lineageEvents: lineageEvents.rows ?? [] });
  } catch (error) { logger.error('menu_import.get_failed', error); return jsonError(request, 'INTERNAL_ERROR', 'No se pudo cargar la importación.', 500); }
}

export async function DELETE(request: Request, context: RouteContext<'/api/admin/menu-import/[id]'>) {
  const staff = await requireRole(request, 'admin');
  if (isAuthorizationFailure(staff)) return jsonAuthorizationError(request, staff.status);
  const { id } = await context.params;
  let paths: string[] = [];
  let client: Awaited<ReturnType<typeof getPoolClient>> | undefined;
  try {
    client = await getPoolClient();
    await client.query('BEGIN');
    const locked = await client.query<{ status: string; source_storage_path: string }>(
      'SELECT status, source_storage_path FROM menu_import_jobs WHERE id = $1 AND restaurant_id = $2 FOR UPDATE', [id, staff.restaurantId]);
    const job = locked.rows[0];
    if (!job) {
      await client.query('ROLLBACK');
      logger.info('menu_import.delete_audit', { importId: id, restaurantId: staff.restaurantId, actorId: staff.userId, outcome: 'not_found' });
      return jsonError(request, 'IMPORT_UPLOAD_NOT_FOUND', 'Importación no encontrada.', 404);
    }
    if (!deletableImportStatuses.has(job.status)) {
      await client.query('ROLLBACK');
      logger.info('menu_import.delete_audit', { importId: id, restaurantId: staff.restaurantId, actorId: staff.userId, outcome: 'protected_status', status: job.status });
      return jsonError(request, 'INVALID_REQUEST', 'La importación no puede eliminarse en su estado actual.', 409);
    }
    const suggestions = await client.query<{ storage_path: string }>(
      'SELECT storage_path FROM menu_import_image_suggestions WHERE import_job_id = $1 AND restaurant_id = $2', [id, staff.restaurantId]);
    paths = [job.source_storage_path, ...suggestions.rows.map(({ storage_path }) => storage_path)]
      .filter((path) => isOwnedImportStoragePath(path, staff.restaurantId));
    await client.query('DELETE FROM menu_import_upload_authorizations WHERE import_job_id = $1 AND restaurant_id = $2', [id, staff.restaurantId]);
    const deleted = await client.query('DELETE FROM menu_import_jobs WHERE id = $1 AND restaurant_id = $2', [id, staff.restaurantId]);
    if (!deleted.rowCount) throw new Error('Menu import disappeared while deleting');
    await client.query('COMMIT');
  } catch (error) {
    try { await client?.query('ROLLBACK'); } catch { /* rollback is best effort after a failed transaction */ }
    logger.warn('menu_import.delete_audit', {
      importId: id, restaurantId: staff.restaurantId, actorId: staff.userId,
      outcome: 'database_failure', failure: boundedFailure(error),
    });
    return jsonError(request, 'INTERNAL_ERROR', 'No se pudo eliminar la importación.', 500);
  } finally { client?.release(); }

  // The committed database deletion is authoritative; private object cleanup is best effort.
  const storage = menuImportStorage();
  if (storage && paths.length) {
    try {
      const removal = await storage.storage.from(menuImportBucket).remove([...new Set(paths)]);
      if (removal.error) throw removal.error;
    } catch (error) {
      logger.warn('menu_import.delete_audit', {
        importId: id, restaurantId: staff.restaurantId, actorId: staff.userId,
        outcome: 'storage_cleanup_failed', pathCount: paths.length, failure: boundedFailure(error),
      });
    }
  }
  logger.info('menu_import.delete_audit', {
    importId: id,
    restaurantId: staff.restaurantId,
    actorId: staff.userId,
    outcome: 'deleted', actorRole: staff.role, isPlatformAdmin: staff.isPlatformAdmin,
    storagePathCount: paths.length,
  });
  return jsonSuccess(request, { deleted: true, id });
}
