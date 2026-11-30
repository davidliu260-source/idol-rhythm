-- =============================================================================
-- Idol Rhythm — 079 熱度防刷：同一帳號取消再追蹤，不能刷高「近 30 天新增」和 rising
--
-- 為什麼
--   取消追蹤會刪掉 user_follows 那一列；再追蹤會新增一列，created_at 變成現在。
--   075 get_idol_fan_stats 的「近 30 天新增」和 rising（近 30 天 > 前一個 30 天）
--   都是看這張表現有列的 created_at，所以同一帳號反覆取消再追蹤就能刷高熱度。
--   （077 已擋住自填 created_at，但擋不住這種刷法。總人數不會被刷高，因為一人一列。）
--   取消追蹤沒留下歷史，資料庫裡也沒有「第一次追蹤」的紀錄，不新增資料就防不了。
--
-- 改什麼
--   1. 新表 public.user_follow_firsts：每位會員對每位藝人只留「第一次追蹤」的時間。
--      取消追蹤不會刪這列；再追蹤也不改時間。
--   2. 觸發器：在 user_follows 新增時，若還沒有首次紀錄就寫入（時間用該列的 created_at）；
--      已有紀錄則不動（ON CONFLICT DO NOTHING）。
--      觸發器函式 SECURITY DEFINER、擁有者 postgres、search_path 為空；
--      不給任何角色直接 EXECUTE。會員不必、也不能寫這張新表（077 的欄位權限不變）。
--   3. 把現有還在追蹤的列回填進去（時間用目前的 created_at）。
--      限制（如實說明）：以前取消再追蹤的歷史已經沒了，回填只能用「現在還在追蹤」的時間，
--      可能已是後來再追蹤的時間。另外，貼上當下已經取消追蹤、之後才追回來的人，
--      會被當成第一次追蹤（每組會員／藝人只會發生一次，舊紀錄已經沒了）。
--      從這次套用之後，新的取消再追蹤就不會再改首次時間。
--   4. CREATE OR REPLACE public.get_idol_fan_stats()：回傳欄位、捨入、少於 10 人留空、
--      只算到台北今天 00:00、熱度只算登入的「想去」、SECURITY DEFINER、空 search_path、
--      擁有者 postgres、只給 anon EXECUTE，全部與 075 相同。
--      唯一差別：近 30 天／前一個 30 天改看 user_follow_firsts.first_followed_at
--      （若缺列，退回用 user_follows.created_at）。總人數仍看目前還在追蹤、且 created_at
--      在 cutoff 之前的列（跟 075 一樣：今天才追蹤的，明天才算進總數）。
--
-- 不改什麼
--   - user_follows 的欄位、RLS policy、SELECT／DELETE、077 的 INSERT 欄位權限（只能寫 user_id、idol_id，不能 UPDATE）。
--   - 網站程式：追蹤、取消追蹤流程不變；藝人頁仍呼叫同一個函式、同一個欄位。
--   - 079 還沒貼之前，網站跟現在完全一樣，不會壞。
--
-- 新表權限
--   - RLS 開啟，沒有任何 policy（一般角色即使有表權限也讀不到；本表不給他們權限）。
--   - 先 REVOKE ALL（蓋掉 Supabase 對新表的預設授權，含 service_role），不再 GRANT。
--     只有擁有者 postgres 和這支 SECURITY DEFINER 觸發器／075 函式會用到。
--   - 會員刪帳號：user_id 參照 auth.users ON DELETE CASCADE，首次紀錄會跟著刪。
--     只取消追蹤（DELETE user_follows）不會刪首次紀錄，這是防刷的重點。
--
-- 可重跑：CREATE TABLE IF NOT EXISTS、CREATE OR REPLACE FUNCTION、DROP TRIGGER IF EXISTS 後再建、
--         REVOKE 後不必再 GRANT、回填 ON CONFLICT DO NOTHING。
-- ⚠️ 由 Dave 在 Supabase SQL Editor（idol 專案 rdrthazsonkefggedbjr）手動執行，不是 tgbot。PR merge ≠ 已套用。
-- 依賴：001（idols、user_follows）、075（本函式）、077（已套用；本 migration 不改它的權限）。
-- 和 076（成員資料）、078（官方動態）、080（收藏與提醒欄位收緊）互不相依，先後都可以。
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_follow_firsts (
  user_id            uuid        NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  idol_id            uuid        NOT NULL REFERENCES public.idols (id) ON DELETE CASCADE,
  first_followed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idol_id)
);

COMMENT ON TABLE public.user_follow_firsts IS
  '079: first time each member followed each idol. Survives unfollow; never updated on refollow.';

ALTER TABLE public.user_follow_firsts OWNER TO postgres;
ALTER TABLE public.user_follow_firsts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_follow_firsts FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tg_user_follows_record_first()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $tg$
BEGIN
  INSERT INTO public.user_follow_firsts (user_id, idol_id, first_followed_at)
  VALUES (NEW.user_id, NEW.idol_id, NEW.created_at)
  ON CONFLICT (user_id, idol_id) DO NOTHING;
  RETURN NEW;
END;
$tg$;

ALTER FUNCTION public.tg_user_follows_record_first() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.tg_user_follows_record_first() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_user_follows_record_first ON public.user_follows;
CREATE TRIGGER trg_user_follows_record_first
  AFTER INSERT ON public.user_follows
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_user_follows_record_first();

INSERT INTO public.user_follow_firsts (user_id, idol_id, first_followed_at)
SELECT f.user_id, f.idol_id, f.created_at
FROM public.user_follows f
ON CONFLICT (user_id, idol_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_idol_fan_stats()
RETURNS TABLE (idol_slug text, follower_count_rounded integer, heat_tier text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH today AS (
    SELECT (pg_catalog.now() AT TIME ZONE 'Asia/Taipei')::pg_catalog.date AS d,
           -- 台北今天 00:00（timestamptz）
           (pg_catalog.date_trunc('day', pg_catalog.now() AT TIME ZONE 'Asia/Taipei') AT TIME ZONE 'Asia/Taipei') AS cutoff
  ),
  active AS (
    SELECT i.id, i.slug
    FROM public.idols i
    WHERE i.is_active = true
  ),
  follows AS (
    SELECT x.idol_id,
           pg_catalog.count(*)::integer AS total,
           (pg_catalog.count(*) FILTER (WHERE x.origin_at >= t.cutoff - interval '30 days'
                                          AND x.origin_at <  t.cutoff))::integer AS recent,
           (pg_catalog.count(*) FILTER (WHERE x.origin_at >= t.cutoff - interval '60 days'
                                          AND x.origin_at <  t.cutoff - interval '30 days'))::integer AS previous
    FROM (
      SELECT f.idol_id,
             f.created_at,
             COALESCE(ff.first_followed_at, f.created_at) AS origin_at
      FROM public.user_follows f
      LEFT JOIN public.user_follow_firsts ff
        ON ff.user_id = f.user_id AND ff.idol_id = f.idol_id
    ) x
    CROSS JOIN today t
    WHERE x.created_at < t.cutoff
    GROUP BY x.idol_id
  ),
  wants AS (
    SELECT e.idol_id, pg_catalog.count(*)::integer AS upcoming_wants
    FROM public.event_wants w
    JOIN public.events e ON e.id = w.event_id
    CROSS JOIN today t
    WHERE w.user_id IS NOT NULL
      AND w.created_at < t.cutoff
      AND e.is_published = true
      AND e.trust_level IN ('official', 'media', 'aggregator')
      AND e.status <> 'cancelled'
      AND COALESCE(e.end_date, e.date) >= t.d
    GROUP BY e.idol_id
  ),
  scored AS (
    SELECT a.slug,
           COALESCE(fo.total, 0)    AS total,
           COALESCE(fo.recent, 0)   AS recent,
           COALESCE(fo.previous, 0) AS previous,
           COALESCE(fo.recent, 0) * 2 + COALESCE(wa.upcoming_wants, 0) AS score
    FROM active a
    LEFT JOIN follows fo ON fo.idol_id = a.id
    LEFT JOIN wants   wa ON wa.idol_id = a.id
  ),
  ranked AS (
    SELECT s.*,
           pg_catalog.rank()  OVER (ORDER BY s.score DESC) AS heat_rank,
           pg_catalog.count(*) OVER ()                     AS idol_total
    FROM scored s
  )
  SELECT r.slug,
         CASE
           WHEN r.total < 10   THEN NULL
           WHEN r.total < 1000 THEN (r.total / 10) * 10
           ELSE (r.total / 100) * 100
         END,
         CASE
           WHEN r.total < 10 THEN NULL
           WHEN r.score >= 10 AND r.heat_rank <= pg_catalog.ceil(r.idol_total * 0.1) THEN 'top10'
           WHEN r.recent >= 3 AND r.recent > r.previous THEN 'rising'
         END
  FROM ranked r;
$fn$;

COMMENT ON FUNCTION public.get_idol_fan_stats() IS
  '079: per active idol, rounded site-member follower count (NULL below 10) and a relative heat tier (top10/rising/NULL). Recent/rising use first-followed time so unfollow+refollow cannot inflate them. Never returns user ids, raw scores, or row-level data.';

-- 擁有者明確指定為 postgres：SECURITY DEFINER 以它的身分讀 user_follows／user_follow_firsts／event_wants（各表未 FORCE RLS）。
ALTER FUNCTION public.get_idol_fan_stats() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.get_idol_fan_stats() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_idol_fan_stats() TO anon;

COMMIT;

NOTIFY pgrst, 'reload schema';
