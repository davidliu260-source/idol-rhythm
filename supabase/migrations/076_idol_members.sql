-- =============================================================================
-- Idol Rhythm — 076 藝人成員資料（藝人主頁豐富化 PR 5）
--
-- 內容：
--   新表 public.idol_members：每位成員一列，只放官方公開的舞台資訊：
--     stage_name（藝名，必填）、native_name（原文名）、position（擔當）、
--     birth_date（生日）、nationality（國籍，ISO 3166 兩碼大寫，例 KR）、
--     sort_order（顯示順序）、is_active（false＝已退團／休止，前台不顯示）、
--     source_url（官方來源網址，https）、created_at／updated_at。
--   **刻意沒有任何照片／頭像欄位**：前台成員頭像只用團體色＋字母（自製），不存、不熱連任何照片。
--   不放本名、身高、體重、血型、MBTI。
--
-- 權限：
--   - RLS 開啟。
--   - 讀：anon／authenticated 只讀得到「在籍成員」且「所屬藝人上架中」的列；
--         admin（admin_users.is_active）讀得到全部（含已退團、未上架藝人的成員）。
--   - 寫：只有 admin（admin_users.is_active）能新增／修改／刪除；一般會員與訪客一律不能寫。
--   - 表權限：先 REVOKE ALL（蓋掉 Supabase 對新表的預設授權），再只給
--       anon：SELECT
--       authenticated：SELECT、INSERT（指定欄位）、UPDATE（指定欄位，不含 idol_id／id／時間）、DELETE
--     service_role 也 REVOKE（本功能不用）。
--   - idol_id 外鍵 ON DELETE CASCADE：藝人被刪，成員一起刪。
--
-- 可重跑：CREATE TABLE IF NOT EXISTS、DROP POLICY IF EXISTS 後再建、DROP TRIGGER IF EXISTS 後再建、REVOKE 後再 GRANT。
-- 不動 idols 或任何既有表（member_count 不碰：Super Junior 與 solo 仍維持 NULL）。
-- ⚠️ 由 Dave 在 Supabase SQL Editor（idol 專案 rdrthazsonkefggedbjr）手動執行，不是 tgbot。PR merge ≠ 已套用。
-- 依賴：001（idols、set_updated_at）、002（admin_users）。和 074、075 互不相依。
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.idol_members (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  idol_id      uuid        NOT NULL REFERENCES public.idols (id) ON DELETE CASCADE,
  stage_name   text        NOT NULL,
  native_name  text,
  position     text,
  birth_date   date,
  nationality  text,
  sort_order   smallint    NOT NULL DEFAULT 0,
  is_active    boolean     NOT NULL DEFAULT true,
  source_url   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT idol_members_stage_name_check  CHECK (stage_name = btrim(stage_name) AND char_length(stage_name) BETWEEN 1 AND 60),
  CONSTRAINT idol_members_native_name_check CHECK (native_name IS NULL OR (native_name = btrim(native_name) AND char_length(native_name) BETWEEN 1 AND 60)),
  CONSTRAINT idol_members_position_check    CHECK (position IS NULL OR (position = btrim(position) AND char_length(position) BETWEEN 1 AND 60)),
  CONSTRAINT idol_members_birth_date_check  CHECK (birth_date IS NULL OR birth_date BETWEEN DATE '1940-01-01' AND DATE '2030-12-31'),
  CONSTRAINT idol_members_nationality_check CHECK (nationality IS NULL OR nationality ~ '^[A-Z]{2}$'),
  CONSTRAINT idol_members_sort_order_check  CHECK (sort_order BETWEEN 0 AND 999),
  CONSTRAINT idol_members_source_url_check  CHECK (source_url IS NULL OR (char_length(source_url) <= 300 AND source_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^[:space:]<>"'']*)?$')),
  CONSTRAINT idol_members_idol_stage_name_key UNIQUE (idol_id, stage_name)
);

COMMENT ON TABLE public.idol_members IS
  '076: official public stage info for group members (stage name, native name, position, birth date, nationality). No photos by design. Public reads only active members of active idols; writes are admin-only.';

DROP TRIGGER IF EXISTS trg_idol_members_updated_at ON public.idol_members;
CREATE TRIGGER trg_idol_members_updated_at
  BEFORE UPDATE ON public.idol_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.idol_members ENABLE ROW LEVEL SECURITY;

-- 讀：訪客與一般會員只看在籍成員、且所屬藝人上架中（子查詢照 idols 自己的 RLS）
DROP POLICY IF EXISTS "idol_members: public read active" ON public.idol_members;
CREATE POLICY "idol_members: public read active"
  ON public.idol_members
  FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (SELECT 1 FROM public.idols i WHERE i.id = idol_members.idol_id AND i.is_active = true)
  );

-- admin：讀寫全部
DROP POLICY IF EXISTS "idol_members: admin_users select" ON public.idol_members;
CREATE POLICY "idol_members: admin_users select"
  ON public.idol_members
  FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid() AND a.is_active = true));

DROP POLICY IF EXISTS "idol_members: admin_users insert" ON public.idol_members;
CREATE POLICY "idol_members: admin_users insert"
  ON public.idol_members
  FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid() AND a.is_active = true));

DROP POLICY IF EXISTS "idol_members: admin_users update" ON public.idol_members;
CREATE POLICY "idol_members: admin_users update"
  ON public.idol_members
  FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid() AND a.is_active = true))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid() AND a.is_active = true));

DROP POLICY IF EXISTS "idol_members: admin_users delete" ON public.idol_members;
CREATE POLICY "idol_members: admin_users delete"
  ON public.idol_members
  FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid() AND a.is_active = true));

-- 表權限：先全部收回，再只給需要的
REVOKE ALL ON TABLE public.idol_members FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.idol_members TO anon, authenticated;
GRANT INSERT (idol_id, stage_name, native_name, position, birth_date, nationality, sort_order, is_active, source_url)
  ON TABLE public.idol_members TO authenticated;
GRANT UPDATE (stage_name, native_name, position, birth_date, nationality, sort_order, is_active, source_url)
  ON TABLE public.idol_members TO authenticated;
GRANT DELETE ON TABLE public.idol_members TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
