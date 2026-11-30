-- =============================================================================
-- 080 saved_events／reminders：會員不能自填建立時間，提醒不能自填「已寄出」
-- Project : idol-rhythm（rdrthazsonkefggedbjr）
--
-- 為什麼
--   013 給了 authenticated 整張 saved_events 的 INSERT，014 給了整張
--   reminders 的 INSERT，會員可以自己送 created_at。reminders 還能在新增時
--   自填 is_sent（例如先標成已寄出，讓排程略過、自己收不到提醒；或寫成
--   未寄出並搭配自填時間）。這兩張表目前沒有「熱度」這類會被刷的判斷，
--   但建立時間和寄送狀態不該由會員決定。
--
-- 改什麼
--   1. saved_events：收回 authenticated 整張表的 INSERT，再只給
--      (user_id, event_id) 兩欄。id、created_at 由預設值填。
--   2. reminders：收回 authenticated 整張表的 INSERT，再只給
--      (user_id, event_id, type) 三欄。id、is_sent、created_at 由預設值填
--      （is_sent 預設 false）。
--   3. 一併收回 authenticated 對兩張表的 UPDATE／TRUNCATE／REFERENCES／
--      TRIGGER（013／014 本來就沒給 UPDATE；網站收藏是 insert／delete，
--      改提醒種類也是 insert／delete，沒有任何地方 update 這兩張表。
--      reminders 雖有「user update own」RLS policy，但沒有欄位授權就不會
--      生效，這次把授權也收乾淨。is_sent 只准 service_role 改，見 061）。
--   4. anon 不該碰這兩張表：收回 anon 的所有權限（013／014 本來就沒給）。
--
-- 不改什麼
--   - authenticated 的 SELECT、DELETE（收藏清單、取消收藏、提醒清單、關掉提醒照常）。
--   - 001 的 RLS policy（saved_events 三條、reminders 四條，含 user update own）。
--   - service_role 的權限（061 的 SELECT 與 UPDATE (is_sent)；寄提醒排程不受影響）。
--   - 沒有 sent_at 這類欄位，這張表只有 is_sent。
--
-- 網站程式
--   src/lib/appState.tsx：
--     收藏：insert({ user_id, event_id })，取消是 delete。不是 upsert。
--     提醒：insert({ user_id, event_id, type }) 或 type: 'day_before'，
--           關掉或改種類是 delete（或先 insert 再 delete），沒有 update。
--   src/app/api/cron/dispatch-reminders/route.ts：
--     用 service_role 讀 reminders，再 update({ is_sent: true })。
--   刪帳號走 auth.admin.deleteUser，靠外鍵 CASCADE，不直接寫這兩張表。
--   未登入的收藏／提醒只存在瀏覽器，沒有登入後匯入到資料庫的流程。
--   這支 migration 不需要改程式；080 還沒套用時，現有程式也已經能跑。
--
-- 回滾（還原成 013／014 的狀態）
--   BEGIN;
--   REVOKE INSERT ON public.saved_events FROM authenticated;
--   GRANT INSERT ON public.saved_events TO authenticated;
--   REVOKE INSERT ON public.reminders FROM authenticated;
--   GRANT INSERT ON public.reminders TO authenticated;
--   COMMIT;
--   （第 3、4 點收回的權限 013／014 本來就沒給，回滾不需要加回。）
-- =============================================================================

BEGIN;

-- 1. saved_events：INSERT 只放行兩欄
REVOKE INSERT ON public.saved_events FROM authenticated;
GRANT INSERT (user_id, event_id) ON public.saved_events TO authenticated;

-- 2. reminders：INSERT 只放行三欄（不含 is_sent、created_at、id）
REVOKE INSERT ON public.reminders FROM authenticated;
GRANT INSERT (user_id, event_id, type) ON public.reminders TO authenticated;

-- 3. 會員不需要的寫入權限一併收回（含欄位層級 UPDATE）
REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public.saved_events FROM authenticated;
REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public.reminders FROM authenticated;

-- 4. 未登入不碰這兩張表
REVOKE ALL ON public.saved_events FROM anon;
REVOKE ALL ON public.reminders FROM anon;

COMMIT;

NOTIFY pgrst, 'reload schema';
