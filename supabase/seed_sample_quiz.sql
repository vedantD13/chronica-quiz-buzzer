-- ============================================================================
-- Optional Sample Test Seed for History Quiz Competition
-- Run this in Supabase SQL Editor to populate a test competition,
-- 3 rounds, 12 history questions, and 3 sample teams for testing.
-- Safe to re-run (uses ON CONFLICT DO NOTHING).
-- ============================================================================

DO $$
DECLARE
  v_admin_id uuid;
  v_comp_id uuid;
  v_r1_id uuid;
  v_r2_id uuid;
  v_r3_id uuid;
BEGIN
  SELECT id INTO v_admin_id FROM public.admins ORDER BY created_at ASC LIMIT 1;

  -- Reuse latest competition if one exists, otherwise create a sample test competition
  SELECT id INTO v_comp_id
  FROM public.competitions
  WHERE status <> 'completed'
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_comp_id IS NULL THEN
    INSERT INTO public.competitions (title, description, status, question_timer_seconds, created_by)
    VALUES (
      'Royal Heritage History Bowl (Test)',
      'Sample multi-round history competition for buzzer and scoring verification',
      'active',
      30,
      v_admin_id
    )
    RETURNING id INTO v_comp_id;
  END IF;

  -- Round 1
  INSERT INTO public.rounds (competition_id, round_number, title, description, default_points, negative_points, bonus_points, time_limit_seconds)
  VALUES (v_comp_id, 1, 'Ancient & Classical World', 'Civilizations from Mesopotamia to Classical Empires', 10, 0, 5, 30)
  ON CONFLICT (competition_id, round_number) DO NOTHING;

  SELECT id INTO v_r1_id FROM public.rounds WHERE competition_id = v_comp_id AND round_number = 1;

  -- Round 2
  INSERT INTO public.rounds (competition_id, round_number, title, description, default_points, negative_points, bonus_points, time_limit_seconds)
  VALUES (v_comp_id, 2, 'Medieval & Renaissance', 'Trade routes, dynasties, and cultural rebirth', 15, 5, 5, 30)
  ON CONFLICT (competition_id, round_number) DO NOTHING;

  SELECT id INTO v_r2_id FROM public.rounds WHERE competition_id = v_comp_id AND round_number = 2;

  -- Round 3
  INSERT INTO public.rounds (competition_id, round_number, title, description, default_points, negative_points, bonus_points, time_limit_seconds)
  VALUES (v_comp_id, 3, 'Modern History & Rapid Fire', 'Revolutions, treaties, and 20th-century milestones', 20, 5, 10, 20)
  ON CONFLICT (competition_id, round_number) DO NOTHING;

  SELECT id INTO v_r3_id FROM public.rounds WHERE competition_id = v_comp_id AND round_number = 3;

  -- Round 1 Questions
  INSERT INTO public.questions (competition_id, round_id, question_number, prompt, answer, historical_era, points, negative_points, bonus_points, time_limit_seconds)
  VALUES
    (v_comp_id, v_r1_id, 1, 'Which ancient Greek historian is widely known as the "Father of History" for writing The Histories?', 'Herodotus', 'Classical Greece', 10, 0, 5, 30),
    (v_comp_id, v_r1_id, 2, 'Which Mauryan emperor erected the Lion Capital at Sarnath after adopting Buddhism following the Kalinga War?', 'Ashoka the Great', 'Ancient India', 10, 0, 5, 30),
    (v_comp_id, v_r1_id, 3, 'What trilingual stone stele discovered in 1799 enabled scholars to decipher Egyptian hieroglyphs?', 'The Rosetta Stone', 'Ptolemaic Egypt', 10, 0, 5, 30),
    (v_comp_id, v_r1_id, 4, 'Which Babylonian king is famous for promulgating one of the earliest written legal codes around 1750 BCE?', 'Hammurabi', 'Ancient Mesopotamia', 10, 0, 5, 30)
  ON CONFLICT (round_id, question_number) DO NOTHING;

  -- Round 2 Questions
  INSERT INTO public.questions (competition_id, round_id, question_number, prompt, answer, historical_era, points, negative_points, bonus_points, time_limit_seconds)
  VALUES
    (v_comp_id, v_r2_id, 1, 'Which 1215 royal charter signed at Runnymede established the principle that the English king was subject to the law?', 'Magna Carta', 'Medieval England', 15, 5, 5, 30),
    (v_comp_id, v_r2_id, 2, 'Who was the 14th-century Moroccan scholar whose 29-year travels across Africa, Asia, and Europe were recorded in the Rihla?', 'Ibn Battuta', 'Medieval Islamic World', 15, 5, 5, 30),
    (v_comp_id, v_r2_id, 3, 'Which treaty signed in 1648 ended the Thirty Years'' War and shaped modern state sovereignty in Europe?', 'Peace of Westphalia', 'Early Modern Europe', 15, 5, 5, 30),
    (v_comp_id, v_r2_id, 4, 'Which Vijayanagara emperor authored the Telugu political treatise Amuktamalyada in the early 16th century?', 'Krishnadevaraya', 'Medieval India', 15, 5, 5, 30)
  ON CONFLICT (round_id, question_number) DO NOTHING;

  -- Round 3 Questions
  INSERT INTO public.questions (competition_id, round_id, question_number, prompt, answer, historical_era, points, negative_points, bonus_points, time_limit_seconds)
  VALUES
    (v_comp_id, v_r3_id, 1, 'In what year did the storming of the Bastille take place in Paris, marking a flashpoint of the French Revolution?', '1789', 'French Revolution', 20, 5, 10, 20),
    (v_comp_id, v_r3_id, 2, 'Who led the 1930 Salt March from Sabarmati Ashram to Dandi to protest the British salt monopoly?', 'Mahatma Gandhi', 'Indian Independence Movement', 20, 5, 10, 20),
    (v_comp_id, v_r3_id, 3, 'What 1944 conference in New Hampshire established the International Monetary Fund (IMF) and the World Bank?', 'Bretton Woods Conference', '20th Century', 20, 5, 10, 20),
    (v_comp_id, v_r3_id, 4, 'Which city was divided by a fortified barrier erected in August 1961 and torn down in November 1989?', 'Berlin', 'Cold War', 20, 5, 10, 20)
  ON CONFLICT (round_id, question_number) DO NOTHING;

  -- Sample Teams (for immediate multi-device buzzer testing)
  INSERT INTO public.teams (competition_id, name, institution, pin_code)
  VALUES
    (v_comp_id, 'Athena', 'Classical History Dept.', '101010'),
    (v_comp_id, 'Magadha', 'South Asian Studies', '202020'),
    (v_comp_id, 'Medici', 'Renaissance Society', '303030')
  ON CONFLICT DO NOTHING;
END $$;
