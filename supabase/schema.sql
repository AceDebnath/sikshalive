-- ============================================================================
-- EdTech Live-Batch Platform — Complete Supabase PostgreSQL Schema & RLS
-- Designed for 5,000+ students on Supabase Free Tier + Cloudflare Pages
-- ============================================================================

-- Enable pgcrypto for gen_random_uuid() if not already enabled
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. TABLES & CONSTRAINTS
-- ============================================================================

-- 1.1 Profiles (extends auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text UNIQUE NOT NULL,
  phone text NOT NULL,
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'student')),
  active_session_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1.2 Batches (publicly readable when published)
CREATE TABLE IF NOT EXISTS public.batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  short_description text,
  full_description text,
  syllabus jsonb NOT NULL DEFAULT '[]'::jsonb,
  price_inr integer NOT NULL CHECK (price_inr >= 0),
  thumbnail_url text,
  schedule_text text,
  is_published boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1.3 Batch Secrets (STRICTLY protected: only admins or approved enrollees)
CREATE TABLE IF NOT EXISTS public.batch_secrets (
  batch_id uuid PRIMARY KEY REFERENCES public.batches(id) ON DELETE CASCADE,
  youtube_live_id text CHECK (
    youtube_live_id IS NULL
    OR youtube_live_id = ''
    OR char_length(youtube_live_id) = 11
  ),
  is_live_now boolean NOT NULL DEFAULT false
);

-- 1.4 Enrollments (0% fee UPI UTR verification + optional gateway order ID)
CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  amount_paid integer NOT NULL CHECK (amount_paid >= 0),
  utr_number text UNIQUE NOT NULL CHECK (utr_number ~ '^[A-Za-z0-9]{10,22}$'),
  payment_gateway_order_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT enrollments_user_batch_unique UNIQUE (user_id, batch_id)
);

-- 1.5 Announcements & Study Notes (STRICTLY protected: replaces WhatsApp groups)
CREATE TABLE IF NOT EXISTS public.announcements_and_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('announcement', 'note')),
  title text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1.6 Lecture Sessions (Daily class schedule, recordings, materials)
CREATE TABLE IF NOT EXISTS public.lecture_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  session_number int NOT NULL,
  scheduled_at timestamptz NOT NULL,
  duration_minutes int NOT NULL DEFAULT 180,
  youtube_live_id text CHECK (
    youtube_live_id IS NULL
    OR youtube_live_id = ''
    OR char_length(youtube_live_id) = 11
  ),
  youtube_recording_id text CHECK (
    youtube_recording_id IS NULL
    OR youtube_recording_id = ''
    OR char_length(youtube_recording_id) = 11
  ),
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'live', 'completed', 'cancelled')),
  pdf_notes_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lecture_sessions_batch_number_unique UNIQUE (batch_id, session_number)
);

-- 1.7 Certificates (Course completion certificates with verification)
CREATE TABLE IF NOT EXISTS public.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  certificate_number text UNIQUE NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  criteria_json jsonb,
  pdf_url text,
  verified boolean NOT NULL DEFAULT true,
  CONSTRAINT certificates_user_batch_unique UNIQUE (user_id, batch_id)
);

-- ============================================================================
-- 2. INDEXES FOR 5,000+ STUDENTS ON FREE TIER
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_batches_published_created
  ON public.batches (is_published, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_batches_ends_at
  ON public.batches (ends_at) WHERE ends_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_enrollments_user_batch_status
  ON public.enrollments (user_id, batch_id, status);

CREATE INDEX IF NOT EXISTS idx_enrollments_status_created
  ON public.enrollments (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_announcements_batch_created
  ON public.announcements_and_notes (batch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lecture_sessions_batch_number
  ON public.lecture_sessions (batch_id, session_number);

CREATE INDEX IF NOT EXISTS idx_lecture_sessions_scheduled
  ON public.lecture_sessions (batch_id, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_certificates_number
  ON public.certificates (certificate_number);

CREATE INDEX IF NOT EXISTS idx_certificates_user_batch
  ON public.certificates (user_id, batch_id);

-- ============================================================================
-- 3. SECURITY HELPER FUNCTIONS (SECURITY DEFINER to prevent RLS recursion)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_approved_enrollment(target_batch_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.enrollments
    WHERE user_id = auth.uid()
      AND batch_id = target_batch_id
      AND status = 'approved'
  );
$$;

-- Prevent students from escalating their own role via UPDATE on profiles
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can modify user roles.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_role_escalation();

-- Automatically create a profile row when a new auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone, role)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), 'Student'),
    NEW.email,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), ''), '0000000000'),
    'student'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements_and_notes ENABLE ROW LEVEL SECURITY;

-- -------------------- PROFILES --------------------
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_own_student" ON public.profiles;
CREATE POLICY "profiles_insert_own_student"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id AND role = 'student');

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

-- -------------------- BATCHES --------------------
DROP POLICY IF EXISTS "batches_select_published_or_admin" ON public.batches;
CREATE POLICY "batches_select_published_or_admin"
  ON public.batches FOR SELECT
  TO anon, authenticated
  USING (
    is_published = true
    AND is_archived = false
    AND (ends_at IS NULL OR ends_at > now())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "batches_admin_insert" ON public.batches;
CREATE POLICY "batches_admin_insert"
  ON public.batches FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "batches_admin_update" ON public.batches;
CREATE POLICY "batches_admin_update"
  ON public.batches FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "batches_admin_delete" ON public.batches;
CREATE POLICY "batches_admin_delete"
  ON public.batches FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -------------------- BATCH SECRETS --------------------
DROP POLICY IF EXISTS "batch_secrets_select_approved_or_admin" ON public.batch_secrets;
CREATE POLICY "batch_secrets_select_approved_or_admin"
  ON public.batch_secrets FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_approved_enrollment(batch_id)
  );

DROP POLICY IF EXISTS "batch_secrets_admin_insert" ON public.batch_secrets;
CREATE POLICY "batch_secrets_admin_insert"
  ON public.batch_secrets FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "batch_secrets_admin_update" ON public.batch_secrets;
CREATE POLICY "batch_secrets_admin_update"
  ON public.batch_secrets FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "batch_secrets_admin_delete" ON public.batch_secrets;
CREATE POLICY "batch_secrets_admin_delete"
  ON public.batch_secrets FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -------------------- ENROLLMENTS --------------------
DROP POLICY IF EXISTS "enrollments_select_own_or_admin" ON public.enrollments;
CREATE POLICY "enrollments_select_own_or_admin"
  ON public.enrollments FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "enrollments_insert_own_pending" ON public.enrollments;
CREATE POLICY "enrollments_insert_own_pending"
  ON public.enrollments FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.batches b
      WHERE b.id = batch_id
        AND b.is_published = true
        AND b.price_inr = amount_paid
    )
  );

-- Allow admin to approve/reject, or allow a student to resubmit a rejected UTR as pending
DROP POLICY IF EXISTS "enrollments_update_admin_or_resubmit" ON public.enrollments;
CREATE POLICY "enrollments_update_admin_or_resubmit"
  ON public.enrollments FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR (auth.uid() = user_id AND status = 'rejected')
  )
  WITH CHECK (
    public.is_admin()
    OR (auth.uid() = user_id AND status = 'pending')
  );

DROP POLICY IF EXISTS "enrollments_admin_delete" ON public.enrollments;
CREATE POLICY "enrollments_admin_delete"
  ON public.enrollments FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -------------------- ANNOUNCEMENTS & NOTES --------------------
DROP POLICY IF EXISTS "announcements_select_approved_or_admin" ON public.announcements_and_notes;
CREATE POLICY "announcements_select_approved_or_admin"
  ON public.announcements_and_notes FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_approved_enrollment(batch_id)
  );

DROP POLICY IF EXISTS "announcements_admin_insert" ON public.announcements_and_notes;
CREATE POLICY "announcements_admin_insert"
  ON public.announcements_and_notes FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "announcements_admin_update" ON public.announcements_and_notes;
CREATE POLICY "announcements_admin_update"
  ON public.announcements_and_notes FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "announcements_admin_delete" ON public.announcements_and_notes;
CREATE POLICY "announcements_admin_delete"
  ON public.announcements_and_notes FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -------------------- LECTURE SESSIONS --------------------
ALTER TABLE public.lecture_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lecture_sessions_select_enrolled_or_admin" ON public.lecture_sessions;
CREATE POLICY "lecture_sessions_select_enrolled_or_admin"
  ON public.lecture_sessions FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.has_approved_enrollment(batch_id)
  );

DROP POLICY IF EXISTS "lecture_sessions_admin_all" ON public.lecture_sessions;
CREATE POLICY "lecture_sessions_admin_all"
  ON public.lecture_sessions FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -------------------- CERTIFICATES --------------------
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "certificates_select_own_or_admin" ON public.certificates;
CREATE POLICY "certificates_select_own_or_admin"
  ON public.certificates FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_admin()
  );

-- Public verification (no auth required)
DROP POLICY IF EXISTS "certificates_public_verify" ON public.certificates;
CREATE POLICY "certificates_public_verify"
  ON public.certificates FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "certificates_admin_all" ON public.certificates;
CREATE POLICY "certificates_admin_all"
  ON public.certificates FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ============================================================================
-- 5. OPTIONAL SEED DATA (Sample Indian EdTech Batches)
-- ============================================================================

INSERT INTO public.batches (
  slug,
  title,
  short_description,
  full_description,
  syllabus,
  price_inr,
  thumbnail_url,
  schedule_text,
  is_published
)
VALUES
(
  'lakshya-jee-2027-live',
  'Lakshya JEE 2027 Live Batch',
  'Complete Class 12 Physics, Chemistry & Mathematics live classes with daily practice sheets and PYQ marathons.',
  'Designed for serious JEE Main & Advanced 2027 aspirants. Includes live interactive lectures 6 days a week, structured DPP PDFs, chapter-wise test series, and dedicated doubt-solving sessions — all inside one distraction-free classroom.',
  '[
    {"module": "Module 1: Electrostatics & Current Electricity", "topics": ["Coulomb Law & Electric Field", "Gauss Theorem Applications", "Capacitors & Dielectrics", "Kirchhoff Laws & RC Circuits"]},
    {"module": "Module 2: Organic Chemistry Mastery", "topics": ["Haloalkanes & Haloarenes", "Alcohols, Phenols & Ethers", "Aldehydes, Ketones & Carboxylic Acids", "Named Reactions Revision"]},
    {"module": "Module 3: Calculus & Vectors", "topics": ["Continuity & Differentiability", "Definite Integration Properties", "Differential Equations", "3D Geometry & Vector Algebra"]}
  ]'::jsonb,
  2999,
  'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1000&q=80',
  'Mon–Sat • 6:00 PM – 9:00 PM IST',
  true
),
(
  'yakeen-neet-2027-dropper',
  'Yakeen NEET 2027 Dropper Batch',
  'NCERT line-by-line Biology, Physics numericals, and Chemistry mechanisms built for 650+ scores.',
  'A high-intensity live dropper batch tailored for NEET UG 2027. Every lecture maps directly to the latest NTA NCERT syllabus with annotated PDF class notes uploaded immediately after each live session.',
  '[
    {"module": "Module 1: Human Physiology & Genetics", "topics": ["Neural Control & Coordination", "Molecular Basis of Inheritance", "Biotechnology Principles", "NCERT Diagram Drills"]},
    {"module": "Module 2: Physical & Inorganic Chemistry", "topics": ["Chemical Equilibrium & Ionic", "Electrochemistry & Kinetics", "Coordination Compounds", "p-Block & d-Block Trends"]},
    {"module": "Module 3: Mechanics & Modern Physics", "topics": ["Rotational Motion Shortcuts", "Ray & Wave Optics", "Dual Nature & Semiconductors", "10-Year NEET PYQ Sprint"]}
  ]'::jsonb,
  2499,
  'https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&w=1000&q=80',
  'Mon–Sat • 4:00 PM – 7:30 PM IST',
  true
),
(
  'dsa-system-design-cohort',
  'DSA & System Design Live Cohort',
  'Master Data Structures, Algorithms, LLD & HLD for product-based tech interviews in 16 weeks.',
  'Live evening cohort tailored for college students and working engineers targeting top product companies. Covers 250+ curated coding patterns, real-world High-Level Design architectures, and weekly mock interview teardowns.',
  '[
    {"module": "Module 1: Core DSA Patterns", "topics": ["Sliding Window & Two Pointers", "Trees, Graphs & Shortest Paths", "Dynamic Programming Patterns", "Tries & Segment Trees"]},
    {"module": "Module 2: Low-Level Design (LLD)", "topics": ["SOLID Principles & Design Patterns", "Concurrency & Multithreading", "Machine Coding Rounds"]},
    {"module": "Module 3: High-Level System Design", "topics": ["Load Balancing, Caching & Sharding", "Designing Distributed Queues", "Scaling to Millions of Users"]}
  ]'::jsonb,
  4999,
  'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=1000&q=80',
  'Tue, Thu, Sat • 8:30 PM – 10:30 PM IST',
  true
)
ON CONFLICT (slug) DO NOTHING;

-- Promote your first admin account after signing up in the app:
-- UPDATE public.profiles SET role = 'admin' WHERE email = 'founder@youracademy.in';
