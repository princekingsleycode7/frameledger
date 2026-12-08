import { NextRequest, NextResponse } from 'next/server';
import { isAllowedMutationOrigin, isValidEntityId } from '../http-security';
import {
  extractMediaTokenFromRequest,
  extractTokenFromRequest,
  verifyMediaToken,
  verifySessionToken,
} from './auth';
import { readDb } from './store';
import type { Project, User } from '../types';

export { isValidEntityId };

export async function getAuthenticatedUser(req: NextRequest): Promise<User | null> {
  const token = extractTokenFromRequest(req);
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const db = await readDb();
  const user = db.users.find((u) => u.id === payload.userId);
  if (!user || user.status === 'disabled' || !user.firebaseUid) {
    return null;
  }
  return user;
}

export async function getAuthenticatedMediaUser(req: NextRequest): Promise<User | null> {
  const sessionUser = await getAuthenticatedUser(req);
  if (sessionUser) return sessionUser;

  const mediaToken = extractMediaTokenFromRequest(req);
  const payload = verifyMediaToken(mediaToken);
  if (!payload) return null;

  const db = await readDb();
  const user = db.users.find((u) => u.id === payload.userId);
  if (!user || user.status === 'disabled' || !user.firebaseUid) {
    return null;
  }
  return user;
}

export function verifyMutationOrigin(req: NextRequest): boolean {
  return isAllowedMutationOrigin({
    origin: req.headers.get('origin'),
    host: req.headers.get('host'),
    forwardedHost: req.headers.get('x-forwarded-host'),
    authorization: req.headers.get('authorization'),
    requestedWith: req.headers.get('x-requested-with'),
    secFetchSite: req.headers.get('sec-fetch-site'),
  });
}

export function unauthorizedResponse(msg = 'Authentication required.') {
  return NextResponse.json({ error: msg }, { status: 401 });
}

export function forbiddenResponse(msg = 'Access denied.') {
  return NextResponse.json({ error: msg }, { status: 403 });
}

export function invalidIdResponse(msg = 'Invalid resource identifier.') {
  return NextResponse.json({ error: msg }, { status: 400 });
}

export function assertProjectOwnership(project: Project | undefined, user: User): NextResponse | null {
  if (!project) {
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  }
  if (project.ownerId !== user.id && user.role !== 'admin') {
    return forbiddenResponse('You do not have permission to access this project.');
  }
  return null;
}
