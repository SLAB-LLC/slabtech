'use client'

import { useEffect, useState } from 'react'
import { loadTraining, saveTraining, type TrainingRules } from './ownerApi'
import type { Flash } from './OwnerConsole'

/** The app's Training tab: which units and books are required, and the pass scores */
export function TrainingTab({ companyId, flash }: { companyId: string; flash: Flash }) {
  const [rules, setRules] = useState<TrainingRules | null>(null)
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadTraining(companyId)
      .then((t) => {
        setRules(t)
        setSaved(JSON.stringify(t))
      })
      .catch((e) => flash('error', e instanceof Error ? e.message : 'Could not load the training rules'))
  }, [companyId, flash])

  if (!rules) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-success-gold"></div>
      </div>
    )
  }

  const dirty = JSON.stringify(rules) !== saved
  const save = async () => {
    setSaving(true)
    try {
      await saveTraining(companyId, rules)
      setSaved(JSON.stringify(rules))
      flash('success', 'Training rules saved. Reps see them next time they open the app.')
    } catch (e) {
      flash('error', e instanceof Error ? e.message : 'That didn’t save')
    } finally {
      setSaving(false)
    }
  }

  const score = (key: 'pass' | 'bossPass', label: string, help: string) => (
    <label className="block">
      <span className="text-xs font-semibold text-gray-500 uppercase">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={50}
          max={100}
          step={5}
          value={rules[key]}
          onChange={(e) => setRules({ ...rules, [key]: Math.min(100, Math.max(50, parseInt(e.target.value, 10) || 0)) })}
          className="border border-gray-300 rounded-md px-3 py-1.5 text-sm w-24"
        />
        <span className="text-sm text-gray-500">%</span>
      </div>
      <span className="block text-xs text-gray-500 mt-1">{help}</span>
    </label>
  )

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="bg-white rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold text-gray-900 mb-1">Required units</h3>
          <p className="text-sm text-gray-600 mb-3">Rookies have to pass these before they&apos;re cleared to knock.</p>
          <ul className="divide-y divide-gray-100">
            {rules.units.map((u, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <input
                  type="checkbox"
                  checked={u.req}
                  onChange={() => setRules({ ...rules, units: rules.units.map((x, j) => (j === i ? { ...x, req: !x.req } : x)) })}
                />
                <span className="flex-1 text-sm text-gray-900">{u.name}</span>
                {u.due && <span className="text-xs text-gray-500">{u.due}</span>}
              </li>
            ))}
          </ul>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold text-gray-900 mb-1">Required books</h3>
          <p className="text-sm text-gray-600 mb-3">Shown as required in the app&apos;s Library.</p>
          <ul className="divide-y divide-gray-100">
            {rules.books.map((b, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <input
                  type="checkbox"
                  checked={b.req}
                  onChange={() => setRules({ ...rules, books: rules.books.map((x, j) => (j === i ? { ...x, req: !x.req } : x)) })}
                />
                <span className="text-sm text-gray-900">{b.t}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="bg-white rounded-lg border border-gray-200 p-4 grid gap-4 sm:grid-cols-2">
        {score('pass', 'Quiz pass score', 'What a rep needs on a lesson quiz to pass it.')}
        {score('bossPass', 'Boss fight pass score', 'What a rep needs to beat a unit’s boss.')}
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={save}
          className="px-5 py-2 rounded-md text-sm font-semibold text-white disabled:opacity-40"
          style={{ backgroundColor: 'var(--company-primary)' }}
        >
          {saving ? 'Saving…' : 'Save training rules'}
        </button>
      </div>
    </div>
  )
}
