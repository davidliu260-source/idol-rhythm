-- =============================================================================
-- Idol Rhythm — 075 藝人頁站內追蹤人數與粉絲熱度（藝人主頁豐富化 PR 4）
--
-- 內容：
--   public.get_idol_fan_stats()：唯一讀取路徑，每位上架藝人回一列：
--     idol_slug               藝人 slug（本來就公開）
--     follower_count_rounded  站內會員追蹤人數，**少於 10 人回 NULL**；
--                             10–999 人無條件捨去到 10 的倍數、1000 人以上捨去到 100 的倍數
--     heat_tier               'top10' | 'rising' | NULL（只回相對標籤，不回分數）；**少於 10 人一律 NULL**
--   熱度＝近 30 天新增追蹤數 × 2 ＋ 登入會員對這位藝人未結束公開活動按的「想去」數 × 1（只用站內會員資料，
--         不算未登入訪客的匿名想去：那可以換裝置代碼一直灌）。
--     'top10'  ：熱度排名在上架藝人前 10%（無條件進位；同分並列，可能略多於 10%），且熱度至少 10
--     'rising' ：不是 top10，近 30 天新增追蹤至少 3 人，且多於前一個 30 天
--                （前一個 30 天只算現在還在追蹤的人，會稍微偏向判成上升，可接受）
--   所有「新增」與「想去」都只算到**台北今天 00:00 以前**：數字一天只變一次，
--   避免有人每秒呼叫、比對前後差異，即時看出某個人剛追蹤。
--   限制（如實說明）：取消追蹤會立刻減少總數；有心人若準備大量分身帳號，仍可能長期推估出大略人數；
--   而且目前 user_follows 的 INSERT 開放整列（015），會員自己新增的追蹤可以寫入過去的時間，
--   所以分身帳號仍可即時校準（一般使用者正常追蹤仍要隔天才計入）。收緊欄位權限另開票處理。
--   這裡防的是一般旁觀與即時比對，不是能防所有推估。
--   每次呼叫會彙總整張 user_follows／event_wants（目前資料量小）；回傳列數 = 上架藝人數（PostgREST 預設上限 1000 列）。
--
-- 安全：
--   - SECURITY DEFINER + SET search_path = ''（所有物件都寫完整 schema）。
--   - 不回任何 user_id、device_hash、時間戳或單筆資料；不收任何參數。
--   - 只 GRANT EXECUTE 給 anon（藝人頁伺服器端用 anon key 讀）；PUBLIC／authenticated／service_role 都 REVOKE。
--   - 不改 user_follows、event_wants 的表、RLS、policy、GRANT：一般使用者仍然只讀得到自己的追蹤。
--
-- 可重跑：CREATE OR REPLACE FUNCTION、REVOKE 後再 GRANT。不動任何資料。
-- ⚠️ 由 Dave 在 Supabase SQL Editor（idol 專案 rdrthazsonkefggedbjr）手動執行，不是 tgbot。PR merge ≠ 已套用。
-- 依賴：001（idols、user_follows、events）、041（events.end_date）、064（event_wants）。
-- 和 074（idols 社群連結欄位）互不相依，先後都可以。
-- =============================================================================

BEGIN;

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
    SELECT f.idol_id,
           pg_catalog.count(*)::integer AS total,
           (pg_catalog.count(*) FILTER (WHERE f.created_at >= t.cutoff - interval '30 days'))::integer AS recent,
           (pg_catalog.count(*) FILTER (WHERE f.created_at >= t.cutoff - interval '60 days'
                                          AND f.created_at <  t.cutoff - interval '30 days'))::integer AS previous
    FROM public.user_follows f
    CROSS JOIN today t
    WHERE f.created_at < t.cutoff
    GROUP BY f.idol_id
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
  '075: per active idol, rounded site-member follower count (NULL below 10) and a relative heat tier (top10/rising/NULL). Never returns user ids, raw scores, or row-level data.';

-- 擁有者明確指定為 postgres：SECURITY DEFINER 以它的身分讀 user_follows／event_wants（兩表未 FORCE RLS）。
ALTER FUNCTION public.get_idol_fan_stats() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.get_idol_fan_stats() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_idol_fan_stats() TO anon;

COMMIT;

NOTIFY pgrst, 'reload schema';
