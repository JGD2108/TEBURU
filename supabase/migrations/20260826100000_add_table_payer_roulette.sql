CREATE TABLE table_payer_roulette_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  initiated_by UUID NOT NULL REFERENCES session_users(id) ON DELETE RESTRICT,
  winner_session_user_id UUID NOT NULL REFERENCES session_users(id) ON DELETE RESTRICT,
  total NUMERIC(10,2) NOT NULL CHECK (total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id)
);

CREATE TABLE table_payer_roulette_participants (
  roulette_result_id UUID NOT NULL REFERENCES table_payer_roulette_results(id) ON DELETE CASCADE,
  session_user_id UUID NOT NULL REFERENCES session_users(id) ON DELETE RESTRICT,
  PRIMARY KEY (roulette_result_id, session_user_id)
);

CREATE INDEX table_payer_roulette_results_restaurant_created
  ON table_payer_roulette_results (restaurant_id, created_at DESC);
CREATE INDEX table_payer_roulette_participants_session_user
  ON table_payer_roulette_participants (session_user_id);

ALTER TABLE table_payer_roulette_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE table_payer_roulette_participants ENABLE ROW LEVEL SECURITY;
