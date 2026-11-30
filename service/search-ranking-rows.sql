DROP TABLE IF EXISTS __RANKING_TABLE__;
-- Keep text and the metadata used by search filters, scoring, grouping, and compact results.
-- Full results and exact endpoints still read the original payload.
CREATE TABLE __RANKING_TABLE__ AS
SELECT id, kind, title, body, path, url, concept, authority_tier, claim_tier,
       claim_tier_rank, source_id, concepts_json, topics_json,
       CASE WHEN json_valid(payload_json) THEN
         (
           SELECT json_group_object(field.key, json(
             CASE
               WHEN field.key IN ('artifact', 'effective_artifact') AND field.type = 'object' THEN (
                 SELECT json_group_object(part.key, payload_json -> (field.fullkey || substr(part.fullkey, 2)))
                 FROM json_each(payload_json -> field.fullkey) part
                 WHERE part.key IN ('title', 'independent_question', 'retrieval_text',
                                    'rock_versions', 'tested_rock_versions', 'rock_version')
                    OR (kind = 'structured_reference' AND part.key = 'payload')
               )
               WHEN field.key = 'version_evidence' AND field.type = 'array' THEN (
                 SELECT json_group_array(json_object(
                   'normalized_version', payload_json -> (evidence.fullkey || '.normalized_version'),
                   'version_line', payload_json -> (evidence.fullkey || '.version_line')
                 ))
                 FROM json_each(payload_json, '$.version_evidence') evidence
               )
               ELSE payload_json -> field.fullkey
             END
           ))
           FROM json_each(payload_json) field
           WHERE field.key IN (
             'rock_versions', 'tested_rock_versions', 'rock_version', 'version_scope_status',
             'artifact', 'effective_artifact', 'verification', 'compatibility',
             'recipe_id', 'context_id', 'root_key', 'issue_id', 'idea_id', 'task_id', 'id',
             'concept_id', 'heading', 'parent', 'identity', 'model_slug', 'model_name', 'model_title',
             'location_aliases', 'version_evidence', 'state', 'reviewed_enrichments',
             'risk', 'risk_assessment', 'priority_band', 'priority_labels', 'labels'
           )
         )
       ELSE payload_json END AS payload_json
FROM __SOURCE_TABLE__;
CREATE UNIQUE INDEX __RANKING_TABLE___id_idx ON __RANKING_TABLE__ (id);
CREATE INDEX __RANKING_TABLE___kind_rank_idx ON __RANKING_TABLE__ (kind, claim_tier_rank);
