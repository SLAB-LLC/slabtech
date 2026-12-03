'use client';

/**
 * The sign-in screen, the same one the iOS app shows: SLAB intro flicker, then the CRT "LOG ON" terminal.
 *
 * The page itself is public/app-login.html, copied as-is from slab-mobile (assets/game/login.html, built by
 * tools/game/build.py). In the app it talks to React Native through window.ReactNativeWebView.postMessage
 * and gets answers back through window.__appReply. Here the page runs in a same-origin iframe and this
 * component plays the app's part: it hands the page a ReactNativeWebView stand-in, signs in with Supabase,
 * and sends the visitor to their dashboard once the page has shown ACCESS GRANTED.
 *
 * When the app's login changes, copy slab-mobile's assets/game/login.html over public/app-login.html again, and re-add the ?nointro check after `const LOGIN = ...` (the website skips the SLAB intro).
 */
import { useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

type PageWindow = Window & {
  ReactNativeWebView?: { postMessage: (data: string) => void };
  __appReply?: (id: number, ok: boolean, result: unknown) => void;
};

// The company solo reps (no team) belong to; the app hides it on ACCESS GRANTED (slab-mobile src/tenant/defaults.ts)
const SOLO_COMPANY_SLUG = 'slab-internal';

export default function CrtLogin() {
  const router = useRouter();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const destRef = useRef<string>('/user/dashboard');

  const handle = useCallback(async (type: string, payload?: { email?: string; password?: string }) => {
    const supabase = createClient();
    switch (type) {
      case 'signIn': {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: String(payload?.email ?? ''),
          password: String(payload?.password ?? ''),
        });
        if (error) throw new Error(error.message);

        await fetch('/api/auth/log-login', { method: 'POST', headers: { 'Content-Type': 'application/json' } }).catch(() => {});

        const { data: profile } = await supabase
          .from('user_profiles')
          .select('role, companies(name, slug)')
          .eq('id', data.user.id)
          .maybeSingle();
        const company = profile?.companies as { name?: string; slug?: string } | null | undefined;

        if (profile?.role === 'super_admin') destRef.current = '/admin';
        else if (['company_admin', 'manager', 'user'].includes(profile?.role ?? '') && company?.slug) {
          destRef.current = `/c/${company.slug}/dashboard`;
        } else if (profile?.role && profile.role !== 'super_admin' && !company?.slug) {
          await supabase.auth.signOut();
          throw new Error('account is not assigned to a company. Contact support.');
        } else destRef.current = '/user/dashboard';

        router.prefetch(destRef.current);
        return { company: company?.slug && company.slug !== SOLO_COMPANY_SLUG ? company.name : null };
      }
      case 'reset': {
        const { error } = await supabase.auth.resetPasswordForEmail(String(payload?.email ?? ''));
        if (error) throw new Error(error.message);
        return null;
      }
      case 'enter':
        router.push(destRef.current);
        router.refresh();
        return null;
      default:
        return null; // haptic, ready: nothing to do on the web
    }
  }, [router]);

  const wire = useCallback(() => {
    const win = frameRef.current?.contentWindow as PageWindow | null;
    if (!win) return;
    // The page is built for a phone: on a wide screen keep the terminal a phone-ish column in the middle
    const doc = frameRef.current?.contentDocument;
    if (doc && !doc.getElementById('web-wide')) {
      const st = doc.createElement('style');
      st.id = 'web-wide';
      st.textContent = '@media (min-width:640px){.bt-login{padding-left:calc(50% - 230px);padding-right:calc(50% - 230px);justify-content:center}}';
      doc.head.appendChild(st);
    }
    win.ReactNativeWebView = {
      postMessage: (raw: string) => {
        let msg: { id?: number; type: string; payload?: unknown };
        try { msg = JSON.parse(raw); } catch { return; }
        handle(msg.type, msg.payload as { email?: string; password?: string } | undefined).then(
          (result) => { if (msg.id) win.__appReply?.(msg.id, true, result); },
          (err: Error) => { if (msg.id) win.__appReply?.(msg.id, false, err?.message || 'Something went wrong'); },
        );
      },
    };
  }, [handle]);

  // The iframe can finish loading before React hydrates and attaches onLoad: wire it up here too.
  useEffect(() => {
    if (frameRef.current?.contentDocument?.readyState === 'complete') wire();
  }, [wire]);

  return (
    <main style={{ position: 'fixed', inset: 0, background: '#000' }}>
      <iframe
        ref={frameRef}
        src="/app-login.html?nointro"
        title="SLAB log in"
        onLoad={wire}
        style={{ border: 0, width: '100%', height: '100%', display: 'block' }}
      />
      <Link
        href="/"
        style={{
          position: 'fixed', top: 'calc(12px + env(safe-area-inset-top, 0px))', left: 'calc(12px + env(safe-area-inset-left, 0px))',
          fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, letterSpacing: '.08em', color: '#F4711E',
          textDecoration: 'none', opacity: 0.8, zIndex: 2,
        }}
      >
        &lt; SLABTRAINING.COM
      </Link>
    </main>
  );
}
