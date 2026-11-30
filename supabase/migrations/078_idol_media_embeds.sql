-- =============================================================================
-- Idol Rhythm — 078 藝人頁「官方動態」照片牆：嵌入官方貼文（藝人主頁豐富化 PR 6）
--
-- 內容：
--   新表 public.idol_media_embeds：每則官方貼文一列，**只存貼文網址，不存圖片、縮圖、標題或任何平台回傳內容**：
--     idol_id、platform（instagram／youtube／x）、post_url（統一格式，見下）、
--     sort_order（顯示順序）、is_active（false＝下架，前台不顯示）、
--     added_by（新增的管理員，預設 auth.uid()；API 一律讀不到這欄）、created_at／updated_at。
--   post_url 統一格式（程式 src/lib/idolEmbeds.ts 先轉好；這裡 CHECK 再擋一次）：
--     instagram：https://www.instagram.com/{帳號}/p/{代碼}/ 或 /reel/{代碼}/（網址裡要有帳號，才能比對是不是官方帳號）
--     youtube  ：https://www.youtube.com/watch?v={11 碼影片 ID}
--     x        ：https://x.com/{帳號}/status/{數字 ID}
--   官方帳號檢查（觸發器 trg_idol_media_embeds_official_account，新增或改網址時檢查）：
--     instagram／x：網址裡的帳號必須等於該藝人在 074 填的 instagram_url／x_url 帳號（不分大小寫）。
--     youtube：該藝人必須已填 074 的 youtube_url（影片網址看不出頻道；頻道比對由後台存檔時向 YouTube 官方 oEmbed 確認）。
--     沒填對應的官方帳號就不能新增該平台的貼文。
--   注意：這裡只能比對「網址字串裡的帳號」，擋得住誤貼、擋不住刻意偽造（IG／X 換掉網址裡的帳號仍會顯示同一則貼文）。
--     X、YouTube 另由後台存檔時向平台官方 oEmbed 確認真正的作者；IG 沒有免金鑰的確認方式，靠管理員把關。
--
-- 權限：
--   - RLS 開啟。
--   - 讀：anon／authenticated 只讀得到「上架中（is_active）」且「所屬藝人上架中」的列；
--         admin（admin_users.is_active）讀得到全部。
--   - 寫：只有 admin（admin_users.is_active）能新增／修改／刪除。
--   - 表權限：先 REVOKE ALL（蓋掉 Supabase 對新表的預設授權，含 service_role），再只給
--       anon：SELECT（指定欄位，不含 added_by）
--       authenticated：SELECT（指定欄位，不含 added_by）、INSERT（指定欄位）、UPDATE（只有 sort_order／is_active；網址要改就刪掉重加）、DELETE
--   - 觸發器函式：SECURITY INVOKER（以呼叫者身分讀 idols，不提權）、search_path = ''、所有物件寫完整名稱；
--     不給任何角色直接 EXECUTE（觸發器不需要）。
--
-- 可重跑：CREATE TABLE IF NOT EXISTS、CREATE OR REPLACE FUNCTION、DROP … IF EXISTS 後再建、REVOKE 後再 GRANT。
-- 不動 idols 或任何既有表。
-- ⚠️ 由 Dave 在 Supabase SQL Editor（idol 專案 rdrthazsonkefggedbjr）手動執行，不是 tgbot。PR merge ≠ 已套用。
-- 依賴：001（idols、set_updated_at）、002（admin_users）、074（idols 的 instagram_url／youtube_url／x_url）。
-- 和 075、076、077 互不相依。
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.idol_media_embeds (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  idol_id     uuid        NOT NULL REFERENCES public.idols (id) ON DELETE CASCADE,
  platform    text        NOT NULL,
  post_url    text        NOT NULL,
  sort_order  smallint    NOT NULL DEFAULT 0,
  is_active   boolean     NOT NULL DEFAULT true,
  added_by    uuid        DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT idol_media_embeds_platform_check CHECK (platform IN ('instagram', 'youtube', 'x')),
  CONSTRAINT idol_media_embeds_post_url_check CHECK (
    char_length(post_url) <= 200 AND (
      (platform = 'instagram' AND post_url ~ '^https://www\.instagram\.com/[A-Za-z0-9._]{1,30}/(p|reel)/[A-Za-z0-9_-]{5,40}/$')
      OR (platform = 'youtube' AND post_url ~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$')
      OR (platform = 'x' AND post_url ~ '^https://x\.com/[A-Za-z0-9_]{1,15}/status/[0-9]{5,25}$')
    )
  ),
  CONSTRAINT idol_media_embeds_sort_order_check CHECK (sort_order BETWEEN 0 AND 999),
  CONSTRAINT idol_media_embeds_idol_post_key UNIQUE (idol_id, post_url)
);

COMMENT ON TABLE public.idol_media_embeds IS
  '078: official social posts embedded on idol pages (URL only; no images, thumbnails or oEmbed responses are stored). Posts must belong to the idol''s official account from 074. Public reads only active rows of active idols; writes are admin-only.';

DROP TRIGGER IF EXISTS trg_idol_media_embeds_updated_at ON public.idol_media_embeds;
CREATE TRIGGER trg_idol_media_embeds_updated_at
  BEFORE UPDATE ON public.idol_media_embeds
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 官方帳號檢查：網址裡的帳號要等於 074 填的官方帳號
CREATE OR REPLACE FUNCTION public.idol_media_embeds_check_official_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_instagram text;
  v_youtube text;
  v_x text;
  v_found boolean := false;
BEGIN
  SELECT true, i.instagram_url, i.youtube_url, i.x_url
    INTO v_found, v_instagram, v_youtube, v_x
  FROM public.idols i
  WHERE i.id = NEW.idol_id;

  IF NOT coalesce(v_found, false) THEN
    RAISE EXCEPTION 'idol_media_embeds: idol not found' USING ERRCODE = '23514';
  END IF;

  IF NEW.platform = 'instagram' THEN
    IF v_instagram IS NULL
       OR lower(substring(NEW.post_url FROM '^https://www\.instagram\.com/([A-Za-z0-9._]+)/'))
          IS DISTINCT FROM lower(substring(v_instagram FROM '^https://(?:www\.)?instagram\.com/([A-Za-z0-9._]+)/?$')) THEN
      RAISE EXCEPTION 'idol_media_embeds: post is not from the official Instagram account' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.platform = 'x' THEN
    IF v_x IS NULL
       OR lower(substring(NEW.post_url FROM '^https://x\.com/([A-Za-z0-9_]+)/'))
          IS DISTINCT FROM lower(substring(v_x FROM '^https://(?:www\.)?(?:x|twitter)\.com/([A-Za-z0-9_]+)/?$')) THEN
      RAISE EXCEPTION 'idol_media_embeds: post is not from the official X account' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.platform = 'youtube' THEN
    IF v_youtube IS NULL THEN
      RAISE EXCEPTION 'idol_media_embeds: official YouTube channel is not set' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.idol_media_embeds_check_official_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.idol_media_embeds_check_official_account() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_idol_media_embeds_official_account ON public.idol_media_embeds;
CREATE TRIGGER trg_idol_media_embeds_official_account
  BEFORE INSERT OR UPDATE OF idol_id, platform, post_url ON public.idol_media_embeds
  FOR EACH ROW EXECUTE FUNCTION public.idol_media_embeds_check_official_account();

ALTER TABLE public.idol_media_embeds ENABLE ROW LEVEL SECURITY;

-- 公開讀：上架中的貼文，且所屬藝人上架中
DROP POLICY IF EXISTS "idol_media_embeds: public read active" ON public.idol_media_embeds;
CREATE POLICY "idol_media_embeds: public read active"
  ON public.idol_media_embeds
  FOR SELECT
  TO anon, authenticated
  USING (
    is_active = true
    AND EXISTS (SELECT 1 FROM public.idols i WHERE i.id = idol_media_embeds.idol_id AND i.is_active = true)
  );

-- admin：讀寫全部
DROP POLICY IF EXISTS "idol_media_embeds: admin_users select" ON public.idol_media_embeds;
CREATE POLICY "idol_media_embeds: admin_users select"
  ON public.idol_media_embeds
  FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.is_active = true));

DROP POLICY IF EXISTS "idol_media_embeds: admin_users insert" ON public.idol_media_embeds;
CREATE POLICY "idol_media_embeds: admin_users insert"
  ON public.idol_media_embeds
  FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.is_active = true));

DROP POLICY IF EXISTS "idol_media_embeds: admin_users update" ON public.idol_media_embeds;
CREATE POLICY "idol_media_embeds: admin_users update"
  ON public.idol_media_embeds
  FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.is_active = true))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.is_active = true));

DROP POLICY IF EXISTS "idol_media_embeds: admin_users delete" ON public.idol_media_embeds;
CREATE POLICY "idol_media_embeds: admin_users delete"
  ON public.idol_media_embeds
  FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.is_active = true));

-- 表權限：先全部收回（Supabase 對新表預設全開），再只給需要的
REVOKE ALL ON TABLE public.idol_media_embeds FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (id, idol_id, platform, post_url, sort_order, is_active, created_at, updated_at)
  ON TABLE public.idol_media_embeds TO anon, authenticated;
GRANT INSERT (idol_id, platform, post_url, sort_order, is_active)
  ON TABLE public.idol_media_embeds TO authenticated;
GRANT UPDATE (sort_order, is_active)
  ON TABLE public.idol_media_embeds TO authenticated;
GRANT DELETE ON TABLE public.idol_media_embeds TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
