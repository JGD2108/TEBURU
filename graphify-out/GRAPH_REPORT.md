# Graph Report - teburuapp  (2026-08-26)

## Corpus Check
- 341 files · ~185,328 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 2583 nodes · 4062 edges · 235 communities (181 shown, 54 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 4 edges (avg confidence: 0.5)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9301d214`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- full-document-evaluation.ts
- Requirements
- dependencies
- compilerOptions
- devDependencies
- What You Must Do When Invoked
- Requirement: Administrators have an operational table board
- schema.sql
- orders
- eslint.config.mjs
- migrate.js
- update_legacy_staff.js
- add_access_code.js
- add_email_staff.js
- add_password_hash.js
- add_waiter_fields.js
- verify-migrations.mjs
- migrate_ingredients.js
- migrate_settings.js
- migrate_staff.js
- reset_mfa.js
- seed_menu.js
- guest_access_tokens
- database.types.ts
- ADDED Requirements
- graphify reference: extra exports and benchmark
- graphify reference: query, path, explain
- Teburu (テーブル) Restaurant OS
- graphify reference: add a URL and watch a folder
- graphify reference: commit hook and native CLAUDE.md integration
- graphify reference: incremental update and cluster-only
- graphify reference: GitHub clone and cross-repo merge
- graphify reference: transcribe video and audio
- Subagents for OpenSpec changes
- extraction-spec.md
- guest-session.ts
- restaurants
- order_items
- worker.ts
- Operación de Teburu
- layout.tsx
- 202608060300_rls_and_browser_lockdown.sql
- restaurant-flow.spec.ts
- ADDED Requirements
- vercel.json
- verify-remote-security.mjs
- openspec-explore/SKILL.md
- live-gemini-evaluation.test.ts
- session_tables
- Requirements
- TableOperationsPanel.tsx
- menu_categories
- menu_items
- order_items
- orders
- tables
- ADDED Requirements
- admin/page.tsx
- Requirements
- MenuImportPanel.tsx
- Decisions
- MODIFIED Requirements
- scripts
- public.menu_import_analysis_lineage_events
- Requirements
- 2026-08-24-menu-import-text-only-production/tasks.md
- Decisions
- package.json
- MODIFIED Requirements
- Decisions
- 2026-08-24-menu-import-v3-visual-architecture/tasks.md
- adapter.ts
- 2026-08-24-menu-import-full-document-evaluation-spike/tasks.md
- provider.ts
- approve-all/route.ts
- isAuthorizationFailure
- Decisions
- getPoolClient
- order_items
- images/route.ts
- 2026-08-24-menu-import-v5-assisted-approval-ui/tasks.md
- verify-menu-import-pgcrypto-migration.mjs
- verify-menu-import-deterministic.mjs
- verify-menu-import-pg-net-migration.mjs
- ADDED Requirements
- ADDED Requirements
- Requirements
- Decisions
- index.ts
- Event-driven menu analysis
- visual-analysis.ts
- PdfAnalysisProvider
- run-menu-import-live-evaluation.mjs
- public.menu_import_analysis_runs
- ADDED Requirements
- menu-import-migration-recovery.md
- Requirement: Table actions are limited by ownership
- Decisions
- types.ts
- ADDED Requirements
- Requirement: Customer waiter call provides confirmation without repetition
- pdfjs-worker.d.ts
- 2026-08-24-menu-import-full-document-evaluation-spike/proposal.md
- 2026-08-17-improve-menu-import-with-gemini/proposal.md
- text-only-evaluation.ts
- 2026-08-24-menu-import-text-only-production/proposal.md
- 2026-08-17-improve-menu-import-with-gemini/tasks.md
- 2026-08-21-menu-import-text-only-evaluation-spike/tasks.md
- 2026-08-24-menu-import-v3-visual-architecture/proposal.md
- GeminiRateScheduler
- 2026-08-24-menu-import-v5-assisted-approval-ui/proposal.md
- 20260820223937_add_visual_menu_import_drafts.sql
- error-context.md
- public.menu_import_draft_items
- public.menu_import_draft_categories
- public.menu_import_source_evidence
- public.menu_import_jobs
- public.menu_import_analysis_runs
- public.menu_import_analysis_runs
- ADDED Requirements
- ADDED Requirements
- ADDED Requirements
- assisted-approval-policy.ts
- Requirement: Advisory V5 decision metadata
- extractTextDocument
- api-client.ts
- run-menu-import-full-pdf-experiment.mjs
- 2026-08-21-menu-import-text-only-evaluation-spike/proposal.md
- Requirement: Waiter receives non-blocking ready-item alerts
- Requirement: Waiter receives non-blocking ready-item alerts
- Requirement: Reservations control scheduled table access
- isLocalDemo
- Requirement: Kitchen receives and reflects order updates promptly
- v5-text.adapter.test.ts
- Requirement: Controlled auxiliary text
- Requirement: Review-aware persistence and UI
- Requirement: Table actions are limited by ownership
- Requirement: Server-generated identity and canonical bounding boxes
- Requirement: Reservations control scheduled table access
- auth.ts
- v5-v4-comparison.ts
- run-menu-import-text-only-evaluation.mjs
- Decisions
- 2026-08-24-delete-gemini-import-jobs/proposal.md
- run-menu-import-v5-text-live.mjs
- Requirement: Canonical visual document extraction
- ADDED Requirements
- Requirement: Centralized generic deduplication policy
- Requirement: Conservative document-level reconciliation
- menu-import-text-fixtures.md
- menu-import-v5-rollout.md
- Requirement: Deterministic and live evaluation separation
- 2026-08-25-fix-waiter-table-assignment-and-salon-view/design.md
- salon/route.ts
- Requirement: Retry outcomes are not automatically accepted
- Requirement: Structured semantic validation states
- Requirement: Targeted and spatially reconciled retries
- Requirement: Text fallback isolation
- Requirement: Versioned analyzer availability
- 2026-08-24-delete-gemini-import-jobs/design.md
- 2026-08-24-delete-gemini-import-jobs/tasks.md
- WaiterPanel.tsx
- validateTextStructure
- Requirement: Kitchen receives and reflects order updates promptly
- Decisions
- Requirement: A table session has one shared payer roulette result
- ADDED Requirements
- Requirement: Table actions are limited by ownership
- KitchenPanel.test.ts
- KitchenPanel.tsx
- add-kitchen-status-board-and-waiter-ready-alerts/proposal.md
- Decisions
- 2026-08-25-fix-order-item-names-and-kitchen-sync/proposal.md
- 2026-08-25-fix-waiter-table-assignment-and-salon-view/proposal.md
- 2026-08-25-fix-order-item-names-and-kitchen-sync/tasks.md
- Decisions
- finalize/route.ts
- fix-reset-reservations-and-order-consistency/design.md
- add-kitchen-status-board-and-waiter-ready-alerts/tasks.md
- Requirement: Administrative order projections are consistent with active tables
- 2026-08-25-fix-waiter-table-assignment-and-salon-view/tasks.md
- 2026-08-25-add-admin-table-operations-and-reservations/tasks.md
- 2026-08-25-add-admin-table-operations-and-reservations/proposal.md
- WaiterPanel.test.ts
- fix-reset-reservations-and-order-consistency/proposal.md
- WaiterPanel.ready-alerts.test.ts
- supabase-realtime-security.test.ts
- fix-reset-reservations-and-order-consistency/tasks.md
- persistDraft
- table-operations.ts
- Requirement: Waiters can see the complete restaurant floor
- provider.test.ts
- fix-table-session-code-and-forced-close/design.md
- db.ts
- 2026-08-26-improve-mobile-customer-ordering-and-attention/design.md
- add-session-code-visibility-and-payer-roulette/proposal.md
- 2026-08-26-improve-mobile-customer-ordering-and-attention/proposal.md
- v5-worker.test.ts
- update/route.ts
- Requirement: Lineage retention policy
- metrics.ts
- pdfjs-dist
- fix-table-session-code-and-forced-close/proposal.md
- sessions
- Requirement: Customers identify themselves before joining a table session
- worker.test.ts
- fix-table-session-code-and-forced-close/tasks.md
- 2026-08-26-improve-mobile-customer-ordering-and-attention/tasks.md
- scan/route.test.ts
- TableOperationsPanel.test.ts
- jspdf
- add-session-code-visibility-and-payer-roulette/tasks.md
- Requirement: Durable extraction lineage
- Requirement: Independent item and price contract
- page.test.ts

## God Nodes (most connected - your core abstractions)
1. `isAuthorizationFailure()` - 105 edges
2. `requireRole()` - 95 edges
3. `query()` - 74 edges
4. `getPoolClient()` - 64 edges
5. `analyzeV5Text()` - 32 edges
6. `jsonSuccess()` - 30 edges
7. `jsonError()` - 29 edges
8. `staffFetch()` - 25 edges
9. `jsonAuthorizationError()` - 22 edges
10. `createGeminiVisualStructurer()` - 22 edges

## Surprising Connections (you probably didn't know these)
- `TablesManagerPanel()` --references--> `jspdf`  [EXTRACTED]
  src/components/admin/TablesManagerPanel.tsx → package.json
- `GET()` --calls--> `query()`  [EXTRACTED]
  src/app/api/health/route.ts → src/lib/db.ts
- `GET()` --calls--> `query()`  [EXTRACTED]
  src/app/api/public/catalog/route.ts → src/lib/db.ts
- `AdminLogin()` --calls--> `isLocalDemo()`  [EXTRACTED]
  src/app/admin/login/page.tsx → src/lib/demo.ts
- `AdminDashboard()` --calls--> `isLocalDemo()`  [EXTRACTED]
  src/app/admin/page.tsx → src/lib/demo.ts

## Import Cycles
- None detected.

## Communities (235 total, 54 thin omitted)

### Community 0 - "full-document-evaluation.ts"
Cohesion: 0.09
Nodes (33): baseReport(), buildFullDocumentRequest(), classifyFullDocument(), countFullDocumentPdfPages(), emptyMetrics(), errorClass(), EvaluationClassification, executeFullDocumentEvaluation() (+25 more)

### Community 1 - "Requirements"
Cohesion: 0.07
Nodes (27): menu-import-full-document-evaluation Specification, Purpose, Requirement: Canonical document decoding and server identity, Requirement: Deterministic and opt-in live verification, Requirement: Ephemeral evaluation report and lineage, Requirement: Evaluation-only fixture assessment and classification, Requirement: Isolated native-PDF full-document evaluation, Requirement: One-request hard invariant (+19 more)

### Community 2 - "dependencies"
Cohesion: 0.10
Nodes (21): html2canvas, lucide-react, @napi-rs/canvas, next, dependencies, html2canvas, lucide-react, @napi-rs/canvas (+13 more)

### Community 3 - "compilerOptions"
Cohesion: 0.07
Nodes (28): dom, dom.iterable, esnext, .next/dev/types/**/*.ts, next-env.d.ts, .next/types/**/*.ts, node_modules, supabase/functions (+20 more)

### Community 4 - "devDependencies"
Cohesion: 0.11
Nodes (19): eslint, eslint-config-next, devDependencies, eslint, eslint-config-next, @playwright/test, @types/node, @types/pg (+11 more)

### Community 5 - "What You Must Do When Invoked"
Cohesion: 0.08
Nodes (24): For /graphify add and --watch, For /graphify query, For the commit hook and native CLAUDE.md integration, For --update and --cluster-only, /graphify, Honesty Rules, Interpreter guard for subcommands, Part A - Structural extraction for code files (+16 more)

### Community 6 - "Requirement: Administrators have an operational table board"
Cohesion: 0.07
Nodes (27): MODIFIED Requirements, Requirement: Administrators have an operational table board, Requirement: Normal and forced closure preserve order accountability, Requirement: Table operations are auditable and notify responsibility changes, Requirement: Table sessions open through QR or staff action, Scenario: Administrative floor does not request waiter notifications, Scenario: Administrator filters the floor by operational state, Scenario: Administrator force-closes item by item (+19 more)

### Community 7 - "schema.sql"
Cohesion: 0.50
Nodes (7): menu_categories, menu_items, order_items, orders, session_users, sessions, tables

### Community 10 - "migrate.js"
Cohesion: 0.40
Nodes (3): { Client }, fs, path

### Community 16 - "verify-migrations.mjs"
Cohesion: 0.50
Nodes (3): client, migrationsDir, root

### Community 22 - "guest_access_tokens"
Cohesion: 0.50
Nodes (3): guest_access_tokens, session_users, sessions

### Community 23 - "database.types.ts"
Cohesion: 0.22
Nodes (8): BillSplit, BillSplitParticipant, BillSplitStatus, Database, Json, Restaurant, RestaurantMembership, RestaurantStatus

### Community 25 - "ADDED Requirements"
Cohesion: 0.07
Nodes (26): ADDED Requirements, Purpose, Requirement: Canonical document decoding and server identity, Requirement: Deterministic and opt-in live verification, Requirement: Ephemeral evaluation report and lineage, Requirement: Evaluation-only fixture assessment and classification, Requirement: Isolated native-PDF full-document evaluation, Requirement: One-request hard invariant (+18 more)

### Community 26 - "graphify reference: extra exports and benchmark"
Cohesion: 0.22
Nodes (8): graphify reference: extra exports and benchmark, Step 6b - Wiki (only if --wiki flag), Step 7 - Neo4j export (only if --neo4j or --neo4j-push flag), Step 7a - FalkorDB export (only if --falkordb or --falkordb-push flag), Step 7b - SVG export (only if --svg flag), Step 7c - GraphML export (only if --graphml flag), Step 7d - MCP server (only if --mcp flag), Step 8 - Token reduction benchmark (only if total_words > 5000)

### Community 27 - "graphify reference: query, path, explain"
Cohesion: 0.33
Nodes (5): For /graphify explain, For /graphify path, graphify reference: query, path, explain, Step 0 — Constrained query expansion (REQUIRED before traversal), Step 1 — Traversal

### Community 28 - "Teburu (テーブル) Restaurant OS"
Cohesion: 0.33
Nodes (5): Ejecución en Desarrollo, Funcionalidades, Recorrido visual local (sin Vercel ni Supabase), Requisitos de Configuración, Teburu (テーブル) Restaurant OS

### Community 29 - "graphify reference: add a URL and watch a folder"
Cohesion: 0.50
Nodes (3): For /graphify add, For --watch, graphify reference: add a URL and watch a folder

### Community 30 - "graphify reference: commit hook and native CLAUDE.md integration"
Cohesion: 0.50
Nodes (3): For git commit hook, For native CLAUDE.md integration, graphify reference: commit hook and native CLAUDE.md integration

### Community 31 - "graphify reference: incremental update and cluster-only"
Cohesion: 0.50
Nodes (3): For --cluster-only, For --update (incremental re-extraction), graphify reference: incremental update and cluster-only

### Community 34 - "Subagents for OpenSpec changes"
Cohesion: 0.29
Nodes (6): Available subagents, graphify, Subagents for OpenSpec changes, This is NOT the Next.js you know, Using subagents with `openspec apply`, When to spawn each subagent

### Community 37 - "guest-session.ts"
Cohesion: 0.09
Nodes (31): POST(), { getPoolClient, requireGuestSession, client }, POST(), { query, requireGuestSession }, GET(), GET(), POST(), fingerprint() (+23 more)

### Community 39 - "restaurants"
Cohesion: 0.06
Nodes (49): snapshot_order_item_stations, menu_categories, menu_items, order_items, orders, restaurant_settings, session_users, sessions (+41 more)

### Community 41 - "worker.ts"
Cohesion: 0.11
Nodes (25): MENU_IMPORT_ANALYZER_V5, V5TextFailureResult, analysisMetrics(), AnalysisResultWithStructureLineage, ANALYZER_VERSION, analyzeVisualPdf(), CategoryProjectionMetrics, claimNextExecution() (+17 more)

### Community 42 - "Operación de Teburu"
Cohesion: 0.29
Nodes (6): Ambientes, Backup y restauración, Despliegue y rollback, Operación de Teburu, Respuesta a fallos, Salud, logs y alertas

### Community 46 - "ADDED Requirements"
Cohesion: 0.08
Nodes (24): ADDED Requirements, Purpose, Requirement: Explicit text-provider failure handling, Requirement: Native-text preflight and one-request extraction, Requirement: Review-aware text-only persistence, Requirement: Safe text-only lineage and metrics, Requirement: Selectable text-only production analyzer, Requirement: Text-only canonical structure and validation (+16 more)

### Community 52 - "openspec-explore/SKILL.md"
Cohesion: 0.18
Nodes (10): Check for context, Ending Discovery, Guardrails, Handling Different Entry Points, OpenSpec Awareness, The Stance, What You Don't Have To Do, What You Might Do (+2 more)

### Community 53 - "live-gemini-evaluation.test.ts"
Cohesion: 0.13
Nodes (15): createGeminiRateScheduler(), GeminiRateSchedulerOptions, QueueEntry, LiveEvaluationCheckpoint, liveEvaluationCheckpointKey(), readLiveEvaluationCheckpoints(), writeLiveEvaluationCheckpoint(), hasGemini (+7 more)

### Community 54 - "session_tables"
Cohesion: 0.50
Nodes (3): session_tables, sessions, tables

### Community 56 - "Requirements"
Cohesion: 0.08
Nodes (24): menu-import-v5-assisted-approval-ui Specification, Purpose, Requirement: Advisory model decision with server authority, Requirement: Category-grouped draft view and All filter, Requirement: Explicit publication and immediate refresh, Requirement: Safe audit and compatibility, Requirement: Server-derived bulk-approval eligibility, Requirement: Transactional approve-all action (+16 more)

### Community 57 - "TableOperationsPanel.tsx"
Cohesion: 0.13
Nodes (17): AuditEvent, emptyReservation, errorMessage(), formatWhen(), inputStyle, LegacyOverviewPayload, Notice, Operation (+9 more)

### Community 63 - "ADDED Requirements"
Cohesion: 0.08
Nodes (23): ADDED Requirements, Purpose, Requirement: Advisory model decision with server authority, Requirement: Category-grouped draft view and All filter, Requirement: Explicit publication and immediate refresh, Requirement: Safe audit and compatibility, Requirement: Server-derived bulk-approval eligibility, Requirement: Transactional approve-all action (+15 more)

### Community 64 - "admin/page.tsx"
Cohesion: 0.22
Nodes (11): HistoryPanel(), formatMenuPrice(), MenuPanel(), Metrics, OverviewPanel(), SettingsPanel(), StaffPanel(), TablesManagerPanel() (+3 more)

### Community 70 - "Requirements"
Cohesion: 0.06
Nodes (32): menu-import-text-only-evaluation Specification, Purpose, Requirement: Adjacent-only category continuity, Requirement: Deterministic and opt-in live verification, Requirement: Ephemeral evaluation report and fixture assessment, Requirement: Geometry-independent text-semantic validation, Requirement: Isolated native-text document evaluation, Requirement: One-request hard invariant (+24 more)

### Community 71 - "MenuImportPanel.tsx"
Cohesion: 0.06
Nodes (55): CategoryGroup, explicitStatus(), ExtractionIssue, ExtractionStatus, groupProjectedItems(), issueLabel(), issueReasons(), isTextOnlyV5Analyzer() (+47 more)

### Community 72 - "Decisions"
Cohesion: 0.11
Nodes (18): 10. Persistence and storage strategy, 11. Compatibility and versioning, 12. Architecture diagrams, 1. Two-stage rollout: lineage before behavior, 2. Image-only primary Gemini contract with controlled text, 3. Server-generated IDs and one canonical bbox system, 4. Structured validation as a gate, not a boolean, 5. Explicit call budgets and reason-specific retries (+10 more)

### Community 73 - "MODIFIED Requirements"
Cohesion: 0.11
Nodes (17): MODIFIED Requirements, Requirement: Provider lineage, Requirement: Safe fallback and bounded provider use, Requirement: Structured and validated menu output, Requirement: Text-only Gemini structuring, Scenario: Gemini is not configured, Scenario: Gemini request fails, Scenario: Gemini returns valid menu entries (+9 more)

### Community 74 - "scripts"
Cohesion: 0.12
Nodes (17): scripts, build, dev, lint, start, test, test:e2e, test:integration (+9 more)

### Community 75 - "public.menu_import_analysis_lineage_events"
Cohesion: 0.50
Nodes (3): public.menu_import_analysis_lineage_events, public.menu_import_analysis_runs, public.menu_import_jobs

### Community 76 - "Requirements"
Cohesion: 0.11
Nodes (17): gemini-import-job-lifecycle Specification, Purpose, Requirement: Authorized administrators can delete a Gemini import job, Requirement: Deletion is guarded against active processing, Requirement: Deletion requires explicit confirmation and is auditable, Requirement: Job deletion removes private import artifacts but preserves published data, Requirements, Scenario: Active job deletion is rejected (+9 more)

### Community 77 - "2026-08-24-menu-import-text-only-production/tasks.md"
Cohesion: 0.12
Nodes (15): 10. Deterministic integration tests, 11. Subarashii regression fixture, 12. Generic fixture suite, 13. Production-equivalent live evaluation, 14. Controlled rollout comparison, 15. Final verification, 1. Production analyzer contract, 2. Reusable native-text primitives (+7 more)

### Community 78 - "Decisions"
Cohesion: 0.13
Nodes (14): 1. Versioned opt-in analyzer: `menu-import-v5-text`, 2. Dedicated V5 production adapter over shared text-only primitives, 3. One automatic provider request per V5 job, 4. Separate V5 server configuration, 5. Structure and semantic gates precede persistence, 6. Native-text lineage without image lineage, 7. Existing UI with text-specific review affordances, 8. Fixture ladder before wider rollout (+6 more)

### Community 79 - "package.json"
Cohesion: 0.50
Nodes (3): name, private, version

### Community 80 - "MODIFIED Requirements"
Cohesion: 0.13
Nodes (14): MODIFIED Requirements, Requirement: Provider lineage, Requirement: Safe fallback and bounded provider use, Requirement: Structured and validated menu output, Requirement: Text-only Gemini structuring, Scenario: Gemini response fails validation, Scenario: Gemini unavailable, Scenario: Local fallback is used (+6 more)

### Community 81 - "Decisions"
Cohesion: 0.14
Nodes (13): 1. Dedicated evaluation boundary, 2. A consumable request-budget guard, 3. Preflight treats the payload as an artifact, 4. V4-compatible schema projection, 5. Structural result precedes semantic result, 6. Ephemeral, safe evaluation lineage, 7. Classification is evidence, not rollout control, Context (+5 more)

### Community 82 - "2026-08-24-menu-import-v3-visual-architecture/tasks.md"
Cohesion: 0.15
Nodes (12): 1. Contracts and compatibility baseline, 2. Stage 1 — lineage and observability foundation, 3. Visual-first page extraction, 4. Semantic validation and persistence gates, 5. Targeted page and regional retries, 6. Fallback isolation and document reconciliation, 7. Persistence, APIs, and review UI, 8. Regression fixtures and quality metrics (+4 more)

### Community 83 - "adapter.ts"
Cohesion: 0.09
Nodes (38): MENU_IMPORT_ANALYZER_V3, MENU_IMPORT_ANALYZER_V4, contentHash(), createMenuImportIdFactory(), safeLineageProjection(), sanitizeLineageEvent(), TEXT_ONLY_ASSISTED_APPROVAL_PROMPT_VERSION, TEXT_ONLY_ASSISTED_APPROVAL_SCHEMA_VERSION (+30 more)

### Community 84 - "2026-08-24-menu-import-full-document-evaluation-spike/tasks.md"
Cohesion: 0.17
Nodes (11): 10. Opt-in runner and live execution, 11. Verification and handoff, 1. Evaluation contract and compatible types, 2. Deterministic preflight and payload integrity, 3. One-request budget guard, 4. Native PDF request builder, 5. Structural document validation, 6. Canonical decode, server IDs, and semantic validation (+3 more)

### Community 85 - "provider.ts"
Cohesion: 0.08
Nodes (37): BOX_SCHEMA, CanvasModule, confidence(), CONFIDENCE_VALUES, cropVisualPage(), decodedPrice(), decodeGeminiVisualDocument(), extractEmbeddedImages() (+29 more)

### Community 86 - "approve-all/route.ts"
Cohesion: 0.12
Nodes (24): ApproveAllContext, DraftRow, DraftVersionMap, draftVersions(), GET(), hasValidationReasons(), ImportRow, object() (+16 more)

### Community 87 - "isAuthorizationFailure"
Cohesion: 0.14
Nodes (32): POST(), { requireRole, query }, DELETE(), GET(), POST(), GET(), PATCH(), DELETE() (+24 more)

### Community 88 - "Decisions"
Cohesion: 0.17
Nodes (11): 1. Recommendation is evidence, not authority, 2. Versioned server eligibility policy, 3. Atomic bulk endpoint, 4. Approval and publication remain separate, 5. Category-first V5 operator UI, 6. Reuse existing storage before schema changes, Context, Decisions (+3 more)

### Community 89 - "getPoolClient"
Cohesion: 0.10
Nodes (18): GET(), GET(), BulkItem, POST(), { getPoolClient, requireRole, client }, transitions, POST(), POST() (+10 more)

### Community 91 - "images/route.ts"
Cohesion: 0.38
Nodes (4): extensions, POST(), storageAdmin(), { requireRole, createClient, getBucket, createBucket, updateBucket, upload, getPublicUrl }

### Community 92 - "2026-08-24-menu-import-v5-assisted-approval-ui/tasks.md"
Cohesion: 0.22
Nodes (8): 1. Existing-contract inspection, 2. Advisory provider contract, 3. Authoritative validation and eligibility, 4. Durable persistence and compatibility, 5. Transactional bulk approval API, 6. V5-focused import and category UI, 7. Cross-cutting safety and regression, 8. Controlled platform rollout

### Community 93 - "verify-menu-import-pgcrypto-migration.mjs"
Cohesion: 0.20
Nodes (7): applyAndAssertBackfill(), assertFailureRollsBack(), client, migrationsDir, placePgcryptoIn(), root, sha256()

### Community 95 - "verify-menu-import-pg-net-migration.mjs"
Cohesion: 0.40
Nodes (4): disabledAt, enabledAt, required, root

### Community 96 - "ADDED Requirements"
Cohesion: 0.11
Nodes (17): ADDED Requirements, Purpose, Requirement: Provider lineage, Requirement: Safe fallback and bounded provider use, Requirement: Server-only credentials and text privacy, Requirement: Structured and validated menu output, Requirement: Text-only Gemini structuring, Scenario: Browser accesses the admin import UI (+9 more)

### Community 97 - "ADDED Requirements"
Cohesion: 0.07
Nodes (29): ADDED Requirements, Purpose, Requirement: Administrators have an operational table board, Requirement: Authorized administrators manage table responsibility, Requirement: Normal and forced closure preserve order accountability, Requirement: Reservations control scheduled table access, Requirement: Table operations are auditable and notify responsibility changes, Requirement: Table sessions open through QR or staff action (+21 more)

### Community 98 - "Requirements"
Cohesion: 0.09
Nodes (21): Provider lineage, Purpose, Requirement: Advisory V5 decision metadata, Requirements, Safe fallback and bounded provider use, Scenario: Advisory metadata conflicts with validation, Scenario: Advisory metadata is malformed, Scenario: Browser accesses the admin import UI (+13 more)

### Community 99 - "Decisions"
Cohesion: 0.18
Nodes (10): Context, Decisions, Goals / Non-Goals, Keep local parsing as the first safety net, Migration Plan, Record lineage without changing publication semantics, Risks / Trade-offs, Treat configuration and quota as operational concerns (+2 more)

### Community 101 - "Event-driven menu analysis"
Cohesion: 0.50
Nodes (3): Event-driven menu analysis, Visual architecture rollout and provider boundary, Visual Gemini extraction and operational controls

### Community 102 - "visual-analysis.ts"
Cohesion: 0.09
Nodes (34): ObservedPrice, PixelBBox, ValidationSignal, applyValidation(), bboxIoU(), bboxOverlap(), clipNormalizedBox(), DeduplicationPolicy (+26 more)

### Community 104 - "run-menu-import-live-evaluation.mjs"
Cohesion: 0.25
Nodes (5): args, childEnv, fixture, loaded, pages

### Community 106 - "ADDED Requirements"
Cohesion: 0.06
Nodes (31): ADDED Requirements, Purpose, Requirement: Adjacent-only category continuity, Requirement: Deterministic and opt-in live verification, Requirement: Ephemeral evaluation report and fixture assessment, Requirement: Geometry-independent text-semantic validation, Requirement: Isolated native-text document evaluation, Requirement: One-request hard invariant (+23 more)

### Community 108 - "Requirement: Table actions are limited by ownership"
Cohesion: 0.07
Nodes (26): Purpose, Requirement: Occupied table assignment keeps session ownership consistent, Requirement: Table actions are limited by ownership, Requirement: Waiters can see the complete restaurant floor, Requirement: Waiters can self-assign unowned tables, Requirements, Scenario: Administrator acknowledges a restaurant call, Scenario: Administrator reassigns an occupied session (+18 more)

### Community 109 - "Decisions"
Cohesion: 0.14
Nodes (13): 1. Dedicated text-only evaluator boundary, 2. TextDocument preserves extraction evidence, not inferred layout, 3. Text-only transport DTO, canonical domain adapter, 4. One consumable request budget, 5. Structure before semantics and reconciliation, 6. Conservative uncertainty policy, 7. Evaluation-only scoring, Context (+5 more)

### Community 110 - "types.ts"
Cohesion: 0.07
Nodes (31): MenuImportIdFactory, AnalysisAttemptId, AnalysisResult, AnalysisRunId, AuxiliaryTextEvidence, Confidence, DocumentMetadata, ExtractedImage (+23 more)

### Community 112 - "ADDED Requirements"
Cohesion: 0.25
Nodes (7): ADDED Requirements, Purpose, Requirement: Bounded and observable call budgets, Requirement: Provenance survives normalization and persistence, Scenario: Provider transient failure, Scenario: Review of a rejected or ambiguous item, Scenario: Semantic budget is exhausted

### Community 113 - "Requirement: Customer waiter call provides confirmation without repetition"
Cohesion: 0.13
Nodes (14): mobile-customer-ordering-experience Specification, Purpose, Requirement: Customer order journey preserves dish context, Requirement: Customer waiter call provides confirmation without repetition, Requirement: Mobile catalog presents complete dish information, Requirements, Scenario: Customer attempts a repeated call during cooldown, Scenario: Customer opens a dish detail (+6 more)

### Community 117 - "2026-08-24-menu-import-full-document-evaluation-spike/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 118 - "2026-08-17-improve-menu-import-with-gemini/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 119 - "text-only-evaluation.ts"
Cohesion: 0.05
Nodes (55): adaptTextMenuDocument(), applyTextValidation(), assistedApprovalItemSchema, assistedApprovalPageSchema, assistedApprovalSectionSchema, associationSchema, baseReport(), baseStructural() (+47 more)

### Community 120 - "2026-08-24-menu-import-text-only-production/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 121 - "2026-08-17-improve-menu-import-with-gemini/tasks.md"
Cohesion: 0.40
Nodes (4): 1. Configuration and provider boundary, 2. Validation and fallback, 3. Lineage and persistence, 4. Verification and rollout

### Community 122 - "2026-08-21-menu-import-text-only-evaluation-spike/tasks.md"
Cohesion: 0.17
Nodes (11): 10. Opt-in live evaluation and handoff, 11. Verification and isolation proof, 1. Evaluation contracts and isolation, 2. Native TextDocument extraction, 3. Text serialization and request contract, 4. One-request execution boundary, 5. Transport decode and canonical adaptation, 6. Structural and continuity validation (+3 more)

### Community 123 - "2026-08-24-menu-import-v3-visual-architecture/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 125 - "GeminiRateScheduler"
Cohesion: 0.22
Nodes (5): GeminiRateScheduler, callGemini(), configuredOcr(), GeminiCallResult, sha256Text()

### Community 126 - "2026-08-24-menu-import-v5-assisted-approval-ui/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 127 - "20260820223937_add_visual_menu_import_drafts.sql"
Cohesion: 0.40
Nodes (4): public.menu_import_document_metadata, public.menu_import_draft_price_variants, public.menu_import_draft_items, public.menu_import_jobs

### Community 128 - "error-context.md"
Cohesion: 0.40
Nodes (4): Error details, Instructions, Test info, Test source

### Community 135 - "ADDED Requirements"
Cohesion: 0.12
Nodes (16): ADDED Requirements, Purpose, Requirement: Authorized administrators can delete a Gemini import job, Requirement: Deletion is guarded against active processing, Requirement: Deletion requires explicit confirmation and is auditable, Requirement: Job deletion removes private import artifacts but preserves published data, Scenario: Active job deletion is rejected, Scenario: Administrator cancels confirmation (+8 more)

### Community 136 - "ADDED Requirements"
Cohesion: 0.11
Nodes (18): ADDED Requirements, Purpose, Requirement: Occupied table assignment keeps session ownership consistent, Requirement: Table actions are limited by ownership, Requirement: Waiters can see the complete restaurant floor, Requirement: Waiters can self-assign unowned tables, Scenario: Assignment does not split grouped tables, Scenario: Repeated self-assignment is idempotent (+10 more)

### Community 137 - "ADDED Requirements"
Cohesion: 0.14
Nodes (13): ADDED Requirements, Purpose, Requirement: Customer order journey preserves dish context, Requirement: Customer waiter call provides confirmation without repetition, Requirement: Mobile catalog presents complete dish information, Scenario: Customer attempts a repeated call during cooldown, Scenario: Customer opens a dish detail, Scenario: Customer reviews account details (+5 more)

### Community 138 - "assisted-approval-policy.ts"
Cohesion: 0.13
Nodes (21): activeAssistedApprovalPolicy(), ASSISTED_APPROVAL_BLOCKING_REASONS, ASSISTED_APPROVAL_POLICY_VERSION, AssistedApprovalBlockingReason, AssistedApprovalEligibility, AssistedApprovalEligibilityInput, AssistedApprovalPolicy, configuredThreshold() (+13 more)

### Community 139 - "Requirement: Advisory V5 decision metadata"
Cohesion: 0.33
Nodes (5): ADDED Requirements, Requirement: Advisory V5 decision metadata, Scenario: Advisory metadata conflicts with validation, Scenario: Advisory metadata is malformed, Scenario: Valid advisory metadata is decoded

### Community 140 - "extractTextDocument"
Cohesion: 0.14
Nodes (12): extractTextDocument(), loadTextOnlyPdfJs(), MAX_GENERATE_CONTENT_REQUESTS, pageEvaluationReport(), preflightTextDocument(), readTextOnlyPdf(), TextCanonicalDocument, TARGET_PAGES (+4 more)

### Community 141 - "api-client.ts"
Cohesion: 0.18
Nodes (12): accessDestination(), AdminLogin(), AuthStep, staffJson(), ApiClientError, ApiErrorBody, isJsonResponse(), readApiResponse() (+4 more)

### Community 143 - "2026-08-21-menu-import-text-only-evaluation-spike/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 144 - "Requirement: Waiter receives non-blocking ready-item alerts"
Cohesion: 0.13
Nodes (14): Purpose, Requirement: Kitchen displays an organized item status board, Requirement: Ready alerts are scoped to responsible waiters, Requirement: Waiter receives non-blocking ready-item alerts, Requirements, Scenario: Alert follows the current responsible waiter, Scenario: Alert remains pending while waiter continues working, Scenario: Kitchen advances one item independently (+6 more)

### Community 145 - "Requirement: Waiter receives non-blocking ready-item alerts"
Cohesion: 0.13
Nodes (14): ADDED Requirements, Purpose, Requirement: Kitchen displays an organized item status board, Requirement: Ready alerts are scoped to responsible waiters, Requirement: Waiter receives non-blocking ready-item alerts, Scenario: Alert follows the current responsible waiter, Scenario: Alert remains pending while waiter continues working, Scenario: Kitchen advances one item independently (+6 more)

### Community 146 - "Requirement: Reservations control scheduled table access"
Cohesion: 0.05
Nodes (43): Purpose, Requirement: Administrators have an operational table board, Requirement: Authorized administrators manage table responsibility, Requirement: Normal and forced closure preserve order accountability, Requirement: Reservations control scheduled table access, Requirement: Table operations are auditable and notify responsibility changes, Requirement: Table sessions open through QR or staff action, Requirements (+35 more)

### Community 147 - "isLocalDemo"
Cohesion: 0.14
Nodes (19): AdminDashboard(), emptyForm, PlatformPage(), Restaurant, CartItem, TableMenu(), TableLogin(), DemoBar() (+11 more)

### Community 148 - "Requirement: Kitchen receives and reflects order updates promptly"
Cohesion: 0.11
Nodes (18): order-item-display-and-kitchen-sync Specification, Purpose, Requirement: All order-facing views display complete dish information, Requirement: Kitchen receives and reflects order updates promptly, Requirement: Order and kitchen data remain tenant-safe, Requirement: Order items preserve the ordered dish name, Requirements, Scenario: Historical order remains readable after menu changes (+10 more)

### Community 149 - "v5-text.adapter.test.ts"
Cohesion: 0.14
Nodes (10): serializeTextDocument(), TextDocument, serializeV5NativeText(), providerDecision(), transportDocument(), V5_TEXT_API_VERSION, V5_TEXT_DEFAULT_MODEL, V5_TEXT_MAX_OUTPUT_TOKENS (+2 more)

### Community 150 - "Requirement: Controlled auxiliary text"
Cohesion: 0.50
Nodes (4): Requirement: Controlled auxiliary text, Scenario: Primary extraction with available OCR, Scenario: Text-assisted targeted retry, Scenario: Text evidence is needed

### Community 151 - "Requirement: Review-aware persistence and UI"
Cohesion: 0.50
Nodes (4): Requirement: Review-aware persistence and UI, Scenario: Fragment presentation, Scenario: Human correction of review candidate, Scenario: Normal draft persistence

### Community 152 - "Requirement: Table actions are limited by ownership"
Cohesion: 0.10
Nodes (19): MODIFIED Requirements, Requirement: Occupied table assignment keeps session ownership consistent, Requirement: Table actions are limited by ownership, Requirement: Waiters can self-assign unowned tables, Scenario: Administrator reassigns an occupied session, Scenario: Assignment does not split grouped tables, Scenario: Repeated self-assignment is idempotent, Scenario: Self-assignment transfers an occupied session (+11 more)

### Community 153 - "Requirement: Server-generated identity and canonical bounding boxes"
Cohesion: 0.50
Nodes (4): Requirement: Server-generated identity and canonical bounding boxes, Scenario: Model repeats or changes an ID, Scenario: Provider bbox uses another coordinate system, Scenario: Regional bbox conversion

### Community 154 - "Requirement: Reservations control scheduled table access"
Cohesion: 0.08
Nodes (23): MODIFIED Requirements, Requirement: Administrators have an operational table board, Requirement: Reservations control scheduled table access, Scenario: Administrator creates an identifiable reservation, Scenario: Administrator filters the floor by operational state, Scenario: Administrator performs bulk table actions, Scenario: Administrator starts a new reservation, Scenario: Create a reservation for grouped tables (+15 more)

### Community 155 - "auth.ts"
Cohesion: 0.10
Nodes (22): AccessRow, GET(), { requireAuthenticatedUser, query, logger }, POST(), { requirePlatformRestaurantScope, getPoolClient }, PATCH(), authAdmin(), GET() (+14 more)

### Community 156 - "v5-v4-comparison.ts"
Cohesion: 0.50
Nodes (3): AnalyzerComparison, AnalyzerEvidence, compareV5WithV4()

### Community 158 - "Decisions"
Cohesion: 0.18
Nodes (10): 1. El tablero conserva el modelo por plato, 2. La alerta será interna y no bloqueante, 3. Dedupe por línea de pedido y transición a listo, 4. Persistencia proporcional al alcance, 5. Actualización del mesero, Context, Decisions, Goals / Non-Goals (+2 more)

### Community 159 - "2026-08-24-delete-gemini-import-jobs/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 162 - "Requirement: Canonical visual document extraction"
Cohesion: 0.67
Nodes (3): Requirement: Canonical visual document extraction, Scenario: Multimodal page extraction, Scenario: Multiple visual layouts

### Community 163 - "ADDED Requirements"
Cohesion: 0.12
Nodes (15): ADDED Requirements, Purpose, Requirement: All order-facing views display complete dish information, Requirement: Kitchen receives and reflects order updates promptly, Requirement: Order and kitchen data remain tenant-safe, Requirement: Order items preserve the ordered dish name, Scenario: Historical order remains readable after menu changes, Scenario: Kitchen status change propagates to staff views (+7 more)

### Community 164 - "Requirement: Centralized generic deduplication policy"
Cohesion: 0.67
Nodes (3): Requirement: Centralized generic deduplication policy, Scenario: Deduplication is configured, Scenario: New layout is evaluated

### Community 165 - "Requirement: Conservative document-level reconciliation"
Cohesion: 0.67
Nodes (3): Requirement: Conservative document-level reconciliation, Scenario: Adjacent continuation, Scenario: Distant prior section

### Community 168 - "Requirement: Deterministic and live evaluation separation"
Cohesion: 0.67
Nodes (3): Requirement: Deterministic and live evaluation separation, Scenario: CI deterministic test run, Scenario: Live evaluation run

### Community 169 - "2026-08-25-fix-waiter-table-assignment-and-salon-view/design.md"
Cohesion: 0.20
Nodes (9): 1. La lectura devuelve todas las mesas, las acciones autorizan por separado, 2. Autoasignación atómica con bloqueo de fila, 3. Agrupación de mesas, 4. UI por estado y propiedad, Context, Decisions, Goals / Non-Goals, Migration Plan (+1 more)

### Community 170 - "salon/route.ts"
Cohesion: 0.19
Nodes (9): GET(), { query, requireRole }, { query, requireGuestSession, requireRole }, GET(), { query, requireRole }, GET(), StaffSession, canReceiveReadyItemAlert() (+1 more)

### Community 171 - "Requirement: Retry outcomes are not automatically accepted"
Cohesion: 0.67
Nodes (3): Requirement: Retry outcomes are not automatically accepted, Scenario: Retries exhausted with invalid fragment, Scenario: Retries exhausted with unresolved ambiguity

### Community 172 - "Requirement: Structured semantic validation states"
Cohesion: 0.67
Nodes (3): Requirement: Structured semantic validation states, Scenario: Ambiguous real product, Scenario: Likely non-product fragment

### Community 173 - "Requirement: Targeted and spatially reconciled retries"
Cohesion: 0.67
Nodes (3): Requirement: Targeted and spatially reconciled retries, Scenario: Merged item retry, Scenario: Regional repair

### Community 174 - "Requirement: Text fallback isolation"
Cohesion: 0.67
Nodes (3): Requirement: Text fallback isolation, Scenario: Page-local fallback, Scenario: Renderable page with visual failure

### Community 175 - "Requirement: Versioned analyzer availability"
Cohesion: 0.67
Nodes (3): Requirement: Versioned analyzer availability, Scenario: Rollback, Scenario: Version comparison

### Community 176 - "2026-08-24-delete-gemini-import-jobs/design.md"
Cohesion: 0.33
Nodes (5): Context, Decisions, Goals / Non-Goals, Migration Plan, Risks / Trade-offs

### Community 177 - "2026-08-24-delete-gemini-import-jobs/tasks.md"
Cohesion: 0.40
Nodes (4): 1. Authorization and deletion contract, 2. Transactional cleanup, 3. Administrator interface, 4. Verification

### Community 178 - "WaiterPanel.tsx"
Cohesion: 0.25
Nodes (8): AssignmentNotice, OrderItem, OrderRecord, orderStatusLabel(), ReadyAlert, SalonPayload, TableRecord, WaiterPanel()

### Community 179 - "validateTextStructure"
Cohesion: 0.54
Nodes (8): association(), decodeItem(), decodeSection(), decodeTextMenuDocument(), onlyKeys(), record(), text(), validateTextStructure()

### Community 180 - "Requirement: Kitchen receives and reflects order updates promptly"
Cohesion: 0.25
Nodes (7): MODIFIED Requirements, Requirement: Kitchen receives and reflects order updates promptly, Scenario: Kitchen status change propagates to staff views, Scenario: New order appears in kitchen, Scenario: Ready alert remains until delivery confirmation, Scenario: Ready item creates a waiter alert, Scenario: Realtime connection is unavailable

### Community 182 - "Decisions"
Cohesion: 0.18
Nodes (10): API de lectura y escritura separadas para clientes y personal, Context, Códigos de sesión desde la lectura autorizada del salón, Decisions, Experiencia móvil de ruleta, Goals / Non-Goals, Identidad de participantes al entrar a la mesa, Migration Plan (+2 more)

### Community 183 - "Requirement: A table session has one shared payer roulette result"
Cohesion: 0.18
Nodes (10): ADDED Requirements, Purpose, Requirement: A table session has one shared payer roulette result, Scenario: Concurrent roulette attempts resolve once, Scenario: Customer chooses a subset of participants, Scenario: Customer confirms an all-participant roulette, Scenario: Existing result remains authoritative, Scenario: Foreign or inactive participants are rejected (+2 more)

### Community 184 - "ADDED Requirements"
Cohesion: 0.15
Nodes (12): ADDED Requirements, Purpose, Requirement: Administrative order projections are consistent with active tables, Requirement: General overview contains metrics only, Requirement: Platform administrators can reset restaurant operations, Scenario: Active order appears in its table group, Scenario: Administrator opens the general overview, Scenario: Grouped session is rendered once (+4 more)

### Community 185 - "Requirement: Table actions are limited by ownership"
Cohesion: 0.18
Nodes (10): MODIFIED Requirements, Requirement: Table actions are limited by ownership, Scenario: Administrator acknowledges a restaurant call, Scenario: Waiter acknowledges a call for an owned table, Scenario: Waiter activates an assigned available table, Scenario: Waiter cannot acknowledge another waiter's call, Scenario: Waiter cannot activate another waiter's table, Scenario: Waiter cannot force-close a table (+2 more)

### Community 187 - "KitchenPanel.tsx"
Cohesion: 0.13
Nodes (14): MenuRow, OnboardingPage(), parseMenu(), ConnectionState, KitchenItem, KitchenPanel(), KitchenStatus, lanes (+6 more)

### Community 188 - "add-kitchen-status-board-and-waiter-ready-alerts/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 189 - "Decisions"
Cohesion: 0.22
Nodes (8): 1. Snapshot del nombre en `order_items`, 2. Contrato uniforme de respuesta, 3. Realtime más polling corto, 4. Compatibilidad y seguridad, Context, Decisions, Goals / Non-Goals, Risks / Trade-offs

### Community 190 - "2026-08-25-fix-order-item-names-and-kitchen-sync/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 191 - "2026-08-25-fix-waiter-table-assignment-and-salon-view/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 192 - "2026-08-25-fix-order-item-names-and-kitchen-sync/tasks.md"
Cohesion: 0.40
Nodes (4): 1. Datos y migración, 2. APIs y lectura de pedidos, 3. Sincronización de cocina, 4. Interfaces y pruebas

### Community 193 - "Decisions"
Cohesion: 0.17
Nodes (11): 1. Servicio transaccional único para operaciones de mesa, 2. Sesión creada por QR o personal con código visible al staff, 3. Reservas por grupo y ventana de tiempo, 4. Tablero separado por intención, 5. Cierre normal y cierre forzado por plato, 6. Notificaciones internas y auditoría, Context, Decisions (+3 more)

### Community 194 - "finalize/route.ts"
Cohesion: 0.10
Nodes (49): Authorization, POST(), StorageObjectInfo, validateStoredPdf(), verifyAuthorizedUpload(), DELETE(), PATCH(), POST() (+41 more)

### Community 195 - "fix-reset-reservations-and-order-consistency/design.md"
Cohesion: 0.17
Nodes (11): Approach, Context, Credential separation and reservation access, Data and migration, Goals, Non-goals, Reservation lifecycle, Reset (+3 more)

### Community 196 - "add-kitchen-status-board-and-waiter-ready-alerts/tasks.md"
Cohesion: 0.40
Nodes (4): 1. Tablero de cocina, 2. Alertas internas al mesero, 3. Seguridad y experiencia, 4. Verificación

### Community 197 - "Requirement: Administrative order projections are consistent with active tables"
Cohesion: 0.15
Nodes (12): Purpose, Requirement: Administrative order projections are consistent with active tables, Requirement: General overview contains metrics only, Requirement: Platform administrators can reset restaurant operations, Requirements, Scenario: Active order appears in its table group, Scenario: Administrator opens the general overview, Scenario: Grouped session is rendered once (+4 more)

### Community 198 - "2026-08-25-fix-waiter-table-assignment-and-salon-view/tasks.md"
Cohesion: 0.50
Nodes (3): 1. API del salón y autorización, 2. Panel del mesero, 3. Pruebas y verificación

### Community 199 - "2026-08-25-add-admin-table-operations-and-reservations/tasks.md"
Cohesion: 0.25
Nodes (7): 1. Modelo y autorización, 2. Operaciones transaccionales de mesas, 3. QR, sesiones y código de acceso, 4. Reservas, 5. Paneles y acciones masivas, 6. Cierres y notificaciones, 7. Historial y verificación

### Community 200 - "2026-08-25-add-admin-table-operations-and-reservations/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 202 - "fix-reset-reservations-and-order-consistency/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 206 - "fix-reset-reservations-and-order-consistency/tasks.md"
Cohesion: 0.29
Nodes (6): 1. Reset y autorización, 2. Proyección de mesas y pedidos, 3. Configuración y ciclo de reservas, 4. Experiencia de Operación y Reservas, 5. Verificación, 6. Separación segura de credenciales de reserva y sesión

### Community 207 - "persistDraft"
Cohesion: 0.33
Nodes (10): isServerLineageId(), ALLOWED_ASSET_TYPES, bbox(), confidenceScore(), extractionAttributes(), json(), normalizedCategoryName(), persistDraft() (+2 more)

### Community 208 - "table-operations.ts"
Cohesion: 0.05
Nodes (60): messages, POST(), { requireRole, getPoolClient, activateTables, client }, DELETE(), messages, POST(), POST(), { getPoolClient, requireRole, client } (+52 more)

### Community 209 - "Requirement: Waiters can see the complete restaurant floor"
Cohesion: 0.20
Nodes (9): MODIFIED Requirements, Requirement: Waiters can see the complete restaurant floor, Scenario: Future reservation code remains hidden, Scenario: Platform administrator is scoped to the selected restaurant, Scenario: Reservation session code appears at reservation start, Scenario: Staff sees each active session code, Scenario: Waiter cannot see another restaurant's floor, Scenario: Waiter sees active orders for an occupied table (+1 more)

### Community 210 - "provider.test.ts"
Cohesion: 0.11
Nodes (25): analyzePdf(), boundedEnv(), buildGeminiRequestBody(), configuredRenderLimits(), createGeminiTextStructurer(), createGeminiVisualStructurer(), createPdfAnalysisProvider(), decodeGeminiItems() (+17 more)

### Community 211 - "fix-table-session-code-and-forced-close/design.md"
Cohesion: 0.20
Nodes (9): Cierre forzado como una única unidad transaccional observable, Cobertura de regresión basada en contratos, Consultas condicionadas por rol, Context, Decisions, Goals / Non-Goals, Migration Plan, Proyección de código separada del endpoint público (+1 more)

### Community 212 - "db.ts"
Cohesion: 0.11
Nodes (20): dynamic, GET(), authorized(), GET(), POST, authorized(), POST(), { getPoolClient, menuImportStorage, processMenuImportExecution } (+12 more)

### Community 213 - "2026-08-26-improve-mobile-customer-ordering-and-attention/design.md"
Cohesion: 0.20
Nodes (9): Context, Decisions, Goals / Non-Goals, Keep customer calls guest-authenticated and add a staff acknowledgement operation, Migration Plan, Normalize customer-facing menu presentation at the boundary, Represent repeated customer calls as local UX state plus idempotent server state, Risks / Trade-offs (+1 more)

### Community 215 - "add-session-code-visibility-and-payer-roulette/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 216 - "2026-08-26-improve-mobile-customer-ordering-and-attention/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 217 - "v5-worker.test.ts"
Cohesion: 0.33
Nodes (5): { analyzeV5Text }, { getPoolClient }, projectionOutcome(), successOutcome(), v5Job

### Community 218 - "update/route.ts"
Cohesion: 0.33
Nodes (4): nextStatuses, POST(), priorities, { getPoolClient, requireRole, client }

### Community 219 - "Requirement: Lineage retention policy"
Cohesion: 0.67
Nodes (3): Requirement: Lineage retention policy, Scenario: Lineage is inspected, Scenario: Raw payload expires

### Community 220 - "metrics.ts"
Cohesion: 0.40
Nodes (4): computeMenuImportMetrics(), AnalysisMetrics, ExtractedMenuItem, LineageEvent

### Community 222 - "fix-table-session-code-and-forced-close/proposal.md"
Cohesion: 0.29
Nodes (6): Capabilities, Impact, Modified Capabilities, New Capabilities, What Changes, Why

### Community 224 - "Requirement: Customers identify themselves before joining a table session"
Cohesion: 0.40
Nodes (4): ADDED Requirements, Requirement: Customers identify themselves before joining a table session, Scenario: Customer joins with a name, Scenario: Customer omits a name

### Community 225 - "worker.test.ts"
Cohesion: 0.40
Nodes (3): { getPoolClient }, job, provider

### Community 226 - "fix-table-session-code-and-forced-close/tasks.md"
Cohesion: 0.40
Nodes (4): 1. Session code projection, 2. Role-safe notifications, 3. Forced-close reliability, 4. Verification

### Community 227 - "2026-08-26-improve-mobile-customer-ordering-and-attention/tasks.md"
Cohesion: 0.40
Nodes (4): 1. Customer menu data and interaction contract, 2. Mobile customer ordering experience, 3. Staff acknowledgement of customer calls, 4. Verification

### Community 231 - "add-session-code-visibility-and-payer-roulette/tasks.md"
Cohesion: 0.50
Nodes (3): 1. Session code and roulette data contracts, 2. Staff and customer experience, 3. Verification and hardening

### Community 232 - "Requirement: Durable extraction lineage"
Cohesion: 0.67
Nodes (3): Requirement: Durable extraction lineage, Scenario: Defective item investigation, Scenario: Privacy and cost bounds

### Community 235 - "Requirement: Independent item and price contract"
Cohesion: 0.67
Nodes (3): Requirement: Independent item and price contract, Scenario: Multiple prices, Scenario: Single price

## Knowledge Gaps
- **1276 isolated node(s):** `required`, `missing`, `eslintConfig`, `name`, `version` (+1271 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **54 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `getPoolClient()` connect `getPoolClient` to `finalize/route.ts`, `guest-session.ts`, `worker.ts`, `table-operations.ts`, `db.ts`, `approve-all/route.ts`, `isAuthorizationFailure`, `update/route.ts`, `auth.ts`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Why does `isAuthorizationFailure()` connect `isAuthorizationFailure` to `finalize/route.ts`, `salon/route.ts`, `auth.ts`, `table-operations.ts`, `approve-all/route.ts`, `getPoolClient`, `update/route.ts`, `images/route.ts`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **Why does `requireRole()` connect `isAuthorizationFailure` to `finalize/route.ts`, `salon/route.ts`, `auth.ts`, `table-operations.ts`, `approve-all/route.ts`, `getPoolClient`, `update/route.ts`, `images/route.ts`?**
  _High betweenness centrality (0.007) - this node is a cross-community bridge._
- **What connects `required`, `missing`, `eslintConfig` to the rest of the system?**
  _1276 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `full-document-evaluation.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.08773784355179703 - nodes in this community are weakly interconnected._
- **Should `Requirements` be split into smaller, more focused modules?**
  _Cohesion score 0.07142857142857142 - nodes in this community are weakly interconnected._
- **Should `dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.09523809523809523 - nodes in this community are weakly interconnected._