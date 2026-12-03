-- =====================================================================
-- 04_competition_upgrades.sql — Schema Summit TE 2026 Enhancements
-- Adds: State-Machine Trigger Guard, Least-Loaded Assignment Procedure,
--       Hotspot Detection View, Satisfaction Reopen Trigger, Composite Index
-- Compatible with PostgreSQL 15+ (Supabase) and documented for MySQL 8.0
-- =====================================================================

-- 1. STATE-MACHINE TRIGGER GUARD (Blocks invalid status jumps like Open -> Resolved)
CREATE OR REPLACE FUNCTION public.enforce_complaint_state_machine()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Reopen rule from Resolved happens only via feedback trigger
  IF OLD.status = 'Open' AND NEW.status IN ('Assigned', 'Escalated') THEN
    RETURN NEW;
  ELSIF OLD.status = 'Assigned' AND NEW.status IN ('In-Progress', 'Escalated') THEN
    RETURN NEW;
  ELSIF OLD.status = 'In-Progress' AND NEW.status IN ('Resolved', 'Escalated') THEN
    RETURN NEW;
  ELSIF OLD.status = 'Escalated' AND NEW.status IN ('Assigned') THEN
    RETURN NEW;
  ELSIF OLD.status = 'Resolved' AND NEW.status = 'Open' THEN
    -- Permitted for satisfaction feedback reopen trigger
    RETURN NEW;
  ELSE
    RAISE EXCEPTION 'ERROR 1644 (45000): Invalid status transition % -> %', OLD.status, NEW.status
      USING ERRCODE = 'P0001';
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_status_guard ON public.complaint;
CREATE TRIGGER trg_status_guard
  BEFORE UPDATE OF status ON public.complaint
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_complaint_state_machine();

-- 2. SIGNATURE FEATURE: HOTSPOT DETECTION VIEW (GROUP BY + HAVING >= 3)
CREATE OR REPLACE VIEW public.vw_hotspots AS
SELECT
  h.hostel_id,
  h.hostel_name,
  cat.category_id,
  cat.category_name,
  COUNT(c.complaint_id) AS complaint_count,
  COUNT(c.complaint_id) FILTER (WHERE c.status <> 'Resolved') AS unresolved_count
FROM public.complaint c
JOIN public.student  s   ON s.student_id  = c.student_id
JOIN public.hostel   h   ON h.hostel_id   = s.hostel_id
JOIN public.category cat ON cat.category_id = c.category_id
WHERE c.created_at >= now() - INTERVAL '14 days'
GROUP BY h.hostel_id, h.hostel_name, cat.category_id, cat.category_name
HAVING COUNT(c.complaint_id) >= 3
ORDER BY complaint_count DESC;

-- 3. SIGNATURE FEATURE: LEAST-LOADED TRANSACTIONAL ASSIGNMENT PROCEDURE
CREATE OR REPLACE FUNCTION public.sp_assign_least_loaded(p_complaint_id integer)
RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_dept_id integer;
  v_staff_id integer;
BEGIN
  SELECT cat.dept_id INTO v_dept_id
  FROM public.complaint c
  JOIN public.category cat ON cat.category_id = c.category_id
  WHERE c.complaint_id = p_complaint_id;

  SELECT st.staff_id INTO v_staff_id
  FROM public.staff st
  LEFT JOIN public.staff_assignment sa
    ON sa.staff_id = st.staff_id AND sa.unassigned_at IS NULL
  WHERE st.designation NOT IN ('Admin', 'Hostel Warden')
    AND (st.dept_id = v_dept_id OR v_dept_id IS NULL)
  GROUP BY st.staff_id
  ORDER BY COUNT(sa.assignment_id) ASC, st.staff_id ASC
  LIMIT 1;

  IF v_staff_id IS NULL THEN
    SELECT st.staff_id INTO v_staff_id
    FROM public.staff st
    LEFT JOIN public.staff_assignment sa
      ON sa.staff_id = st.staff_id AND sa.unassigned_at IS NULL
    WHERE st.designation NOT IN ('Admin', 'Hostel Warden')
    GROUP BY st.staff_id
    ORDER BY COUNT(sa.assignment_id) ASC, st.staff_id ASC
    LIMIT 1;
  END IF;

  INSERT INTO public.staff_assignment (staff_id, complaint_id, assigned_at)
  VALUES (v_staff_id, p_complaint_id, now());

  UPDATE public.complaint
  SET status = 'Assigned'
  WHERE complaint_id = p_complaint_id
    AND status IN ('Open', 'Escalated');

  RETURN v_staff_id;
END;
$$;

-- 4. SIGNATURE FEATURE: SATISFACTION RATING AUTO-REOPEN TRIGGER
CREATE OR REPLACE FUNCTION public.on_low_feedback_reopen()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rating <= 2 THEN
    UPDATE public.complaint
    SET status = 'Open'
    WHERE complaint_id = NEW.complaint_id
      AND status = 'Resolved';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_feedback_reopen ON public.feedback;
CREATE TRIGGER trg_feedback_reopen
  AFTER INSERT OR UPDATE OF rating ON public.feedback
  FOR EACH ROW
  EXECUTE FUNCTION public.on_low_feedback_reopen();

-- 5. COMPOSITE INDEX FOR EXPLAIN PLAN OPTIMIZATION DEMO
CREATE INDEX IF NOT EXISTS idx_complaint_status_cat
  ON public.complaint (status, category_id);
