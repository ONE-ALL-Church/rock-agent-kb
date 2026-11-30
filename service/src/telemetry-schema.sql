CREATE TABLE IF NOT EXISTS kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS mcp_transport_events_v1 (
  day TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  protocol_generation TEXT NOT NULL,
  operation_category TEXT NOT NULL,
  cohort TEXT NOT NULL,
  http_status INTEGER NOT NULL,
  error_code TEXT NOT NULL,
  latency_bucket TEXT NOT NULL,
  response_size_bucket TEXT NOT NULL,
  response_size_basis TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, projection_version, endpoint, protocol_generation, operation_category, cohort, http_status, error_code, latency_bucket, response_size_bucket, response_size_basis)
);

CREATE TABLE IF NOT EXISTS canonical_canary_usage_v1 (
  day TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  primary_result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(
    day, projection_version, event, client_class, cohort,
    result_count, primary_result_kind
  )
);

CREATE TABLE IF NOT EXISTS usage_events_v6 (
  day TEXT NOT NULL,
  service_version TEXT NOT NULL,
  retrieval_projection TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  topic_hint TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  primary_result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(
    day, service_version, retrieval_projection, projection_version, event,
    client_class, cohort, installation_hash, topic_hint, result_count,
    primary_result_kind
  )
);

CREATE TABLE IF NOT EXISTS usage_events_v5 (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  topic_hint TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  primary_result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, event, client_class, cohort, installation_hash, topic_hint, result_count, primary_result_kind)
);

CREATE TABLE IF NOT EXISTS usage_events_v4 (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  topic_hint TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  primary_result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, event, client_class, cohort, topic_hint, result_count, primary_result_kind)
);

CREATE TABLE IF NOT EXISTS usage_result_kinds_v2 (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, event, client_class, cohort, result_kind)
);

CREATE TABLE IF NOT EXISTS usage_events_v3 (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  topic_hint TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  primary_result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, event, client_class, topic_hint, result_count, primary_result_kind)
);

CREATE TABLE IF NOT EXISTS usage_result_kinds (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, event, client_class, result_kind)
);

CREATE TABLE IF NOT EXISTS usage_events_v2 (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  query_hash TEXT NOT NULL,
  topic_hint TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, event, client_class, query_hash, topic_hint, result_count)
);

CREATE TABLE IF NOT EXISTS feedback_events_v3 (
  day TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  result_id TEXT NOT NULL,
  result_kind TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  rating INTEGER NOT NULL,
  reason TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, client_class, cohort, result_id, projection_version, rating, reason)
);

CREATE TABLE IF NOT EXISTS feedback_events_v2 (
  day TEXT NOT NULL,
  client_class TEXT NOT NULL,
  result_id TEXT NOT NULL,
  result_kind TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  rating INTEGER NOT NULL,
  reason TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, client_class, result_id, projection_version, rating, reason)
);

CREATE TABLE IF NOT EXISTS feedback_events (
  day TEXT NOT NULL,
  client_class TEXT NOT NULL,
  result_id_hash TEXT NOT NULL,
  rating INTEGER NOT NULL,
  reason TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, client_class, result_id_hash, rating, reason)
);

CREATE TABLE IF NOT EXISTS test_round_submissions_v1 (
  day TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  automatic_status TEXT NOT NULL,
  projection_matches_current INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, projection_version, client_class, cohort, automatic_status, projection_matches_current)
);

CREATE TABLE IF NOT EXISTS test_round_case_outcomes_v1 (
  day TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  case_id TEXT NOT NULL,
  category TEXT NOT NULL,
  automatic_status TEXT NOT NULL,
  outcome TEXT NOT NULL,
  result_id TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, projection_version, client_class, cohort, case_id, automatic_status, outcome, result_id)
);

CREATE TABLE IF NOT EXISTS test_round_funnel_v1 (
  day TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  stage TEXT NOT NULL,
  automatic_status TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, client_class, cohort, stage, automatic_status)
);

CREATE TABLE IF NOT EXISTS hosted_evaluation_runs_v1 (
  projection_version TEXT PRIMARY KEY,
  evaluated_at TEXT NOT NULL,
  status TEXT NOT NULL,
  case_count INTEGER NOT NULL,
  pass_count INTEGER NOT NULL,
  fail_count INTEGER NOT NULL,
  metrics_json TEXT NOT NULL,
  client_version TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outcome_events_v1 (
  day TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  result_id TEXT NOT NULL,
  result_kind TEXT NOT NULL,
  retrieval_projection TEXT NOT NULL DEFAULT 'legacy',
  projection_version TEXT NOT NULL,
  outcome TEXT NOT NULL,
  reason_codes TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, installation_hash, client_class, cohort, result_id, projection_version, outcome, reason_codes)
);

CREATE TABLE IF NOT EXISTS outcome_rate_v1 (
  day TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, installation_hash)
);

CREATE TABLE IF NOT EXISTS retrieval_comparison_sessions_v1 (
  comparison_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  category TEXT NOT NULL,
  legacy_projection_version TEXT NOT NULL,
  canonical_projection_version TEXT NOT NULL,
  option_a_projection TEXT NOT NULL,
  legacy_result_ids_json TEXT NOT NULL,
  canonical_result_ids_json TEXT NOT NULL,
  submitted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retrieval_comparison_outcomes_v1 (
  day TEXT NOT NULL,
  comparison_id TEXT PRIMARY KEY,
  installation_hash TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  category TEXT NOT NULL,
  legacy_projection_version TEXT NOT NULL,
  canonical_projection_version TEXT NOT NULL,
  legacy_result_id TEXT NOT NULL,
  canonical_result_id TEXT NOT NULL,
  preference TEXT NOT NULL,
  reason_codes TEXT NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS retrieval_comparison_funnel_v1 (
  day TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  stage TEXT NOT NULL,
  category TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, client_class, cohort, stage, category)
);

CREATE TABLE IF NOT EXISTS retrieval_comparison_rate_v1 (
  day TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  start_count INTEGER NOT NULL,
  submit_count INTEGER NOT NULL,
  PRIMARY KEY(day, installation_hash)
);

CREATE TABLE IF NOT EXISTS lava_context_verifications_v1 (
  day TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  context_id TEXT NOT NULL,
  root_key TEXT NOT NULL,
  rock_version TEXT NOT NULL,
  observation TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, installation_hash, client_class, cohort, context_id, root_key, rock_version, observation, projection_version)
);

CREATE TABLE IF NOT EXISTS lava_context_verification_rate_v1 (
  day TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day, installation_hash)
);

CREATE TABLE IF NOT EXISTS usage_events_v7 (
  day TEXT NOT NULL,
  service_version TEXT NOT NULL,
  retrieval_projection TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  event TEXT NOT NULL,
  client_class TEXT NOT NULL,
  cohort TEXT NOT NULL,
  installation_hash TEXT NOT NULL,
  topic_hint TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  primary_result_kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(
    day, service_version, retrieval_projection, projection_version, event,
    client_class, cohort, installation_hash, topic_hint, result_count,
    primary_result_kind
  )
);

-- Before v7, one event produced both a v5 and a v6 row. Never sum those two tables.
CREATE VIEW IF NOT EXISTS usage_totals_history_v1 AS
SELECT day, event, client_class, cohort, installation_hash, topic_hint, result_count, primary_result_kind, count FROM usage_events_v5
UNION ALL
SELECT day, event, client_class, cohort, installation_hash, topic_hint, result_count, primary_result_kind, count FROM usage_events_v7;

CREATE VIEW IF NOT EXISTS usage_version_history_v1 AS
SELECT * FROM usage_events_v6
UNION ALL
SELECT * FROM usage_events_v7;

CREATE TABLE IF NOT EXISTS issue_reports_v1 (
  report_id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  failure_type TEXT NOT NULL,
  operation TEXT NOT NULL,
  projection_version TEXT NOT NULL,
  result_id TEXT NOT NULL,
  http_status INTEGER,
  error_code TEXT NOT NULL,
  description TEXT NOT NULL,
  redaction_attested INTEGER NOT NULL,
  first_client_class TEXT NOT NULL,
  first_client_version TEXT NOT NULL,
  last_client_class TEXT NOT NULL,
  last_client_version TEXT NOT NULL,
  first_reported_at TEXT NOT NULL,
  last_reported_at TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL,
  review_status TEXT NOT NULL,
  github_issue_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS issue_report_rate_v1 (
  bucket TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS source_workflow_runs_v1 (
  workflow_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  run_url TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  status TEXT NOT NULL,
  maximum_age_hours REAL NOT NULL,
  source_count INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  counts_json TEXT NOT NULL,
  blocking_source_ids_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_freshness_state_v1 (
  source_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cadence TEXT NOT NULL,
  maximum_age_hours REAL,
  last_checked_at TEXT NOT NULL,
  content_changed_at TEXT NOT NULL,
  result_count INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  check_status TEXT NOT NULL,
  status TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  workflow_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_content_hash_contract_v1 (
  source_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  algorithm TEXT NOT NULL,
  PRIMARY KEY(source_id, content_hash)
);

-- Reject incomplete legacy migrations before marking the schema ready.
SELECT retrieval_projection FROM outcome_events_v1 LIMIT 0;
INSERT OR REPLACE INTO kb_meta (key, value) VALUES ('telemetry_schema_ready_v1', '1'), ('telemetry_schema_ready_v2', '1');
