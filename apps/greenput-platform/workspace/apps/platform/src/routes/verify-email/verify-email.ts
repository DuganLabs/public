/**
 * `/verify-email` — Confirms an email verification token for a
 * provider, CRM customer, or global consumer via `GET /api/auth/email/verify`.
 */

import { effect, signal } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import type { PlatformDeps } from '../../deps.js';
import { adoptSheet } from '../../styles/sheet.js';
import { el, type Cleanup } from '../../lib/dom.js';
import { AUTH_CARD_SHEET, buildAuthCard } from '../shared/auth-card.js';
import type { RouteView } from '../types.js';

export function renderVerifyEmailRoute(_deps: PlatformDeps): RouteView {
  adoptSheet(AUTH_CARD_SHEET);

  const apiBase = resolveGreenPutApiBase();
  const state = signal<'verifying' | 'verified' | 'error'>('verifying');
  const detail = signal<string>('Confirming your email address…');
  const nextHref = signal<string>('/login');
  const cleanups: Cleanup[] = [];

  const { root, card } = buildAuthCard({
    heading: 'Email Verification',
    lede: 'Confirming your GreenPut email address.',
    testId: 'verify-email',
  });

  const statusNode = el(
    'output',
    {
      role: 'status',
      'aria-live': 'polite',
      'data-testid': 'verify-email-status',
    },
    detail(),
  );

  const actionLink = el(
    'a',
    {
      href: '/login',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': 'verify-email-continue',
      hidden: true,
    },
    'Continue to GreenPut',
  );

  card.append(statusNode, actionLink);

  cleanups.push(
    effect(() => {
      const s = state();
      statusNode.textContent = detail();
      actionLink.setAttribute('href', nextHref());
      if (s === 'error') {
        statusNode.setAttribute('data-bn-error', '');
        statusNode.setAttribute('role', 'alert');
        actionLink.removeAttribute('hidden');
      } else if (s === 'verified') {
        statusNode.removeAttribute('data-bn-error');
        statusNode.setAttribute('role', 'status');
        actionLink.removeAttribute('hidden');
      } else {
        actionLink.setAttribute('hidden', '');
      }
    }).dispose,
  );

  async function verify(): Promise<void> {
    const token =
      typeof window !== 'undefined'
        ? (new URLSearchParams(window.location.search).get('token') ?? '')
        : '';
    if (!token) {
      state.set('error');
      detail.set('Missing email verification token.');
      return;
    }

    try {
      const res = await fetch(
        `${apiBase}/api/auth/email/verify?token=${encodeURIComponent(token)}`,
        { credentials: 'include' },
      );
      const body = (await res.json().catch(() => ({}))) as {
        data?: { verified?: boolean; email?: string; subjectType?: string };
        error?: { message?: string };
      };
      if (!res.ok || !body.data?.verified) {
        state.set('error');
        detail.set(
          body.error?.message ??
            'This verification link is invalid or expired.',
        );
        return;
      }
      state.set('verified');
      detail.set(`Your email address (${body.data.email ?? ''}) is verified.`);
      nextHref.set(
        body.data.subjectType === 'consumer' ||
          body.data.subjectType === 'customer'
          ? '/portal'
          : '/dashboard',
      );
    } catch {
      state.set('error');
      detail.set('Could not verify your email right now. Please try again.');
    }
  }

  void verify();

  return {
    element: root,
    dispose: () => {
      for (const fn of cleanups) fn();
    },
  };
}
