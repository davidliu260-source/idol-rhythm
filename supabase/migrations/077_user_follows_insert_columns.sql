-- =============================================================================
-- 077 user_follows：會員只能寫 (user_id, idol_id)，created_at 一律用預設值
-- Project : idol-rhythm（rdrthazsonkefggedbjr）
--
-- 為什麼
--   015 給了 authenticated 整張表的 INSERT，會員可以自己送 created_at（例如填
--   過去的日期）。075 get_idol_fan_stats 只算「台北今天 00:00 之前」的追蹤，
--   靠的就是 created_at 由資料庫填；可以自填就能用分身帳號讓追蹤人數當天就變，
--   也會讓 dispatch-new-event-notifications（比對 user_follows.created_at 與
--   events.published_at）把追蹤前發布的舊活動也當成新活動通知。
--
-- 改什麼
--   1. 收回 authenticated 整張表的 INSERT（連帶收回所有欄位層級 INSERT），
--      再只給 (user_id, idol_id) 兩欄的 INSERT。id、created_at 由預設值填。
--   2. 一併收回 authenticated 的 UPDATE／TRUNCATE／REFERENCES／TRIGGER
--      （015 本來就沒給；若 Supabase 預設權限曾給過，這裡收乾淨。user_follows
--      沒有 UPDATE policy，網站也沒有任何地方更新或清空這張表）。
--   3. anon 不該碰這張表：收回 anon 的所有權限（015 本來就沒給）。
--
-- 不改什麼
--   - authenticated 的 SELECT、DELETE（追蹤清單、取消追蹤照常）。
--   - 001 的三條 RLS policy（read own／insert own／delete own）。
--   - service_role 的權限（061 的 SELECT、刪帳號流程）。
--   - 075 get_idol_fan_stats（SECURITY DEFINER、擁有者 postgres，不靠表權限）。
--
-- 網站程式
--   src/lib/appState.tsx 追蹤時只送 { user_id, idol_id }（insert，不是 upsert、
--   沒有 onConflict），取消追蹤是 delete。這支 migration 不需要改程式。
--
-- 回滾（還原成 015 的狀態）
--   BEGIN;
--   REVOKE INSERT ON public.user_follows FROM authenticated;
--   GRANT INSERT ON public.user_follows TO authenticated;
--   COMMIT;
--   （第 2、3 點收回的權限 015 本來就沒給，回滾不需要加回。）
-- =============================================================================

BEGIN;

-- 1. INSERT 只放行兩欄
REVOKE INSERT ON public.user_follows FROM authenticated;
GRANT INSERT (user_id, idol_id) ON public.user_follows TO authenticated;

-- 2. 會員不需要的寫入權限一併收回（含欄位層級 UPDATE）
REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public.user_follows FROM authenticated;

-- 3. 未登入不碰這張表
REVOKE ALL ON public.user_follows FROM anon;

COMMIT;

NOTIFY pgrst, 'reload schema';
