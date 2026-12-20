/**
 * Supabase turns down a password that shows up in known data leaks (leaked-password protection, on since
 * 2026-11-18) with a 422 and code 'weak_password'. That is the person's choice of password, not a fault on
 * our side, so every place that sets a password shows this message instead of a generic failure.
 */
export const WEAK_PASSWORD_MESSAGE =
  'That password is too common (it shows up in data leaks). Pick a longer, less guessable one, like a short phrase.'

export function isWeakPasswordError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: unknown; name?: unknown; message?: unknown }
  return e.code === 'weak_password' || e.name === 'AuthWeakPasswordError' || /known to be weak|easy to guess|pwned/i.test(String(e.message ?? ''))
}

const COMMON_ROOTS = ['password', 'passw0rd', 'qwerty', 'asdfgh', 'letmein', 'iloveyou', 'welcome', 'abc123', '123456', '111111', 'football', 'baseball', 'monkey', 'dragon', 'sunshine', 'princess', 'admin']

/**
 * Catches the passwords leak lists are full of before we ask Supabase (safe in the browser too): one
 * character over and over, a straight run like 12345678 or abcdefgh, or a common word with only a few
 * characters stuck on (Password1!, qwerty123). Supabase still has the final say.
 */
export function looksTooCommon(password: string): boolean {
  const pw = password.toLowerCase()
  if (/^(.)\1+$/.test(pw)) return true
  const run = (s: string) => s.includes(pw) || s.split('').reverse().join('').includes(pw)
  if (run('01234567890') || run('abcdefghijklmnopqrstuvwxyz') || run('qwertyuiopasdfghjklzxcvbnm')) return true
  return COMMON_ROOTS.some((root) => pw.includes(root) && pw.length - root.length < 4)
}
