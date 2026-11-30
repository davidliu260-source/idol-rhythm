'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { normalizeIdolMemberInput } from '@/lib/idolMembers'
import { createIdolMember, deleteIdolMember, updateIdolMember } from './membersActions'

export interface MemberFormValues {
  stageName: string
  nativeName: string
  position: string
  birthDate: string
  nationality: string
  sortOrder: string
  isActive: boolean
  sourceUrl: string
}

export interface AdminMember extends MemberFormValues {
  id: string
}

const EMPTY: MemberFormValues = {
  stageName: '', nativeName: '', position: '', birthDate: '', nationality: '', sortOrder: '', isActive: true, sourceUrl: '',
}

// text-base（16px）避免 iOS Safari 對焦時放大畫面；桌機維持 text-sm
const inputCls =
  'w-full rounded-xl border border-card-border bg-bg px-3 py-2.5 text-base sm:text-sm text-text-base placeholder:text-muted/40 focus:outline-none focus:border-violet-500/60 transition-colors'

/**
 * 後台成員編輯（藝人主頁豐富化 PR 5）。每位成員一張小表單，各自存檔；最下面新增。
 * 只收官方公開的舞台資訊；沒有照片欄位。
 */
export default function MembersEditor({ idolId, members }: { idolId: string; members: AdminMember[] }) {
  return (
    <div className="flex flex-col gap-4">
      {members.length === 0 && <p className="text-xs text-muted">還沒有成員資料。</p>}
      {members.map((member) => (
        <MemberForm key={member.id} idolId={idolId} member={member} />
      ))}
      <MemberForm idolId={idolId} />
    </div>
  )
}

function MemberForm({ idolId, member }: { idolId: string; member?: AdminMember }) {
  const router = useRouter()
  const [values, setValues] = useState<MemberFormValues>(member ?? EMPTY)
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const isNew = !member
  const set = (key: keyof MemberFormValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((prev) => ({ ...prev, [key]: key === 'isActive' ? e.target.checked : e.target.value }))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const check = normalizeIdolMemberInput(values)
    if ('error' in check) {
      setError(check.error)
      return
    }
    setBusy('save')
    try {
      const result = member ? await updateIdolMember(idolId, member.id, values) : await createIdolMember(idolId, values)
      if ('error' in result) setError(result.error)
      else {
        setNotice(isNew ? '已新增成員。' : '已儲存（前台最多 5 分鐘內更新）。')
        if (isNew) setValues(EMPTY)
        router.refresh()
      }
    } catch {
      setError('儲存失敗，請稍後再試。')
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete() {
    if (!member) return
    if (!window.confirm(`確定刪除成員「${member.stageName}」？退團建議改成取消勾選「在籍」，不要刪除。`)) return
    setError(null)
    setBusy('delete')
    try {
      const result = await deleteIdolMember(idolId, member.id)
      if ('error' in result) setError(result.error)
      else router.refresh()
    } catch {
      setError('刪除失敗，請稍後再試。')
    } finally {
      setBusy(null)
    }
  }

  const id = (key: string) => `member-${member?.id ?? 'new'}-${key}`
  return (
    <form onSubmit={handleSubmit} className="rounded-xl bg-card border border-card-border px-4 py-4 flex flex-col gap-3">
      <p className="text-xs font-semibold text-muted uppercase tracking-wide">
        {isNew ? '新增成員' : member.stageName}
        {!isNew && !member.isActive && <span className="ml-2 text-amber-300/90">（已退團，前台不顯示）</span>}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id={id('stage')} label="藝名 *">
          <input id={id('stage')} required value={values.stageName} onChange={set('stageName')} placeholder="例：NAYEON" className={inputCls} autoComplete="off" />
        </Field>
        <Field id={id('native')} label="原文名（官方寫的）">
          <input id={id('native')} value={values.nativeName} onChange={set('nativeName')} placeholder="例：나연" className={inputCls} autoComplete="off" />
        </Field>
        <Field id={id('position')} label="擔當（官方有寫才填）">
          <input id={id('position')} value={values.position} onChange={set('position')} placeholder="例：主唱" className={inputCls} autoComplete="off" />
        </Field>
        <Field id={id('birth')} label="生日">
          <input id={id('birth')} type="date" value={values.birthDate} onChange={set('birthDate')} className={inputCls} />
        </Field>
        <Field id={id('nationality')} label="國籍（兩碼代碼，官方有寫才填）">
          <input id={id('nationality')} value={values.nationality} onChange={set('nationality')} placeholder="例：KR、JP、TW" maxLength={2} className={inputCls} autoComplete="off" autoCapitalize="characters" />
        </Field>
        <Field id={id('sort')} label="顯示順序（0–999）">
          <input id={id('sort')} inputMode="numeric" value={values.sortOrder} onChange={set('sortOrder')} placeholder="例：1" className={inputCls} autoComplete="off" />
        </Field>
      </div>
      <Field id={id('source')} label="官方來源網址">
        <input id={id('source')} type="url" inputMode="url" value={values.sourceUrl} onChange={set('sourceUrl')} placeholder="例：https://twice.jype.com/profile" className={inputCls} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm text-text-base">
        <input type="checkbox" checked={values.isActive} onChange={set('isActive')} className="h-4 w-4" />
        在籍（取消勾選＝已退團／休止，前台不顯示）
      </label>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      {notice && <p role="status" className="text-xs text-emerald-400">{notice}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy !== null}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />}
          {isNew ? '新增成員' : '儲存'}
        </button>
        {!isNew && (
          <button
            type="button"
            onClick={handleDelete}
            disabled={busy !== null}
            className="flex items-center justify-center gap-2 rounded-xl border border-red-500/40 px-4 py-3 text-sm font-semibold text-red-400 disabled:opacity-60"
          >
            {busy === 'delete' && <Loader2 className="h-4 w-4 animate-spin" />}
            刪除
          </button>
        )}
      </div>
    </form>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted">{label}</label>
      {children}
    </div>
  )
}
