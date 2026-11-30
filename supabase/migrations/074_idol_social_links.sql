-- =============================================================================
-- Idol Rhythm — 074 藝人官方社群連結（藝人主頁豐富化 PR 3）
--
-- 內容：
--   1. idols 加 4 個可空欄位：instagram_url、youtube_url、x_url、official_site_url。
--   2. CHECK：只接受對應平台正式網域的 https 網址（和 src/lib/socialLinks.ts 同一套規則）。
--   3. 欄位層級 GRANT UPDATE 給 authenticated（實際能否寫入仍由既有
--      "idols: admin_users update basic info" RLS 政策限制為 admin）。
--   anon 讀取：009 已經 GRANT SELECT ON public.idols TO anon（整表），新欄位自動可讀。
--
-- 可重跑：ADD COLUMN IF NOT EXISTS、DROP CONSTRAINT IF EXISTS 後再 ADD。
-- 不動任何既有資料（新欄位全部是 NULL）。
-- ⚠️ 由 Dave 在 Supabase SQL Editor（idol 專案 rdrthazsonkefggedbjr）手動執行，不是 tgbot。
-- =============================================================================

BEGIN;

ALTER TABLE public.idols
  ADD COLUMN IF NOT EXISTS instagram_url     text,
  ADD COLUMN IF NOT EXISTS youtube_url       text,
  ADD COLUMN IF NOT EXISTS x_url             text,
  ADD COLUMN IF NOT EXISTS official_site_url text;

ALTER TABLE public.idols DROP CONSTRAINT IF EXISTS idols_instagram_url_check;
ALTER TABLE public.idols ADD CONSTRAINT idols_instagram_url_check CHECK (
  instagram_url IS NULL OR (
    char_length(instagram_url) <= 300
    AND instagram_url ~ '^https://(www\.)?instagram\.com/[A-Za-z0-9._]{1,30}/?$'
  )
);

ALTER TABLE public.idols DROP CONSTRAINT IF EXISTS idols_youtube_url_check;
ALTER TABLE public.idols ADD CONSTRAINT idols_youtube_url_check CHECK (
  youtube_url IS NULL OR (
    char_length(youtube_url) <= 300
    AND youtube_url ~ '^https://(www\.)?youtube\.com/(@[A-Za-z0-9._-]{3,30}|channel/UC[A-Za-z0-9_-]{22}|c/[A-Za-z0-9._-]{1,100}|user/[A-Za-z0-9._-]{1,100})/?$'
  )
);

ALTER TABLE public.idols DROP CONSTRAINT IF EXISTS idols_x_url_check;
ALTER TABLE public.idols ADD CONSTRAINT idols_x_url_check CHECK (
  x_url IS NULL OR (
    char_length(x_url) <= 300
    AND x_url ~ '^https://(www\.)?(x|twitter)\.com/[A-Za-z0-9_]{1,15}/?$'
  )
);

ALTER TABLE public.idols DROP CONSTRAINT IF EXISTS idols_official_site_url_check;
ALTER TABLE public.idols ADD CONSTRAINT idols_official_site_url_check CHECK (
  official_site_url IS NULL OR (
    char_length(official_site_url) <= 300
    AND official_site_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^[:space:]<>"'']*)?$'
  )
);

COMMENT ON COLUMN public.idols.instagram_url     IS '074: 官方 Instagram（只收官方網站或平台認證的帳號）';
COMMENT ON COLUMN public.idols.youtube_url       IS '074: 官方 YouTube 頻道';
COMMENT ON COLUMN public.idols.x_url             IS '074: 官方 X（Twitter）帳號';
COMMENT ON COLUMN public.idols.official_site_url IS '074: 官方網站';

GRANT UPDATE (instagram_url, youtube_url, x_url, official_site_url) ON public.idols TO authenticated;

COMMIT;
