-- ====================================================================
-- SKEMA LENGKAP & FIX MIGRASI DATABASE DUPOIN (PostgreSQL / Supabase)
-- ====================================================================
-- Aman dijalankan berulang kali (idempotent).
-- Sudah memperbaiki:
-- 1. Kolom `id` bertipe TEXT (cocok dengan ID 'user-...' & UUID Auth)
-- 2. Menambahkan kolom yang hilang jika tabel `profiles` lama sudah ada
-- 3. Default saldo user baru selalu 0.00
-- 4. Grant akses + RLS policy lengkap untuk `anon` & `authenticated`
-- 5. Trigger opsional sinkronisasi otomatis dari `auth.users` -> `profiles`
-- 6. Function `admin_add_balance` (+ notifikasi "Deposit Berhasil sejumlah Rp ...")
-- 7. Tabel `trade_history` untuk Win/Loss & Amount perdagangan
-- 8. Reload schema cache PostgREST
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. TABEL PROFILES (Semua Data User)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id TEXT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL DEFAULT '',
    full_name VARCHAR(255) NOT NULL DEFAULT '',
    username VARCHAR(100),
    phone_number VARCHAR(50),
    is_admin BOOLEAN DEFAULT FALSE,
    is_verified BOOLEAN DEFAULT TRUE,
    balance NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    saved_bank_accounts JSONB DEFAULT '[]'::jsonb,
    profile_picture_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Pastikan semua kolom ada jika tabel `profiles` lama sudah dibuat sebelumnya
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email VARCHAR(255);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password VARCHAR(255) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name VARCHAR(255) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username VARCHAR(100);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS balance NUMERIC(18, 2) DEFAULT 0.00;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS saved_bank_accounts JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS profile_picture_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Pastikan default saldo selalu 0
ALTER TABLE public.profiles ALTER COLUMN balance SET DEFAULT 0.00;

-- Indeks pencarian login
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles(phone_number);
CREATE INDEX IF NOT EXISTS idx_profiles_username ON public.profiles(LOWER(username));

-- --------------------------------------------------------------------
-- 2. TABEL PENDUKUNG (Transaksi, Notifikasi, Rekening, Riwayat Trade)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type VARCHAR(20) NOT NULL, -- 'DEPOSIT', 'WITHDRAWAL', 'TRANSFER'
    amount NUMERIC(18, 2) NOT NULL,
    status VARCHAR(20) DEFAULT 'PENDING', -- 'PENDING', 'SUCCESS', 'FAILED', 'REJECTED'
    date TIMESTAMPTZ DEFAULT NOW(),
    method VARCHAR(50),
    bank_or_ewallet_name VARCHAR(100),
    account_number VARCHAR(100),
    account_holder_name VARCHAR(150),
    recipient_email VARCHAR(255),
    proof_image_url TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id TEXT NOT NULL,
    message TEXT NOT NULL,
    date TIMESTAMPTZ DEFAULT NOW(),
    read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_date ON public.notifications(date DESC);

CREATE TABLE IF NOT EXISTS public.company_bank_info (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    bank_name VARCHAR(100) NOT NULL,
    account_number VARCHAR(100) NOT NULL,
    account_holder_name VARCHAR(150) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.trade_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    date TIMESTAMPTZ DEFAULT NOW(),
    market VARCHAR(50) NOT NULL,
    trx VARCHAR(10) NOT NULL, -- 'BUY', 'SELL'
    package VARCHAR(50) DEFAULT '10 Second',
    amount NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
    rate_stake NUMERIC(18, 8) DEFAULT 0.00000000,
    rate_end NUMERIC(18, 8) DEFAULT 0.00000000,
    status VARCHAR(20) DEFAULT 'Pending', -- 'Win', 'Loss', 'Pending'
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trade_history_user_id ON public.trade_history(user_id);
CREATE INDEX IF NOT EXISTS idx_trade_history_date ON public.trade_history(date DESC);

-- --------------------------------------------------------------------
-- 3. TRIGGER OTOMATIS UPDATED_AT
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_profiles_updated_at ON public.profiles;
CREATE TRIGGER trigger_profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.handle_updated_at();

-- --------------------------------------------------------------------
-- 4. TRIGGER SINKRONISASI `auth.users` -> `public.profiles`
--    (Agar user yang daftar lewat Supabase Auth juga otomatis muncul)
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (
        id,
        email,
        password,
        full_name,
        username,
        phone_number,
        is_admin,
        is_verified,
        balance,
        saved_bank_accounts,
        created_at
    ) VALUES (
        NEW.id::text,
        NEW.email,
        '',
        COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
        split_part(NEW.email, '@', 1),
        COALESCE(NEW.phone, ''),
        FALSE,
        TRUE,
        0.00,
        '[]'::jsonb,
        NOW()
    )
    ON CONFLICT (email) DO NOTHING;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_auth_user();

-- --------------------------------------------------------------------
-- 5. FUNCTION HELPER: TAMBAH SALDO USER + NOTIFIKASI OTOMATIS
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_add_balance(
    target_user_id TEXT,
    add_amount NUMERIC
)
RETURNS VOID AS $$
DECLARE
    formatted_amount TEXT;
BEGIN
    IF add_amount <= 0 THEN
        RAISE EXCEPTION 'Jumlah penambahan saldo harus lebih besar dari 0';
    END IF;

    UPDATE public.profiles
    SET balance = COALESCE(balance, 0) + add_amount
    WHERE id = target_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User dengan id % tidak ditemukan', target_user_id;
    END IF;

    formatted_amount := replace(to_char(add_amount, 'FM999,999,999,999,999'), ',', '.');

    INSERT INTO public.notifications (id, user_id, message, date, read)
    VALUES (
        'notif-' || floor(extract(epoch from now()) * 1000)::text || '-' || floor(random() * 1000)::text,
        target_user_id,
        'Deposit Berhasil sejumlah Rp ' || formatted_amount,
        NOW(),
        FALSE
    );
END;
$$ LANGUAGE plpgsql;

-- --------------------------------------------------------------------
-- 6. GRANT AKSES & KEBIJAKAN RLS (Agar Insert/Select/Update Tidak Diblokir)
-- --------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON TABLE public.profiles TO anon, authenticated;
GRANT ALL ON TABLE public.transactions TO anon, authenticated;
GRANT ALL ON TABLE public.notifications TO anon, authenticated;
GRANT ALL ON TABLE public.company_bank_info TO anon, authenticated;
GRANT ALL ON TABLE public.trade_history TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_add_balance(TEXT, NUMERIC) TO anon, authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_bank_info ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public access for profiles" ON public.profiles;
CREATE POLICY "Public access for profiles" ON public.profiles
FOR ALL TO anon, authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public access for transactions" ON public.transactions;
CREATE POLICY "Public access for transactions" ON public.transactions
FOR ALL TO anon, authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public access for notifications" ON public.notifications;
CREATE POLICY "Public access for notifications" ON public.notifications
FOR ALL TO anon, authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public access for company_bank_info" ON public.company_bank_info;
CREATE POLICY "Public access for company_bank_info" ON public.company_bank_info
FOR ALL TO anon, authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public access for trade_history" ON public.trade_history;
CREATE POLICY "Public access for trade_history" ON public.trade_history
FOR ALL TO anon, authenticated
USING (true) WITH CHECK (true);

-- --------------------------------------------------------------------
-- 7. DATA AWAL (ADMIN & USER DEMO - SALDO AWAL MEMBER = 0)
-- --------------------------------------------------------------------
INSERT INTO public.profiles (
    id, email, password, full_name, username, phone_number, is_admin, is_verified, balance, saved_bank_accounts
) VALUES
(
    'admin-dupoin-001',
    'admin@dupoin.com',
    'admin123',
    'Admin Dupoin Pro',
    'admin_dupoin',
    '+62 811-9876-5432',
    TRUE,
    TRUE,
    100000000.00,
    '[]'::jsonb
),
(
    'user-demo-001',
    'user@dupoin.com',
    'password123',
    'Trader Dupoin',
    'trader_dupoin',
    '+62 812-3456-7890',
    FALSE,
    TRUE,
    0.00,
    '[]'::jsonb
),
(
    'user-beta-003',
    'betat5713@gmail.com',
    'password123',
    'Beta Trader',
    'betatrader',
    '+62 813-7777-6666',
    FALSE,
    TRUE,
    0.00,
    '[]'::jsonb
)
ON CONFLICT (email) DO UPDATE SET
    password = EXCLUDED.password,
    full_name = EXCLUDED.full_name,
    is_admin = EXCLUDED.is_admin,
    is_verified = EXCLUDED.is_verified;

-- Rekening Admin / Perusahaan Awal
INSERT INTO public.company_bank_info (bank_name, account_number, account_holder_name, is_active)
VALUES
('BCA', '8830192811', 'PT DUPOIN BERJAYA INDONESIA', TRUE),
('MANDIRI', '1270019283741', 'PT DUPOIN BERJAYA INDONESIA', TRUE),
('BRI', '034101002938301', 'PT DUPOIN BERJAYA INDONESIA', TRUE)
ON CONFLICT DO NOTHING;

-- --------------------------------------------------------------------
-- 8. REFRESH SCHEMA CACHE SUPABASE (PostgREST)
-- --------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

-- --------------------------------------------------------------------
-- 9. CONTOH QUERY TAMBAH SALDO USER + NOTIFIKASI:
-- SELECT public.admin_add_balance('user-demo-001', 300000);
-- --------------------------------------------------------------------
