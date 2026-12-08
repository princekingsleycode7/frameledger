import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { buildUserQuotaSnapshot } from '@/lib/entitlements';
import { getPlanById } from '@/lib/pricing';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  signMediaToken,
  signSessionToken,
} from '@/lib/server/auth';
import { verifyFirebaseIdToken } from '@/lib/server/firebase-verify';
import { getAuthenticatedUser, verifyMutationOrigin } from '@/lib/server/request-auth';
import {
  createSeedAccountIfNeeded,
  getPublicUser,
  mutateDb,
  readDb,
  seedSampleProjectForUser,
} from '@/lib/server/store';
import type { User } from '@/lib/types';

const ADMIN_BOOTSTRAP_EMAIL = 'ebukachukeuemeka@gmail.com';

export async function GET(req: NextRequest) {
  const existingUser = await getAuthenticatedUser(req);
  if (!existingUser) {
    const res = NextResponse.json({
      authenticated: false,
      user: null,
      creditAccount: null,
      quota: null,
    });
    if (req.cookies.get('fl_session')) {
      res.headers.set('Set-Cookie', buildClearSessionCookieHeader(req));
    }
    return res;
  }

  const db = await readDb();
  const account = db.creditAccounts.find((a) => a.userId === existingUser.id);
  const token = signSessionToken(existingUser);
  const mediaToken = signMediaToken(existingUser.id);
  return NextResponse.json({
    authenticated: true,
    user: getPublicUser(existingUser),
    token,
    mediaToken,
    creditAccount: account ?? null,
    quota: buildUserQuotaSnapshot(existingUser, db.jobs),
  });
}

const AuthActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('firebase_exchange'),
    idToken: z.string().min(32).max(8192),
    displayNameOverride: z.string().trim().min(2).max(80).optional(),
  }),
  z.object({
    action: z.literal('logout'),
  }),
]);

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = AuthActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 }
    );
  }

  const input = parsed.data;

  if (input.action === 'logout') {
    const res = NextResponse.json({ authenticated: false, ok: true });
    res.headers.set('Set-Cookie', buildClearSessionCookieHeader(req));
    return res;
  }

  // action === 'firebase_exchange'
  let verified;
  try {
    verified = await verifyFirebaseIdToken(input.idToken);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to verify Firebase credential.';
    const status = msg.includes('Only Google and Email') ? 403 : 401;
    return NextResponse.json({ error: msg }, { status });
  }

  const newUserId = `usr_${crypto.randomUUID().slice(0, 8)}`;
  const seededProject = await seedSampleProjectForUser(newUserId);
  const ts = new Date().toISOString();
  const freePlan = getPlanById('free');

  try {
    const result = await mutateDb((db) => {
      let target =
        db.users.find((u) => u.firebaseUid === verified.uid) ??
        db.users.find((u) => u.email.toLowerCase() === verified.email);

      if (target) {
        if (target.status === 'disabled') {
          throw new Error('ACCOUNT_DISABLED');
        }
        target.firebaseUid = verified.uid;
        target.authProvider = verified.provider;
        target.emailVerified = verified.emailVerified;
        if (input.displayNameOverride) {
          target.name = input.displayNameOverride;
        } else if (
          (!target.name || target.name === 'Creator' || target.name === 'Studio Creator') &&
          verified.name
        ) {
          target.name = verified.name;
        }
        if (verified.email === ADMIN_BOOTSTRAP_EMAIL && verified.emailVerified) {
          target.role = 'admin';
        }
      } else {
        target = {
          id: newUserId,
          email: verified.email,
          name: input.displayNameOverride || verified.name,
          role:
            verified.email === ADMIN_BOOTSTRAP_EMAIL && verified.emailVerified
              ? 'admin'
              : 'creator',
          status: 'active',
          planId: 'free',
          firebaseUid: verified.uid,
          authProvider: verified.provider,
          emailVerified: verified.emailVerified,
          passwordHash: '',
          createdAt: ts,
        };
        db.users.push(target);
        createSeedAccountIfNeeded(db, target, freePlan.monthlyCredits);
        db.projects.unshift(seededProject);
      }

      createSeedAccountIfNeeded(db, target, freePlan.monthlyCredits);
      const account = db.creditAccounts.find((a) => a.userId === target.id) ?? null;
      const quota = buildUserQuotaSnapshot(target, db.jobs);
      return { user: target, account, quota };
    });

    const token = signSessionToken(result.user);
    const mediaToken = signMediaToken(result.user.id);
    const res = NextResponse.json({
      authenticated: true,
      user: getPublicUser(result.user),
      token,
      mediaToken,
      creditAccount: result.account,
      quota: result.quota,
    });
    res.headers.set('Set-Cookie', buildSessionCookieHeader(req, token));
    return res;
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_DISABLED') {
      return NextResponse.json({ error: 'This account has been disabled.' }, { status: 403 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to complete sign-in.' },
      { status: 500 }
    );
  }
}
