ALTER TABLE table_operation_events
  DROP CONSTRAINT table_operation_events_operation_check,
  ADD CONSTRAINT table_operation_events_operation_check CHECK (operation IN (
    'assign', 'reassign', 'unassign', 'open', 'qr_open', 'code_regenerated',
    'reservation_created', 'reservation_updated', 'reservation_cancelled', 'reservation_arrived',
    'reservation_no_show', 'reservation_warning', 'close', 'force_close', 'bulk', 'reset',
    'guest_recovery_reset'
  ));
