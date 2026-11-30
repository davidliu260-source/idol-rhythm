// 執行方式：node scripts/check-idol-social-links.mjs
// 不連網、不連庫。核對藝人官方社群連結（藝人主頁豐富化 PR 3，migration 074）：
// 1. 網址檢查：只收各平台正式網域的 https 網址；去掉 ?hl=en；空白存 NULL；假網域、http、javascript: 一律擋。
// 2. src/lib/socialLinks.ts 的規則和 migration 074 的 CHECK 一字不差（SQL 版的跳脫寫法除外）。
// 3. rowToIdol 欄位不存在時回 null（074 未貼也不壞）；前台只列通過檢查的連結。
// 4. 前台：伺服器元件、另開新分頁、noopener noreferrer nofollow、沒連結就不顯示；頁面仍是 ISR 300。
// 5. 後台：存檔要 admin、只更新 4 個欄位、主表單與 updateIdol 沒被改；074 未貼時顯示提示。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    const inProject = !String(context.parentURL ?? '').includes('/node_modules/')
    return nextResolve(
      inProject && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    )
  },
})

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')

let failed = 0
async function check(name, fn) {
  try {
    await fn()
    console.log(`PASS ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name}\n  ${err?.message ?? err}`)
  }
}

const social = await import('../src/lib/socialLinks.ts')
const { normalizeSocialUrl: norm, listIdolSocialLinks, SOCIAL_PLATFORMS, isMissingSocialColumnsError } = social
const value = (platform, input) => {
  const r = norm(platform, input)
  assert.ok('value' in r, `${platform} ${input} 應該通過，得到 ${JSON.stringify(r)}`)
  return r.value
}
const rejected = (platform, input) => assert.ok('error' in norm(platform, input), `${platform} ${input} 應該被擋`)

await check('IG：正式網址通過、去掉 ?hl=en、空白存 NULL', () => {
  assert.equal(value('instagram', ' https://www.instagram.com/twicetagram/?hl=en '), 'https://www.instagram.com/twicetagram/')
  assert.equal(value('instagram', 'https://instagram.com/itzy.all.in.us'), 'https://instagram.com/itzy.all.in.us')
  assert.equal(value('instagram', '   '), null)
  assert.equal(value('instagram', null), null)
})
await check('IG：假網域、http、多層路徑、javascript: 都擋', () => {
  rejected('instagram', 'https://instagram.com.evil.example/twice')
  rejected('instagram', 'https://evilinstagram.com/twice')
  rejected('instagram', 'http://www.instagram.com/twicetagram/')
  rejected('instagram', 'https://www.instagram.com/p/ABC123/')
  rejected('instagram', 'javascript:alert(1)')
  rejected('instagram', 'https://www.instagram.com/twice"onmouseover=x/')
})
await check('YouTube：@handle、channel、c、user 通過；watch 影片、假網域擋', () => {
  assert.equal(value('youtube', 'https://www.youtube.com/@TWICE'), 'https://www.youtube.com/@TWICE')
  assert.equal(value('youtube', 'https://www.youtube.com/channel/UCOmHUn--16B90oW2L6FRR3A'), 'https://www.youtube.com/channel/UCOmHUn--16B90oW2L6FRR3A')
  assert.equal(value('youtube', 'https://www.youtube.com/c/StrayKids?si=abc'), 'https://www.youtube.com/c/StrayKids')
  assert.equal(value('youtube', 'https://youtube.com/user/JYPEntertainment'), 'https://youtube.com/user/JYPEntertainment')
  rejected('youtube', 'https://www.youtube.com/watch?v=abc')
  rejected('youtube', 'https://youtu.be/abc')
  rejected('youtube', 'https://www.youtube.com.evil.example/@TWICE')
  rejected('youtube', 'https://www.youtube.com/channel/UCshort')
})
await check('X：x.com 與 twitter.com 都通過；handle 超過 15 字、貼文網址擋', () => {
  assert.equal(value('x', 'https://x.com/JYPETWICE'), 'https://x.com/JYPETWICE')
  assert.equal(value('x', 'https://twitter.com/Stray_Kids?lang=en'), 'https://twitter.com/Stray_Kids')
  rejected('x', 'https://x.com/ABCDEFGHIJKLMNOP')
  rejected('x', 'https://x.com/JYPETWICE/status/1')
  rejected('x', 'https://x.co/JYPETWICE')
  rejected('x', 'https://x.com/home')
  rejected('x', 'https://x.com@evil.example/JYPETWICE')
})
await check('IG／X 系統路徑（不是帳號）不收、前台也不顯示；輸入不是字串回錯誤不丟例外', () => {
  rejected('instagram', 'https://www.instagram.com/explore/')
  rejected('instagram', 'https://www.instagram.com/p')
  assert.deepEqual(listIdolSocialLinks({ instagramUrl: 'https://www.instagram.com/explore/', xUrl: 'https://x.com/search' }), [])
  rejected('instagram', 123)
  rejected('youtube', {})
})
await check('官網：https 才收、保留路徑；http、javascript:、引號擋；太長擋', () => {
  assert.equal(value('official_site', 'https://twice.jype.com/'), 'https://twice.jype.com/')
  assert.equal(value('official_site', 'https://ibighit.com/bts/kor/'), 'https://ibighit.com/bts/kor/')
  rejected('official_site', 'http://twice.jype.com/')
  rejected('official_site', 'javascript:alert(1)')
  rejected('official_site', 'https://a.com/"><script>')
  rejected('official_site', `https://a.com/${'x'.repeat(300)}`)
})

await check('前台清單：依 IG → YouTube → X → 官網排序，不合格／空的不列', () => {
  const links = listIdolSocialLinks({
    officialSiteUrl: 'https://twice.jype.com/',
    xUrl: 'https://x.com/JYPETWICE',
    youtubeUrl: 'https://evil.example/@TWICE',
    instagramUrl: 'https://www.instagram.com/twicetagram/',
  })
  assert.deepEqual(links.map((l) => l.platform), ['instagram', 'x', 'official_site'])
  assert.deepEqual(listIdolSocialLinks({}), [])
  assert.deepEqual(listIdolSocialLinks({ instagramUrl: null, youtubeUrl: '' }), [])
})

await check('074 未貼的錯誤判斷：42703／PGRST204 算、其他錯誤不算', () => {
  assert.equal(isMissingSocialColumnsError({ code: '42703', message: 'column idols.instagram_url does not exist' }), true)
  assert.equal(isMissingSocialColumnsError({ code: 'PGRST204', message: "Could not find the 'x_url' column of 'idols' in the schema cache" }), true)
  assert.equal(isMissingSocialColumnsError({ code: '42501', message: 'permission denied for table idols' }), false)
  assert.equal(isMissingSocialColumnsError({ code: '42501', message: 'permission denied for column instagram_url' }), false)
  assert.equal(isMissingSocialColumnsError({ code: null, message: 'column idols.x_url does not exist' }), true)
  assert.equal(isMissingSocialColumnsError(null), false)
})

// 近似等價：JS 的 \s 比 Postgres 的 [:space:] 多擋幾個 Unicode 空白（前端較嚴，方向安全），其餘一字不差。
await check('規則和 migration 074 的 CHECK 一致', () => {
  const sql = read('supabase/migrations/074_idol_social_links.sql')
  for (const p of SOCIAL_PLATFORMS) {
    const m = sql.match(new RegExp(`${p.column} ~ '((?:[^']|'')*)'`))
    assert.ok(m, `SQL 找不到 ${p.column} 的 CHECK`)
    const sqlPattern = m[1].replace(/''/g, "'").replace('[:space:]', '\\s')
    const jsPattern = p.pattern.source.replace(/\\\//g, '/')
    assert.equal(sqlPattern, jsPattern, `${p.column} 規則不一致`)
    assert.match(sql, new RegExp(`char_length\\(${p.column}\\) <= ${social.SOCIAL_URL_MAX_LENGTH}`))
  }
  assert.match(sql, /GRANT UPDATE \(instagram_url, youtube_url, x_url, official_site_url\) ON public\.idols TO authenticated/)
  assert.match(sql, /ADD COLUMN IF NOT EXISTS instagram_url/)
  assert.doesNotMatch(sql, /\b(DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE|UPDATE public\.idols SET)\b/i)
})

await check('rowToIdol：欄位不存在（074 未貼）回 null、有值照搬', async () => {
  const src = read('src/lib/supabase/events.ts')
  for (const [col, field] of [['instagram_url', 'instagramUrl'], ['youtube_url', 'youtubeUrl'], ['x_url', 'xUrl'], ['official_site_url', 'officialSiteUrl']]) {
    assert.match(src, new RegExp(`${field}:\\s*row\\.${col} \\?\\? null`))
  }
})

await check('前台元件：伺服器元件、純連結、沒連結不顯示；頁面接上、仍是 ISR 300', () => {
  const comp = read('src/app/idols/[slug]/IdolSocialLinks.tsx')
  assert.doesNotMatch(comp, /^['"]use client['"]/m)
  assert.match(comp, /listIdolSocialLinks\(idol\)/)
  assert.match(comp, /if \(links\.length === 0\) return null/)
  assert.match(comp, /target="_blank"/)
  assert.match(comp, /rel="noopener noreferrer nofollow"/)
  assert.doesNotMatch(comp, /<iframe|<img|<Image|fetch\(/)
  const page = read('src/app/idols/[slug]/page.tsx')
  assert.match(page, /import IdolSocialLinks from '\.\/IdolSocialLinks'/)
  assert.match(page, /<IdolSocialLinks idol=\{idol\} \/>/)
  assert.match(page, /export const revalidate = 300/)
})

await check('後台：存檔要 admin、只改 4 欄、主表單與 updateIdol 未動、074 未貼有提示', () => {
  const action = read('src/app/admin/idols/[id]/edit/socialLinksActions.ts')
  assert.match(action, /^'use server'/)
  const adminAt = action.indexOf('getCurrentAdmin()')
  const updateAt = action.indexOf(".from('idols').update(")
  assert.ok(adminAt > 0 && updateAt > adminAt, '要先檢查 admin 再更新')
  assert.match(action, /if \(!isAdmin\) return \{ error/)
  assert.match(action, /update\[platform\.column\] = result\.value/)
  assert.match(action, /\.eq\('id', idolId\)\.select\('slug'\)/, '要確認真的更新到一列，並用資料庫的 slug 刷新前台')
  assert.match(action, /if \(!slug\) return \{ error/)
  assert.match(action, /updateIdolSocialLinks\(\s*idolId: string,\s*values: SocialLinksFormValues,?\s*\)/, '不收前端傳來的 slug')
  assert.match(action, /normalizeSocialUrl\(platform\.key/)
  const form = read('src/app/admin/idols/[id]/edit/EditIdolSocialLinksForm.tsx')
  assert.match(form, /請先在 Supabase SQL Editor 貼上 migration 074/)
  const editForm = read('src/app/admin/idols/[id]/edit/EditIdolForm.tsx')
  assert.doesNotMatch(editForm, /instagram_url|youtube_url|x_url|official_site_url/)
  const page = read('src/app/admin/idols/[id]/edit/page.tsx')
  const mainSelect = page.match(/\.select\('id, slug, name[^']*'\)/)
  assert.ok(mainSelect, '主表單的 select 還在')
  assert.doesNotMatch(mainSelect[0], /instagram_url|x_url/, '主表單 select 不能加 074 欄位，否則 074 未貼時整頁壞掉')
  assert.match(page, /getIdolSocialLinksForAdmin\(id\)/)
})

await check('程式沒有 import migration 檔、沒有寫死金鑰', () => {
  for (const f of ['src/lib/socialLinks.ts', 'src/app/idols/[slug]/IdolSocialLinks.tsx', 'src/app/admin/idols/[id]/edit/socialLinksActions.ts', 'src/app/admin/idols/[id]/edit/EditIdolSocialLinksForm.tsx']) {
    const s = read(f)
    assert.doesNotMatch(s, /migrations\//)
    assert.doesNotMatch(s, /service_role|SERVICE_ROLE/)
  }
})

console.log(failed ? `\n${failed} 項失敗` : '\n全部通過')
process.exit(failed ? 1 : 0)
