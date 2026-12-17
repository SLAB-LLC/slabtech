/** Free vs Pro, the rows Duncan set 2026-12-16 (keep in step with the app's Go Pro sheet in slab-mobile tools/game/plan.js). */
const ROWS: [string, string, string, boolean?][] = [
  ['The Lab', 'Sales Basics', 'ALL Training Modules', true],
  ['AI coach', 'Chad GeePT, 3 a day', 'Marshall, unlimited', true],
  ['The Vault', 'A sample', 'EVERYTHING', true],
  ['Listen while the app is closed', '✗', '✓'],
  ['Ads', 'Yes', 'None'],
  ['Streak freezes', 'From Slots', '+2 a month'],
  ['Throwdowns', 'Accept only', 'Start + accept'],
  ['Slots', 'Earned spins', '+1 free spin a day'],
  ['Leaderboard', 'Yes', 'Pro badge + gear'],
]

export default function PlanTable() {
  return (
    <table className="plan-t">
      <thead>
        <tr>
          <th />
          <th>
            <span className="plan-ico chad" aria-hidden="true" />
            FREE
          </th>
          <th className="pro">
            <span className="plan-ico mars" aria-hidden="true" />
            PRO
          </th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map(([label, free, pro, bold]) => (
          <tr key={label}>
            <td>{label}</td>
            <td className={free === '✗' ? 'x' : undefined} aria-label={free === '✗' ? 'No' : undefined}>
              {free}
            </td>
            <td className={`pro${pro === '✓' ? ' ok' : ''}`} aria-label={pro === '✓' ? 'Yes' : undefined}>
              {bold ? <b>{pro}</b> : pro}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
