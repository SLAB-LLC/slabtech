import type { ReactNode } from 'react'
import { PRO_TRIAL_DAYS } from '@/utils/solo/plan'
import WhoMarshall from './WhoMarshall'

/** The glowing SLAB Pro card: Marshall talking, sparkles, falling coins. `action` is its button (a link or a form). */
export default function ProCard({ action, note }: { action: ReactNode; note?: ReactNode }) {
  return (
    <div className="pro-card">
      <div className="pro-in">
        <i className="pro-sp" style={{ left: 170, top: 52 }} />
        <i className="pro-sp" style={{ left: 160, top: 16, animationDelay: '.6s' }} />
        <i className="pro-sp" style={{ left: 118, top: 24, animationDelay: '1.1s' }} />
        <i className="pro-sp" style={{ right: 70, top: 12, animationDelay: '.3s' }} />
        <i className="pro-coin" style={{ right: 130 }} />
        <i className="pro-coin" style={{ right: 80, animationDelay: '1.3s' }} />
        <i className="pro-coin" style={{ right: 30, animationDelay: '2.2s' }} />
        <div className="pro-mars" role="img" aria-label="Marshall Hawkes, the Pro AI coach" />
        <div className="pro-t">
          SLAB
          <br />
          PRO
        </div>
        <div className="pro-p">$20/MO · {PRO_TRIAL_DAYS} DAYS FREE</div>
        <div className="pro-bub">
          <span>Ask me anything. Unlimited.</span>
        </div>
        <ul className="pro-perks">
          <li>ALL Training Modules</li>
          <li>Marshall AI, unlimited</li>
          <li>The Vault: EVERYTHING</li>
          <li>Listen with the app closed</li>
        </ul>
        <WhoMarshall />
        <div className="pro-go">{action}</div>
        {note}
        {/* warm the frames the animation swaps between */}
        <div aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
          {[0, 1, 4, 5, 6, 7].map((i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={`/solo/marshall-${i}.webp`} alt="" width={1} height={1} />
          ))}
        </div>
      </div>
    </div>
  )
}
