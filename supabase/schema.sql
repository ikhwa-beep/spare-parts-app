-- ============================================================================
-- CMMS UPGRADE SQL MIGRATION FOR SUPABASE
-- Modules: Spare Part Inventory, Asset Management, Maintenance Requisitions,
--          Role-Based Access Control, Image Evidence, Task Duration Tracking,
--          Parts Integration, MTTR/MTTF/MTBF Performance Metrics
--
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- 0. Ensure required extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. PROFILES & ROLE-BASED ACCESS CONTROL (RBAC)
-- Roles: 'admin' | 'engineer' | 'technician' | 'requestor'
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'requestor'
    CHECK (role IN ('admin', 'engineer', 'technician', 'requestor')),
  job_title TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Automatically create a safe default 'requestor' profile for any new auth user.
-- Privileged roles ('admin', 'engineer', 'technician') are assigned explicitly
-- by the server API (/api/users) or by SQL for the very first Admin.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role, job_title)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, ''), '@', 1)),
    'requestor',
    COALESCE(NEW.raw_user_meta_data->>'job_title', '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Helper functions (SECURITY DEFINER avoids recursive RLS lookups)
CREATE OR REPLACE FUNCTION public.auth_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE),
    CASE WHEN auth.uid() IS NULL THEN 'anon' ELSE 'requestor' END
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_role() IN ('admin', 'engineer', 'technician');
$$;

CREATE OR REPLACE FUNCTION public.is_engineer_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.auth_role() IN ('admin', 'engineer');
$$;

-- ============================================================================
-- 2. BACKFILL EXISTING BASE TABLES (if missing) & UPGRADE COLUMNS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.parts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  part_number TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'Mechanical',
  quantity INTEGER NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 5,
  unit TEXT DEFAULT 'pcs',
  location TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id UUID NOT NULL REFERENCES public.parts(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('IN', 'OUT')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.stock_logs
  ADD COLUMN IF NOT EXISTS performed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS performed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS requisition_id UUID;

CREATE TABLE IF NOT EXISTS public.plants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_id UUID NOT NULL REFERENCES public.lines(id) ON DELETE CASCADE,
  asset_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  asset_type TEXT DEFAULT 'Machine',
  serial_number TEXT DEFAULT '',
  manufacture_year INTEGER,
  certification TEXT DEFAULT '',
  operating_pressure TEXT DEFAULT '',
  design_pressure TEXT DEFAULT '',
  operating_temperature TEXT DEFAULT '',
  design_temperature TEXT DEFAULT '',
  capacity TEXT DEFAULT '',
  oem_manual_url TEXT,
  schematic_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.maintenance_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_no TEXT UNIQUE NOT NULL,
  req_date DATE NOT NULL DEFAULT CURRENT_DATE,
  department_area TEXT DEFAULT '',
  location TEXT DEFAULT '',
  asset_id UUID REFERENCES public.assets(id) ON DELETE SET NULL,
  equipment_name TEXT NOT NULL,
  maintenance_type TEXT NOT NULL DEFAULT 'Corrective',
  maintenance_type_other TEXT DEFAULT '',
  priority_level TEXT NOT NULL DEFAULT 'Medium',
  fault_description TEXT NOT NULL,
  hazards TEXT[] NOT NULL DEFAULT ARRAY['None'],
  requested_by_name TEXT NOT NULL,
  requested_by_title TEXT DEFAULT '',
  requested_by_signature TEXT DEFAULT '',
  work_order_no TEXT,
  assigned_technicians TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  action_taken TEXT DEFAULT '',
  parts_used TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Open',
  completed_by_name TEXT,
  completed_by_signature TEXT,
  completed_at TIMESTAMPTZ,
  verified_by_name TEXT,
  verified_by_signature TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Add new CMMS feature columns to maintenance_requisitions
ALTER TABLE public.maintenance_requisitions
  ADD COLUMN IF NOT EXISTS before_images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS after_images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS in_progress_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending_parts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS response_time_minutes NUMERIC,
  ADD COLUMN IF NOT EXISTS repair_time_minutes NUMERIC,
  ADD COLUMN IF NOT EXISTS total_downtime_minutes NUMERIC,
  ADD COLUMN IF NOT EXISTS time_since_last_failure_minutes NUMERIC,
  ADD COLUMN IF NOT EXISTS completed_by_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_by_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Backfill opened_at for any legacy rows
UPDATE public.maintenance_requisitions
SET opened_at = created_at
WHERE opened_at IS NULL AND created_at IS NOT NULL;

-- Ensure FK from stock_logs.requisition_id -> maintenance_requisitions.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stock_logs_requisition_id_fkey'
  ) THEN
    ALTER TABLE public.stock_logs
      ADD CONSTRAINT stock_logs_requisition_id_fkey
      FOREIGN KEY (requisition_id)
      REFERENCES public.maintenance_requisitions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================================
-- 3. WORK ORDER PARTS (SPARE PART INVENTORY INTEGRATION)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.work_order_parts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id UUID NOT NULL REFERENCES public.maintenance_requisitions(id) ON DELETE CASCADE,
  part_id UUID NOT NULL REFERENCES public.parts(id) ON DELETE RESTRICT,
  part_number TEXT NOT NULL,
  part_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'pcs',
  added_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  added_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (requisition_id, part_id)
);

CREATE INDEX IF NOT EXISTS idx_work_order_parts_req ON public.work_order_parts(requisition_id);
CREATE INDEX IF NOT EXISTS idx_work_order_parts_part ON public.work_order_parts(part_id);

-- ============================================================================
-- 4. WORK ORDER STATUS AUDIT LOG (DURATION TRACKING TIMELINE)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.work_order_status_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id UUID NOT NULL REFERENCES public.maintenance_requisitions(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_name TEXT,
  note TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wo_status_logs_req ON public.work_order_status_logs(requisition_id, changed_at);

-- ============================================================================
-- 5. SECURITY, SECTION LOCK & METRICS TRIGGERS ON maintenance_requisitions
-- ============================================================================
CREATE OR REPLACE FUNCTION public.enforce_requisition_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_prev_failure_at TIMESTAMPTZ;
  v_prev_recovered_at TIMESTAMPTZ;
  v_effective_start TIMESTAMPTZ;
  v_is_failure BOOLEAN;
BEGIN
  -- Bypass strict role checks only for pure SQL/service_role operations (no JWT sub)
  v_role := CASE
    WHEN current_setting('request.jwt.claim.role', true) = 'service_role' THEN 'admin'
    ELSE public.auth_role()
  END;

  IF TG_OP = 'INSERT' THEN
    NEW.opened_at := COALESCE(NEW.opened_at, now());
    NEW.updated_at := now();
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());

    -- Anonymous users & Requestors can only create an Open request
    -- and cannot populate Maintenance Dept. Use Only fields.
    IF v_role IN ('anon', 'requestor') THEN
      NEW.status := 'Open';
      NEW.work_order_no := 'WO-' || lpad((floor(random() * 90000) + 10000)::text, 5, '0');
      NEW.assigned_technicians := ARRAY[]::TEXT[];
      NEW.action_taken := '';
      NEW.parts_used := '';
      NEW.after_images := ARRAY[]::TEXT[];
      NEW.in_progress_at := NULL;
      NEW.pending_parts_at := NULL;
      NEW.completed_by_name := NULL;
      NEW.completed_by_signature := NULL;
      NEW.completed_by_id := NULL;
      NEW.completed_at := NULL;
      NEW.verified_by_name := NULL;
      NEW.verified_by_signature := NULL;
      NEW.verified_by_id := NULL;
      NEW.verified_at := NULL;
      NEW.response_time_minutes := NULL;
      NEW.repair_time_minutes := NULL;
      NEW.total_downtime_minutes := NULL;
      NEW.time_since_last_failure_minutes := NULL;
    END IF;

    -- Technicians cannot create new requisitions directly unless needed;
    -- allow if they do, but enforce initial Open defaults.
    RETURN NEW;
  END IF;

  -- ==================== UPDATE RULES ====================
  IF v_role IN ('anon', 'requestor') THEN
    RAISE EXCEPTION 'Only maintenance staff can update maintenance requisitions.';
  END IF;

  -- 1) Lock Completed WOs for Technicians (only Engineer or Admin can edit)
  IF v_role = 'technician' AND OLD.status = 'Completed' THEN
    RAISE EXCEPTION 'This Work Order is Completed and locked. Only an Engineer or Administrator can edit it.';
  END IF;

  -- 2) Section Lock: Technicians can ONLY edit Maintenance Dept. Use Only section
  IF v_role = 'technician' THEN
    IF NEW.requisition_no IS DISTINCT FROM OLD.requisition_no
      OR NEW.req_date IS DISTINCT FROM OLD.req_date
      OR NEW.department_area IS DISTINCT FROM OLD.department_area
      OR NEW.location IS DISTINCT FROM OLD.location
      OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
      OR NEW.equipment_name IS DISTINCT FROM OLD.equipment_name
      OR NEW.maintenance_type IS DISTINCT FROM OLD.maintenance_type
      OR NEW.maintenance_type_other IS DISTINCT FROM OLD.maintenance_type_other
      OR NEW.priority_level IS DISTINCT FROM OLD.priority_level
      OR NEW.fault_description IS DISTINCT FROM OLD.fault_description
      OR NEW.hazards IS DISTINCT FROM OLD.hazards
      OR NEW.before_images IS DISTINCT FROM OLD.before_images
      OR NEW.requested_by_name IS DISTINCT FROM OLD.requested_by_name
      OR NEW.requested_by_title IS DISTINCT FROM OLD.requested_by_title
      OR NEW.requested_by_signature IS DISTINCT FROM OLD.requested_by_signature
      OR NEW.verified_by_name IS DISTINCT FROM OLD.verified_by_name
      OR NEW.verified_by_signature IS DISTINCT FROM OLD.verified_by_signature
    THEN
      RAISE EXCEPTION 'Technicians can only edit the Maintenance Dept. Use Only section.';
    END IF;

    -- Keep original timestamps protected from tampering by technician
    NEW.opened_at := OLD.opened_at;
    IF OLD.in_progress_at IS NOT NULL THEN
      NEW.in_progress_at := OLD.in_progress_at;
    END IF;
  END IF;

  -- 3) Automatic Task Duration Timestamps
  IF NEW.status = 'In Progress' AND OLD.status IS DISTINCT FROM 'In Progress' THEN
    IF NEW.in_progress_at IS NULL THEN
      NEW.in_progress_at := now();
    END IF;
  END IF;

  IF NEW.status = 'Pending Parts' AND OLD.status IS DISTINCT FROM 'Pending Parts' THEN
    NEW.pending_parts_at := now();
  END IF;

  IF NEW.status = 'Completed' THEN
    IF NEW.completed_at IS NULL THEN
      NEW.completed_at := now();
    END IF;
    IF NEW.completed_by_id IS NULL THEN
      NEW.completed_by_id := auth.uid();
    END IF;
  ELSIF OLD.status = 'Completed' AND NEW.status IS DISTINCT FROM 'Completed' THEN
    -- Re-opened by Engineer / Admin
    NEW.completed_at := NULL;
    NEW.repair_time_minutes := NULL;
    NEW.total_downtime_minutes := NULL;
    NEW.time_since_last_failure_minutes := NULL;
  END IF;

  IF NEW.verified_by_name IS NOT NULL AND NEW.verified_by_name <> '' AND NEW.verified_at IS NULL THEN
    NEW.verified_at := now();
    NEW.verified_by_id := COALESCE(NEW.verified_by_id, auth.uid());
  END IF;

  -- 4) Compute Task Duration & Performance Metrics
  IF NEW.in_progress_at IS NOT NULL AND NEW.opened_at IS NOT NULL THEN
    NEW.response_time_minutes := GREATEST(
      0,
      ROUND((EXTRACT(EPOCH FROM (NEW.in_progress_at - NEW.opened_at)) / 60.0)::numeric, 2)
    );
  END IF;

  IF NEW.status = 'Completed' AND NEW.completed_at IS NOT NULL THEN
    v_effective_start := COALESCE(NEW.in_progress_at, NEW.opened_at);
    NEW.repair_time_minutes := GREATEST(
      0,
      ROUND((EXTRACT(EPOCH FROM (NEW.completed_at - v_effective_start)) / 60.0)::numeric, 2)
    );
    NEW.total_downtime_minutes := GREATEST(
      0,
      ROUND((EXTRACT(EPOCH FROM (NEW.completed_at - NEW.opened_at)) / 60.0)::numeric, 2)
    );

    -- Failure interval metrics (MTBF / MTTF basis) for Breakdown / Corrective WOs on same asset
    v_is_failure := NEW.maintenance_type IN ('Breakdown / Emergency', 'Corrective');
    IF NEW.asset_id IS NOT NULL AND v_is_failure THEN
      SELECT opened_at, completed_at
      INTO v_prev_failure_at, v_prev_recovered_at
      FROM public.maintenance_requisitions
      WHERE asset_id = NEW.asset_id
        AND id <> NEW.id
        AND status = 'Completed'
        AND maintenance_type IN ('Breakdown / Emergency', 'Corrective')
        AND opened_at < NEW.opened_at
      ORDER BY opened_at DESC
      LIMIT 1;

      IF v_prev_failure_at IS NOT NULL THEN
        -- Operating uptime (MTTF contribution) = current opened_at - previous completed_at
        -- If previous wasn't finished before this opened, clamp to 0
        NEW.time_since_last_failure_minutes := GREATEST(
          0,
          ROUND((EXTRACT(EPOCH FROM (NEW.opened_at - COALESCE(v_prev_recovered_at, v_prev_failure_at))) / 60.0)::numeric, 2)
        );
      ELSE
        NEW.time_since_last_failure_minutes := NULL;
      END IF;
    END IF;
  END IF;

  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_requisition_rules ON public.maintenance_requisitions;
CREATE TRIGGER trg_enforce_requisition_rules
  BEFORE INSERT OR UPDATE ON public.maintenance_requisitions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_requisition_rules();

-- Automatic Status Audit Logging
CREATE OR REPLACE FUNCTION public.log_requisition_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT COALESCE(NULLIF(full_name, ''), email)
    INTO v_actor_name
    FROM public.profiles
    WHERE id = auth.uid();
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.work_order_status_logs (
      requisition_id, from_status, to_status, changed_by, changed_by_name, note, changed_at
    ) VALUES (
      NEW.id,
      NULL,
      NEW.status,
      auth.uid(),
      COALESCE(v_actor_name, NEW.requested_by_name, 'Public Requestor'),
      'Maintenance requisition submitted',
      COALESCE(NEW.opened_at, now())
    );
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.work_order_status_logs (
      requisition_id, from_status, to_status, changed_by, changed_by_name, note, changed_at
    ) VALUES (
      NEW.id,
      OLD.status,
      NEW.status,
      auth.uid(),
      COALESCE(v_actor_name, 'System'),
      CASE
        WHEN NEW.status = 'In Progress' THEN 'Work started by maintenance team'
        WHEN NEW.status = 'Pending Parts' THEN 'Waiting for spare parts'
        WHEN NEW.status = 'Completed' THEN 'Maintenance work completed'
        ELSE 'Status updated to ' || NEW.status
      END,
      now()
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_requisition_status_change ON public.maintenance_requisitions;
CREATE TRIGGER trg_log_requisition_status_change
  AFTER INSERT OR UPDATE ON public.maintenance_requisitions
  FOR EACH ROW EXECUTE FUNCTION public.log_requisition_status_change();

-- ============================================================================
-- 6. ATOMIC RPC: SYNC WORK ORDER PARTS WITH SPARE PART INVENTORY
-- Deducts stock on add/increase, restores stock on reduce/remove, writes
-- stock_logs, and updates maintenance_requisitions.parts_used text summary.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.sync_work_order_parts(
  p_requisition_id UUID,
  p_items JSONB, -- [{"part_id": "uuid", "quantity": 2}, ...]
  p_user_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_req RECORD;
  v_item JSONB;
  v_part RECORD;
  v_part_id UUID;
  v_new_qty INTEGER;
  v_old_qty INTEGER;
  v_delta INTEGER;
  v_existing RECORD;
  v_requested_ids UUID[] := ARRAY[]::UUID[];
  v_actor_name TEXT;
  v_summary TEXT;
  v_reason TEXT;
BEGIN
  v_role := public.auth_role();
  IF v_role NOT IN ('admin', 'engineer', 'technician') THEN
    RAISE EXCEPTION 'Unauthorized: only maintenance staff can issue spare parts.';
  END IF;

  SELECT * INTO v_req
  FROM public.maintenance_requisitions
  WHERE id = p_requisition_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work order not found.';
  END IF;

  IF v_role = 'technician' AND v_req.status = 'Completed' THEN
    RAISE EXCEPTION 'Completed Work Orders are locked. Only an Engineer or Administrator can modify parts used.';
  END IF;

  SELECT COALESCE(NULLIF(p_user_name, ''), NULLIF(full_name, ''), email, 'Staff')
  INTO v_actor_name
  FROM public.profiles
  WHERE id = auth.uid();

  v_reason := 'WO: ' || COALESCE(v_req.work_order_no, v_req.requisition_no) || ' (' || v_req.requisition_no || ')';

  -- Process each desired item
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb))
  LOOP
    v_part_id := (v_item->>'part_id')::UUID;
    v_new_qty := (v_item->>'quantity')::INTEGER;

    IF v_new_qty IS NULL OR v_new_qty <= 0 THEN
      RAISE EXCEPTION 'Part quantity must be greater than zero.';
    END IF;

    v_requested_ids := array_append(v_requested_ids, v_part_id);

    SELECT * INTO v_part
    FROM public.parts
    WHERE id = v_part_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected spare part (%) does not exist in inventory.', v_part_id;
    END IF;

    SELECT quantity INTO v_old_qty
    FROM public.work_order_parts
    WHERE requisition_id = p_requisition_id AND part_id = v_part_id;

    v_old_qty := COALESCE(v_old_qty, 0);
    v_delta := v_new_qty - v_old_qty;

    IF v_delta > 0 THEN
      IF v_part.quantity < v_delta THEN
        RAISE EXCEPTION 'Insufficient stock for % (%). Available: %, Needed additional: %.',
          v_part.name, v_part.part_number, v_part.quantity, v_delta;
      END IF;

      UPDATE public.parts SET quantity = quantity - v_delta WHERE id = v_part_id;
      INSERT INTO public.stock_logs (part_id, type, quantity, reason, performed_by, performed_by_name, requisition_id)
      VALUES (v_part_id, 'OUT', v_delta, v_reason, auth.uid(), v_actor_name, p_requisition_id);
    ELSIF v_delta < 0 THEN
      UPDATE public.parts SET quantity = quantity + ABS(v_delta) WHERE id = v_part_id;
      INSERT INTO public.stock_logs (part_id, type, quantity, reason, performed_by, performed_by_name, requisition_id)
      VALUES (v_part_id, 'IN', ABS(v_delta), 'Return/Adjust - ' || v_reason, auth.uid(), v_actor_name, p_requisition_id);
    END IF;

    INSERT INTO public.work_order_parts (
      requisition_id, part_id, part_number, part_name, quantity, unit, added_by, added_by_name, updated_at
    ) VALUES (
      p_requisition_id, v_part_id, v_part.part_number, v_part.name, v_new_qty, COALESCE(v_part.unit, 'pcs'),
      auth.uid(), v_actor_name, now()
    )
    ON CONFLICT (requisition_id, part_id) DO UPDATE SET
      quantity = EXCLUDED.quantity,
      part_number = EXCLUDED.part_number,
      part_name = EXCLUDED.part_name,
      unit = EXCLUDED.unit,
      added_by = auth.uid(),
      added_by_name = v_actor_name,
      updated_at = now();
  END LOOP;

  -- Restore stock for any previously attached parts removed from the list
  FOR v_existing IN
    SELECT * FROM public.work_order_parts
    WHERE requisition_id = p_requisition_id
      AND NOT (part_id = ANY(v_requested_ids))
  LOOP
    UPDATE public.parts SET quantity = quantity + v_existing.quantity WHERE id = v_existing.part_id;
    INSERT INTO public.stock_logs (part_id, type, quantity, reason, performed_by, performed_by_name, requisition_id)
    VALUES (
      v_existing.part_id, 'IN', v_existing.quantity,
      'Removed from ' || v_reason, auth.uid(), v_actor_name, p_requisition_id
    );
    DELETE FROM public.work_order_parts WHERE id = v_existing.id;
  END LOOP;

  -- Update printable summary text on maintenance_requisitions
  SELECT string_agg(part_number || ' ' || part_name || ' x ' || quantity || ' ' || unit, '; ' ORDER BY created_at)
  INTO v_summary
  FROM public.work_order_parts
  WHERE requisition_id = p_requisition_id;

  -- Temporarily update only parts_used directly (safe for tech as it's a Maintenance field)
  UPDATE public.maintenance_requisitions
  SET parts_used = COALESCE(v_summary, '')
  WHERE id = p_requisition_id;

  RETURN jsonb_build_object(
    'ok', true,
    'parts_used', COALESCE(v_summary, ''),
    'count', COALESCE(array_length(v_requested_ids, 1), 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_work_order_parts(UUID, JSONB, TEXT) TO authenticated;

-- ============================================================================
-- 7. PUBLIC RPC: SAFE ASSET QR SUMMARY (NO LOGIN, NO PRIVATE PII/SIGNATURES)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_public_asset_summary(p_asset_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_asset JSONB;
  v_line JSONB;
  v_plant JSONB;
  v_history JSONB;
  v_stats JSONB;
BEGIN
  SELECT to_jsonb(a.*) INTO v_asset FROM public.assets a WHERE a.id = p_asset_id;
  IF v_asset IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT to_jsonb(l.*) INTO v_line
  FROM public.lines l
  WHERE l.id = (v_asset->>'line_id')::UUID;

  IF v_line IS NOT NULL THEN
    SELECT to_jsonb(p.*) INTO v_plant
    FROM public.plants p
    WHERE p.id = (v_line->>'plant_id')::UUID;
  END IF;

  -- Sanitized recent history (no personal emails, signatures, or phone data)
  SELECT COALESCE(jsonb_agg(row_to_json(h)), '[]'::jsonb) INTO v_history
  FROM (
    SELECT
      requisition_no,
      work_order_no,
      req_date,
      maintenance_type,
      priority_level,
      fault_description,
      status,
      repair_time_minutes,
      total_downtime_minutes,
      opened_at,
      completed_at
    FROM public.maintenance_requisitions
    WHERE asset_id = p_asset_id
    ORDER BY opened_at DESC
    LIMIT 10
  ) h;

  SELECT jsonb_build_object(
    'total_requests', COUNT(*),
    'open_requests', COUNT(*) FILTER (WHERE status <> 'Completed'),
    'completed_requests', COUNT(*) FILTER (WHERE status = 'Completed'),
    'failure_count', COUNT(*) FILTER (WHERE status = 'Completed' AND maintenance_type IN ('Breakdown / Emergency', 'Corrective')),
    'avg_repair_time_minutes', ROUND(AVG(repair_time_minutes) FILTER (WHERE status = 'Completed')::numeric, 2),
    'avg_mttf_minutes', ROUND(AVG(time_since_last_failure_minutes) FILTER (WHERE status = 'Completed' AND time_since_last_failure_minutes IS NOT NULL)::numeric, 2)
  ) INTO v_stats
  FROM public.maintenance_requisitions
  WHERE asset_id = p_asset_id;

  RETURN jsonb_build_object(
    'asset', v_asset,
    'line', v_line,
    'plant', v_plant,
    'stats', v_stats,
    'recent_history', v_history
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_asset_summary(UUID) TO anon, authenticated;

-- Also provide a safe RPC for public asset dropdown on /request (no login)
CREATE OR REPLACE FUNCTION public.get_public_asset_list()
RETURNS TABLE (
  id UUID,
  asset_no TEXT,
  name TEXT,
  asset_type TEXT,
  line_id UUID,
  line_name TEXT,
  plant_id UUID,
  plant_name TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.id,
    a.asset_no,
    a.name,
    a.asset_type,
    l.id AS line_id,
    l.name AS line_name,
    p.id AS plant_id,
    p.name AS plant_name
  FROM public.assets a
  LEFT JOIN public.lines l ON l.id = a.line_id
  LEFT JOIN public.plants p ON p.id = l.plant_id
  ORDER BY a.name;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_asset_list() TO anon, authenticated;

-- Public helper to list active technician names for engineer assignment UI
CREATE OR REPLACE FUNCTION public.get_technician_options()
RETURNS TABLE (id UUID, full_name TEXT, email TEXT, job_title TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id, full_name, email, job_title
  FROM public.profiles
  WHERE role IN ('technician', 'engineer') AND is_active = TRUE
  ORDER BY full_name, email;
$$;

GRANT EXECUTE ON FUNCTION public.get_technician_options() TO authenticated;

-- ============================================================================
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_order_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_order_status_logs ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS profiles_select_own_or_mgr ON public.profiles;
CREATE POLICY profiles_select_own_or_mgr ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS profiles_admin_write ON public.profiles;
CREATE POLICY profiles_admin_write ON public.profiles
  FOR ALL TO authenticated
  USING (public.auth_role() = 'admin')
  WITH CHECK (public.auth_role() = 'admin');

-- PLANTS / LINES / ASSETS (Public READ for QR scanning without login)
DROP POLICY IF EXISTS plants_public_read ON public.plants;
CREATE POLICY plants_public_read ON public.plants
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS plants_mgr_write ON public.plants;
CREATE POLICY plants_mgr_write ON public.plants
  FOR ALL TO authenticated
  USING (public.is_engineer_or_admin())
  WITH CHECK (public.is_engineer_or_admin());

DROP POLICY IF EXISTS lines_public_read ON public.lines;
CREATE POLICY lines_public_read ON public.lines
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS lines_mgr_write ON public.lines;
CREATE POLICY lines_mgr_write ON public.lines
  FOR ALL TO authenticated
  USING (public.is_engineer_or_admin())
  WITH CHECK (public.is_engineer_or_admin());

DROP POLICY IF EXISTS assets_public_read ON public.assets;
CREATE POLICY assets_public_read ON public.assets
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS assets_mgr_write ON public.assets;
CREATE POLICY assets_mgr_write ON public.assets
  FOR ALL TO authenticated
  USING (public.is_engineer_or_admin())
  WITH CHECK (public.is_engineer_or_admin());

-- PARTS & STOCK LOGS
DROP POLICY IF EXISTS parts_staff_read ON public.parts;
CREATE POLICY parts_staff_read ON public.parts
  FOR SELECT TO authenticated
  USING (public.is_staff());

DROP POLICY IF EXISTS parts_mgr_write ON public.parts;
CREATE POLICY parts_mgr_write ON public.parts
  FOR ALL TO authenticated
  USING (public.is_engineer_or_admin())
  WITH CHECK (public.is_engineer_or_admin());

DROP POLICY IF EXISTS stock_logs_staff_read ON public.stock_logs;
CREATE POLICY stock_logs_staff_read ON public.stock_logs
  FOR SELECT TO authenticated
  USING (public.is_staff());

DROP POLICY IF EXISTS stock_logs_mgr_insert ON public.stock_logs;
CREATE POLICY stock_logs_mgr_insert ON public.stock_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_engineer_or_admin());

-- MAINTENANCE REQUISITIONS
-- Public (anon) & Requestors can INSERT new requests ONLY (no SELECT/UPDATE/DELETE)
DROP POLICY IF EXISTS req_public_insert ON public.maintenance_requisitions;
CREATE POLICY req_public_insert ON public.maintenance_requisitions
  FOR INSERT TO anon, authenticated
  WITH CHECK (status = 'Open');

DROP POLICY IF EXISTS req_staff_select ON public.maintenance_requisitions;
CREATE POLICY req_staff_select ON public.maintenance_requisitions
  FOR SELECT TO authenticated
  USING (public.is_staff());

DROP POLICY IF EXISTS req_mgr_update ON public.maintenance_requisitions;
CREATE POLICY req_mgr_update ON public.maintenance_requisitions
  FOR UPDATE TO authenticated
  USING (public.is_engineer_or_admin())
  WITH CHECK (public.is_engineer_or_admin());

DROP POLICY IF EXISTS req_tech_update ON public.maintenance_requisitions;
CREATE POLICY req_tech_update ON public.maintenance_requisitions
  FOR UPDATE TO authenticated
  USING (public.auth_role() = 'technician' AND status <> 'Completed')
  WITH CHECK (public.auth_role() = 'technician');

DROP POLICY IF EXISTS req_mgr_delete ON public.maintenance_requisitions;
CREATE POLICY req_mgr_delete ON public.maintenance_requisitions
  FOR DELETE TO authenticated
  USING (public.is_engineer_or_admin());

-- WORK ORDER PARTS (writes go through sync_work_order_parts RPC)
DROP POLICY IF EXISTS wop_staff_select ON public.work_order_parts;
CREATE POLICY wop_staff_select ON public.work_order_parts
  FOR SELECT TO authenticated
  USING (public.is_staff());

DROP POLICY IF EXISTS wop_mgr_all ON public.work_order_parts;
CREATE POLICY wop_mgr_all ON public.work_order_parts
  FOR ALL TO authenticated
  USING (public.is_engineer_or_admin())
  WITH CHECK (public.is_engineer_or_admin());

-- WORK ORDER STATUS LOGS
DROP POLICY IF EXISTS wosl_staff_select ON public.work_order_status_logs;
CREATE POLICY wosl_staff_select ON public.work_order_status_logs
  FOR SELECT TO authenticated
  USING (public.is_staff());

-- ============================================================================
-- 9. STORAGE BUCKETS & POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'asset-files',
  'asset-files',
  true,
  10485760, -- 10 MB
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 10485760;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'maintenance-evidence',
  'maintenance-evidence',
  true,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 5242880;

-- Storage policies for asset-files
DROP POLICY IF EXISTS asset_files_public_read ON storage.objects;
CREATE POLICY asset_files_public_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'asset-files');

DROP POLICY IF EXISTS asset_files_mgr_write ON storage.objects;
CREATE POLICY asset_files_mgr_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'asset-files' AND public.is_engineer_or_admin());

DROP POLICY IF EXISTS asset_files_mgr_delete ON storage.objects;
CREATE POLICY asset_files_mgr_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'asset-files' AND public.is_engineer_or_admin());

-- Storage policies for maintenance-evidence
DROP POLICY IF EXISTS maint_evidence_public_read ON storage.objects;
CREATE POLICY maint_evidence_public_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'maintenance-evidence');

-- Requestors (no login) and staff can upload breakdown photos into before/*
DROP POLICY IF EXISTS maint_evidence_before_upload ON storage.objects;
CREATE POLICY maint_evidence_before_upload ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    bucket_id = 'maintenance-evidence'
    AND (storage.foldername(name))[1] = 'before'
  );

-- Only staff (Technician / Engineer / Admin) can upload after/* evidence photos
DROP POLICY IF EXISTS maint_evidence_after_upload ON storage.objects;
CREATE POLICY maint_evidence_after_upload ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'maintenance-evidence'
    AND (storage.foldername(name))[1] = 'after'
    AND public.is_staff()
  );

DROP POLICY IF EXISTS maint_evidence_mgr_delete ON storage.objects;
CREATE POLICY maint_evidence_mgr_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'maintenance-evidence'
    AND public.is_engineer_or_admin()
  );

-- ============================================================================
-- 10. INITIAL ADMIN PROMOTION (RUN SEPARATELY AFTER CREATING YOUR USER!)
-- Replace 'your-admin@company.com' with your own Supabase Auth email:
--
--   UPDATE public.profiles
--   SET role = 'admin', full_name = 'System Administrator', is_active = true
--   WHERE email = 'your-admin@company.com';
--
-- Or if the user existed before running this migration:
--
--   INSERT INTO public.profiles (id, email, full_name, role, is_active)
--   SELECT id, email, split_part(email, '@', 1), 'admin', true
--   FROM auth.users
--   WHERE email = 'your-admin@company.com'
--   ON CONFLICT (id) DO UPDATE SET role = 'admin', is_active = true;
-- ============================================================================
