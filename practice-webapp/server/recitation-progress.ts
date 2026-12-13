// A correct first answer and a later successful correction both count, even
// when the same question is revisited in a different bank or paper.
export const correctlyAnsweredIdsSql = `
  SELECT question_id FROM attempts WHERE correct=1
  UNION ALL
  SELECT COALESCE(m.question_id,a.snapshot_id) AS question_id
  FROM simulation_answered_items a LEFT JOIN simulation_question_map m USING(paper_id,source_id)
  WHERE a.correct=1 AND COALESCE(m.question_id,a.snapshot_id) IS NOT NULL
`;

export const recitedIdsSql = `
  SELECT substr(key, length('_recitationFirstView:') + 1) AS question_id
  FROM settings WHERE key GLOB '_recitationFirstView:*'
  UNION SELECT question_id FROM practice_round_items WHERE reviewed_at IS NOT NULL
  UNION SELECT question_id FROM (${correctlyAnsweredIdsSql})
`;
