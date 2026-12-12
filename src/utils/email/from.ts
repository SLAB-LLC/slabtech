/**
 * The From header for every email SLAB sends through Resend.
 *
 * RESEND_FROM can override it, but only with an address on a domain we have verified. Resend's
 * shared test sender (anything @resend.dev) delivers to the account owner alone and refuses
 * everyone else, so it is ignored here and the verified slabtraining.com address is used.
 */
export const DEFAULT_FROM = 'SLAB <noreply@slabtraining.com>'

export function resendFrom(): string {
  const set = (process.env.RESEND_FROM || '').trim()
  if (!set || /@resend\.dev\b/i.test(set)) return DEFAULT_FROM
  return set
}
