# gemini-import-job-lifecycle Specification

## Purpose

This capability gives authorized administrators a safe, explicit way to remove obsolete Gemini menu-import jobs and private analysis artifacts without changing published menus or historical orders.

## Requirements

### Requirement: Authorized administrators can delete a Gemini import job

The system SHALL provide a distinct delete-import action for a Gemini menu-import job. The action MUST be authorized for restaurant administrators and platform administrators operating on the selected restaurant, and MUST be denied to meseros and unauthenticated users.

#### Scenario: Restaurant administrator deletes an eligible job
- **WHEN** a restaurant administrator confirms deletion of a pending, failed, or review import job
- **THEN** the system deletes the job and its dependent analysis data for that restaurant and reports success

#### Scenario: Mesero attempts to delete a job
- **WHEN** a mesero calls the delete-import operation or attempts to use the UI action
- **THEN** the system denies the operation and the delete action is not exposed as an available control

#### Scenario: Platform administrator deletes a job in a selected restaurant
- **WHEN** a platform administrator has selected an active restaurant and confirms deletion
- **THEN** the system applies the same tenant-scoped deletion rules to that restaurant

### Requirement: Job deletion removes private import artifacts but preserves published data

The system SHALL remove the import job's drafts, draft categories and items, source evidence, image suggestions, document metadata, lineage and analysis-run records, upload authorizations, and private source/generated objects associated with the job. The operation MUST NOT delete or modify published menu items, menu categories, orders, or order history.

#### Scenario: Cascading database cleanup succeeds
- **WHEN** an authorized deletion is committed
- **THEN** no dependent database record remains associated with the deleted job

#### Scenario: Storage cleanup is attempted after commit
- **WHEN** the database deletion commits and private source or generated objects exist
- **THEN** the system attempts to remove only validated paths belonging to the restaurant and job, without rolling back the committed database deletion for a storage-only failure

#### Scenario: Published menu remains intact
- **WHEN** an import job has previously produced published menu items and the import record is deleted
- **THEN** those menu items and all historical order data remain available and unchanged

### Requirement: Deletion is guarded against active processing

The system SHALL prevent deletion of a job while it is actively processing unless the implementation first performs an explicit safe cancellation and prevents a worker from continuing to publish or persist results for that job.

#### Scenario: Active job deletion is rejected
- **WHEN** an administrator tries to delete a job whose status is processing
- **THEN** the system returns a conflict and leaves the job and its artifacts unchanged

#### Scenario: Job disappears during deletion
- **WHEN** concurrent activity removes or changes the target before the deletion transaction completes
- **THEN** the system rolls back the transaction and reports a visible failure without deleting unrelated data

### Requirement: Deletion requires explicit confirmation and is auditable

The system SHALL require an explicit confirmation in the administrator UI before deletion and SHALL present a clear warning that the import artifacts cannot be recovered through the application. The system SHALL record sufficient safe audit information to identify the actor, restaurant, job, and outcome without storing source contents or credentials.

#### Scenario: Administrator cancels confirmation
- **WHEN** the administrator dismisses or rejects the confirmation
- **THEN** no delete request is sent and the import remains visible

#### Scenario: Delete request fails
- **WHEN** the deletion API returns an error
- **THEN** the UI preserves the import entry and displays an actionable error state
