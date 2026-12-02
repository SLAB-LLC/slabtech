import type { Metadata } from 'next';
import CrtLogin from '@/components/auth/CrtLogin';

export const metadata: Metadata = { title: 'Log in · SLAB' };

// Same sign-in screen as the iOS app (see CrtLogin).
export default function LoginPage() {
  return <CrtLogin />;
}
