/** "Who's Marshall Hawkes?" pop-open box under the Pro card. Record wording approved by Marshall (never "previous" record holder). */
export const MARSHALL_RECORDS = [
  'Most personal commission earnings in a single season',
  'Most retained commissionable revenue in a single season',
  'Highest retention on $1.5M+ in serviced revenue',
  '2,100+ serviced subscriptions across 1,730 households',
]

export default function WhoMarshall() {
  return (
    <details className="who-m">
      <summary>&gt; Who&apos;s Marshall Hawkes?</summary>
      <div className="who-box">
        <div className="who-t">PEST INDUSTRY RECORD HOLDER</div>
        <ul>
          {MARSHALL_RECORDS.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <div className="who-t">WHY HIS AI HITS DIFFERENT</div>
        <p>
          Marshall AI is trained on hundreds of hours of Marshall himself: his real doors, his coaching, and how he handles every
          objection. It&apos;s not a generic chatbot or some random Joe&apos;s advice. Ask it anything and you get Marshall&apos;s answer.
        </p>
      </div>
    </details>
  )
}
