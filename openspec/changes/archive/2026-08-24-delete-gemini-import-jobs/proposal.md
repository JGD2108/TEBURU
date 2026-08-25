## Why

Gemini menu-import jobs and their source artifacts can accumulate after an upload is no longer needed. Administrators need a safe, explicit way to remove an import job and its temporary analysis data without deleting the restaurant's published menu or order history.

## What Changes

- Add a separate administrator-only action to delete a Gemini menu-import job/importation.
- Restrict the action to restaurant administrators and platform administrators operating on a selected restaurant; meseros must not be able to use or see it.
- Delete the job's drafts, evidence, lineage, metadata, upload authorizations, and dependent analysis records transactionally.
- Remove the job's private source PDF and generated image objects from storage on a best-effort basis after the database deletion commits.
- Keep published menu items, categories, orders, and order history unchanged.
- Prevent deletion of jobs that are actively processing unless a safe cancellation/lease invalidation rule is implemented.
- Expose the action as a distinct confirmation button in the Gemini import interface.

## Capabilities

### New Capabilities

- `gemini-import-job-lifecycle`: Administrator-controlled deletion and cleanup of Gemini menu-import jobs and their private artifacts.

### Modified Capabilities

<!-- No existing spec requirement is being modified; this introduces a focused lifecycle capability. -->

## Impact

- Affected API: `/api/admin/menu-import/[id]` deletion behavior and authorization.
- Affected UI: `MenuImportPanel` job actions and role-aware visibility.
- Affected persistence: `menu_import_jobs` and dependent draft, evidence, lineage, metadata, upload-authorization, and image-suggestion records.
- Affected storage: private menu-import source and generated-image cleanup.
- Affected tests: route authorization, transaction/cascade cleanup, storage cleanup, job-state guards, and component confirmation behavior.
