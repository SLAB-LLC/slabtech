'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'

// House ads and sponsor spots for Free reps in the app (sql/pro-perks-and-ads-migration.sql).
// Super admins only: the table's own rules refuse everyone else.

interface Ad {
  id: string
  sponsor: string | null
  title: string
  body: string
  cta_label: string
  url: string | null
  image_url: string | null
  active: boolean
  starts_on: string | null
  ends_on: string | null
  weight: number
  placements: string[] | null
  accent: string | null
  views: number
  clicks: number
  created_at: string
}

const BLANK = { sponsor: '', title: '', body: '', cta_label: 'Learn more', url: '', image_url: '', starts_on: '', ends_on: '', weight: 1, active: true, placements: [] as string[], accent: '' }

// The spots in the app (sql/ad-placements-migration.sql). No spot ticked = every spot.
const SPOTS: { key: string; name: string; kind: string }[] = [
  { key: 'board', name: 'Leaderboard bar', kind: 'Always on screen: rotates with Throwdown Thursday at the top' },
  { key: 'reel', name: 'End of reels', kind: 'Full screen: after the last free reel in the Vault' },
  { key: 'lesson', name: 'Lesson card', kind: 'Always on screen: under a training' },
  { key: 'quiz', name: 'Quiz card', kind: 'Always on screen: under a quiz' },
  { key: 'break', name: 'Ad break', kind: 'Pop-up: full screen before a Vault day, skip after 5s' },
  { key: 'reward', name: 'Rewarded ad', kind: 'Pop-up: 15s, rep chooses it for +1 question or +1 spin' },
]
const spotNames = (p: string[] | null) => (!p || !p.length ? 'Every spot' : SPOTS.filter((s) => p.includes(s.key)).map((s) => s.name).join(', '))
type Draft = typeof BLANK
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const fromAd = (a: Ad): Draft => ({
  sponsor: a.sponsor ?? '', title: a.title, body: a.body, cta_label: a.cta_label, url: a.url ?? '', image_url: a.image_url ?? '',
  starts_on: a.starts_on ?? '', ends_on: a.ends_on ?? '', weight: a.weight, active: a.active,
  placements: a.placements ?? [], accent: a.accent ?? '',
})

function running(a: Ad): 'Running' | 'Off' | 'Scheduled' | 'Ended' {
  if (!a.active) return 'Off'
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' })
  if (a.starts_on && a.starts_on > today) return 'Scheduled'
  if (a.ends_on && a.ends_on < today) return 'Ended'
  return 'Running'
}

export default function AdsPage() {
  const supabase = useMemo(() => createClient(), [])
  const [ads, setAds] = useState<Ad[] | null>(null)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft>(BLANK)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('house_ads').select('*').order('created_at', { ascending: false })
    if (error) { setError(error.message); setAds([]); return }
    setAds((data ?? []) as Ad[])
  }, [supabase])
  useEffect(() => { load() }, [load])

  const open = (a: Ad | null) => { setError(null); setEditing(a ? a.id : 'new'); setDraft(a ? fromAd(a) : BLANK) }

  const save = async () => {
    const url = draft.url.trim()
    if (!draft.title.trim()) return setError('Give the ad a headline.')
    if (url && url !== 'pro' && !/^https:\/\//i.test(url)) return setError('The link must start with https://, or be the word pro to open the Go Pro sheet.')
    const accent = draft.accent.trim()
    if (accent && !/^#[0-9a-f]{6}$/i.test(accent)) return setError('The color must look like #1E6BFF, or be empty for SLAB orange.')
    setSaving(true); setError(null)
    const row = {
      sponsor: draft.sponsor.trim() || null, title: draft.title.trim(), body: draft.body.trim(), cta_label: draft.cta_label.trim() || 'Learn more',
      url: url || null, image_url: draft.image_url.trim() || null, starts_on: draft.starts_on || null, ends_on: draft.ends_on || null,
      weight: Math.min(10, Math.max(1, Number(draft.weight) || 1)), active: draft.active, updated_at: new Date().toISOString(),
      placements: draft.placements, accent: accent || null,
    }
    const res = editing === 'new' ? await supabase.from('house_ads').insert(row) : await supabase.from('house_ads').update(row).eq('id', editing as string)
    setSaving(false)
    if (res.error) return setError(res.error.message)
    setEditing(null); load()
  }

  const toggle = async (a: Ad) => {
    const { error } = await supabase.from('house_ads').update({ active: !a.active, updated_at: new Date().toISOString() }).eq('id', a.id)
    if (error) setError(error.message)
    load()
  }

  const remove = async (a: Ad) => {
    if (!window.confirm(`Delete "${a.title}"? Its view and tap counts go with it.`)) return
    const { error } = await supabase.from('house_ads').delete().eq('id', a.id)
    if (error) setError(error.message)
    load()
  }

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) return setError('Pick an image file.')
    if (file.size > MAX_IMAGE_BYTES) return setError('Image too large (max 5 MB).')
    setUploading(true); setError(null)
    const path = `ads/${Date.now()}-${crypto.randomUUID()}.${file.name.split('.').pop() || 'png'}`
    const { error } = await supabase.storage.from('notification-media').upload(path, file, { contentType: file.type, upsert: false })
    setUploading(false)
    if (error) return setError(error.message)
    setDraft((d) => ({ ...d, image_url: supabase.storage.from('notification-media').getPublicUrl(path).data.publicUrl }))
  }

  const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-midnight-blue focus:outline-none'
  const label = 'block text-sm font-medium text-gray-700 mb-1'
  const badge: Record<string, string> = { Running: 'bg-green-100 text-green-700', Off: 'bg-gray-100 text-gray-600', Scheduled: 'bg-blue-100 text-blue-700', Ended: 'bg-yellow-100 text-yellow-700' }

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-midnight-blue">Ads</h1>
          <p className="text-steel-gray mt-1 max-w-2xl">
            What Free reps see in the app: SLAB&apos;s own ads and sponsor spots. Pro reps and company reps never see ads.
            An ad with more weight shows more often.
          </p>
        </div>
        <button onClick={() => open(null)} className="rounded-lg bg-midnight-blue px-4 py-2 text-sm font-semibold text-white hover:opacity-90">New ad</button>
      </div>

      {error && <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>}

      {editing && (
        <div className="mb-8 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="mb-5 text-lg font-semibold text-midnight-blue">{editing === 'new' ? 'New ad' : 'Edit ad'}</h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label className={label} htmlFor="ad-title">Headline</label>
              <input id="ad-title" className={field} maxLength={60} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="ad-sponsor">Sponsor (leave empty for SLAB&apos;s own ad)</label>
              <input id="ad-sponsor" className={field} maxLength={60} value={draft.sponsor} onChange={(e) => setDraft({ ...draft, sponsor: e.target.value })} />
            </div>
            <div className="lg:col-span-2">
              <label className={label} htmlFor="ad-body">Text</label>
              <textarea id="ad-body" className={field} rows={3} maxLength={220} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="ad-cta">Button</label>
              <input id="ad-cta" className={field} maxLength={24} value={draft.cta_label} onChange={(e) => setDraft({ ...draft, cta_label: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="ad-url">Link (https://..., or the word pro for the Go Pro sheet; empty for no button)</label>
              <input id="ad-url" className={field} value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="ad-image">Picture (optional, wide works best)</label>
              <input id="ad-image" type="file" accept="image/*" className="block w-full text-sm text-gray-700" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              {uploading && <p className="mt-1 text-xs text-gray-500">Uploading...</p>}
              {draft.image_url && (
                <div className="mt-2 flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={draft.image_url} alt="" className="h-16 rounded border border-gray-200" />
                  <button className="text-sm text-red-600 underline" onClick={() => setDraft({ ...draft, image_url: '' })}>Remove picture</button>
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={label} htmlFor="ad-start">Starts</label>
                <input id="ad-start" type="date" className={field} value={draft.starts_on} onChange={(e) => setDraft({ ...draft, starts_on: e.target.value })} />
              </div>
              <div>
                <label className={label} htmlFor="ad-end">Ends</label>
                <input id="ad-end" type="date" className={field} value={draft.ends_on} onChange={(e) => setDraft({ ...draft, ends_on: e.target.value })} />
              </div>
              <div>
                <label className={label} htmlFor="ad-weight">Weight (1-10)</label>
                <input id="ad-weight" type="number" min={1} max={10} className={field} value={draft.weight} onChange={(e) => setDraft({ ...draft, weight: Number(e.target.value) })} />
              </div>
            </div>
            <div>
              <label className={label} htmlFor="ad-accent">Color (the sponsor&apos;s, like #1E6BFF; empty for SLAB orange)</label>
              <div className="flex items-center gap-2">
                <input type="color" aria-label="Pick a color" className="h-9 w-12 cursor-pointer rounded border border-gray-300" value={/^#[0-9a-f]{6}$/i.test(draft.accent) ? draft.accent : '#F4711E'} onChange={(e) => setDraft({ ...draft, accent: e.target.value })} />
                <input id="ad-accent" className={field} maxLength={7} placeholder="#F4711E" value={draft.accent} onChange={(e) => setDraft({ ...draft, accent: e.target.value })} />
              </div>
            </div>
            <fieldset className="lg:col-span-2">
              <legend className={label}>Where it shows (tick none for every spot)</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {SPOTS.map((sp) => (
                  <label key={sp.key} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${draft.placements.includes(sp.key) ? 'border-midnight-blue bg-blue-50' : 'border-gray-200'}`}>
                    <input type="checkbox" className="mt-0.5" checked={draft.placements.includes(sp.key)}
                      onChange={(e) => setDraft({ ...draft, placements: e.target.checked ? [...draft.placements, sp.key] : draft.placements.filter((k) => k !== sp.key) })} />
                    <span><span className="block font-medium text-gray-900">{sp.name}</span><span className="block text-xs text-gray-500">{sp.kind}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2 text-sm text-gray-800">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
              Turned on
            </label>
          </div>
          <div className="mt-6 flex gap-3">
            <button onClick={save} disabled={saving || uploading} className="rounded-lg bg-midnight-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving...' : 'Save'}</button>
            <button onClick={() => setEditing(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700">Cancel</button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">Ad</th><th className="px-4 py-3">Who</th><th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Views</th><th className="px-4 py-3 text-right">Taps</th><th className="px-4 py-3 text-right">Tap rate</th><th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {ads === null && <tr><td className="px-4 py-6 text-gray-500" colSpan={7}>Loading...</td></tr>}
            {ads?.length === 0 && <tr><td className="px-4 py-6 text-gray-500" colSpan={7}>No ads yet. Free reps see nothing until you add one.</td></tr>}
            {ads?.map((a) => {
              const st = running(a)
              return (
                <tr key={a.id} className="border-b border-gray-100 last:border-0 align-top">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-gray-900">{a.title}</div>
                    <div className="max-w-md text-gray-600">{a.body}</div>
                    {(a.starts_on || a.ends_on) && <div className="mt-1 text-xs text-gray-500">{a.starts_on || 'now'} to {a.ends_on || 'no end'}</div>}
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">{a.accent && <span className="inline-block h-3 w-3 rounded-full border border-gray-300" style={{ background: a.accent }} />}{spotNames(a.placements)}</div>
                  </td>
                  <td className="px-4 py-3 text-gray-700">{a.sponsor || 'SLAB'}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge[st]}`}>{st}</span></td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-900">{a.views.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-900">{a.clicks.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-900">{a.views ? `${((a.clicks / a.views) * 100).toFixed(1)}%` : '-'}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button className="mr-3 text-midnight-blue underline" onClick={() => toggle(a)}>{a.active ? 'Turn off' : 'Turn on'}</button>
                    <button className="mr-3 text-midnight-blue underline" onClick={() => open(a)}>Edit</button>
                    <button className="text-red-600 underline" onClick={() => remove(a)}>Delete</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
