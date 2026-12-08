# Security Summary

**Reviewed Files**: 23
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Admin Access Bypass | `app/api/admin/route.ts`, `components/AdminConsoleView.tsx` | 18–208 | An unauthenticated bootstrap action allowed claiming an administrator account and minting an admin session if `ADMIN_PASSCODE` was unset. | High | Fixed | Removed the unauthenticated claim endpoint and legacy passcode form; `/api/admin` now requires a verified Firebase-backed admin session (`role === 'admin'`) on all `GET` and `POST` requests. |
| Unbounded HTTP Range Parsing | `app/api/files/[projectId]/[...filePath]/route.ts`, `lib/http-security.ts` | 58–91 | Raw `parseInt` parsing on the `Range` header did not reject negative, inverted, or multi-gigabyte ranges before allocating read buffers. | High | Fixed | Added `parseHttpByteRange` to enforce strict `bytes=start-end` formatting, bounds validation, `416 Range Not Satisfiable` responses, and an 8 MB slice cap, plus `X-Content-Type-Options: nosniff` and `Content-Disposition: inline`. |
| Origin Verification Bypass | `lib/server/request-auth.ts`, `lib/http-security.ts` | 40–56 | Custom header checks (`X-Requested-With` / `Authorization`) ran before checking `Origin`, allowing mismatched cross-origin requests to bypass host parity. | Medium | Fixed | Updated `isAllowedMutationOrigin` so explicit `Origin` headers are always checked against normalized `X-Forwarded-Host` / `Host` first, and cross-site fetch metadata is rejected. |
| Plaintext Local Secret File | `lib/server/auth.ts` | 11–36 | Session signing fell back to reading and writing `.data/.session_secret` as a plaintext file on disk when `SESSION_SECRET` was unset. | Medium | Fixed | Removed disk secret file reads/writes and removed `.data/.session_secret`; session signing now uses `process.env.SESSION_SECRET` with an ephemeral in-memory `crypto.randomBytes(32)` fallback. |
| Paystack Plan Upgrade Fallback & Timeouts | `lib/server/paystack.ts`, `app/api/payments/paystack/webhook/route.ts` | 68, 121, 208–216 | Missing `targetPlanId` values during `plan_upgrade` settlement defaulted to `pro`, and Paystack HTTP calls lacked request timeouts and webhook payload size limits. | Medium | Fixed | Enforced fail-closed validation requiring `pro` or `team`, added `AbortSignal.timeout(15000)` to Paystack requests, and enforced a 512 KB ceiling on webhook bodies. |
| Missing Security Headers & Route ID Checks | `next.config.ts`, `app/api/projects/[id]/*` | 1–35 | Responses omitted standard browser hardening headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS) and dynamic project/shot route parameters were not pre-validated against an ID allowlist. | Low | Fixed | Configured HTTP security headers and `poweredByHeader: false` in `next.config.ts` (preserving iframe embedding) and added `isValidEntityId` checks across project, upload, analysis, image, export, and file routes. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `lib/server/ai-adapters.ts`, `lib/server/paystack.ts`, `.env.example` | Gemini (`GEMINI_API_KEY`) and Paystack (`PAYSTACK_SECRET_KEY`) secrets live strictly in server-side `process.env` and are never exposed to client code. |
| Authentication & Provider Allowlist | `lib/server/firebase-verify.ts`, `app/api/auth/session/route.ts` | Firebase ID tokens are verified server-side via `firebase-admin` using project ID validation and restricted strictly to `google.com` and `password` sign-in providers. |
| Database Rules & Role Isolation | `firestore.rules` | Default-deny rules restrict `/users/{userId}` reads/writes to verified owners (allowing only `displayName` and `updatedAt` updates) and reserve admin privileges for verified admin accounts. |
| Session Cookies & Tokens | `lib/server/auth.ts`, `lib/client-api.ts` | Session tokens are HMAC-SHA256 signed (`HttpOnly; Secure; SameSite=None; Partitioned` on HTTPS), scope-separated from media tokens, and never stored in `localStorage`. |
| File & Process Safety | `lib/server/store.ts`, `lib/server/media.ts` | Storage paths enforce `path.resolve` containment inside `.data/storage`, and FFmpeg/FFprobe run via parameterized `execFile`/`spawn` argument arrays without shell invocation. |
| Dependency Audit | `package.json`, `bun.lock` | `bun audit` found zero advisories in direct app handlers; remaining advisories sit inside transitive CLI/build tooling (`firebase-tools`, `eslint`, `@tailwindcss/oxide` `tar`, and Next internal `postcss`) with no breaking-free patch available. |

## PoC Verification

### Unauthenticated Admin Access Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Admin Authorization & Bootstrap Bypass |
| Impact | High |
| Affected File | `app/api/admin/route.ts:15` |
| Test Scenario | `POST /api/admin` with `{"action":"claim_or_login_admin","password":"testpassword"}` and `GET /api/admin` without an admin session |

#### How It Was Fixed
Removed the `claim_or_login_admin` action and required `getAuthenticatedUser(req)` with `role === 'admin'` before handling any admin read or mutation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/admin` arrives at `POST()` in `app/api/admin/route.ts:99` | Origin check runs |
| 2 | `getAuthenticatedUser(req)` returns `null` at `app/api/admin/route.ts:104` | Triggers `forbiddenResponse('Admin authorization required.')` |
| 3 | Final result (`HTTP 403`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated visitors and non-admin accounts receive HTTP `403` and cannot claim or mutate administrator accounts.

### Out-of-Bounds & Negative HTTP Range Request
#### Summary
| Field | Value |
|---|---|
| Issue Type | Resource Exhaustion via Malformed Byte Range |
| Impact | High |
| Affected File | `app/api/files/[projectId]/[...filePath]/route.ts:68` |
| Test Scenario | `GET /api/files/proj_demo/source/video.mp4` with `Range: bytes=-500` or `Range: bytes=5000000-10` |

#### How It Was Fixed
Replaced raw `parseInt` string splitting with `parseHttpByteRange()` in `lib/http-security.ts`, enforcing strict regex syntax, bounds checks, and an 8 MB ceiling per slice.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed-in owner requests video with malformed `Range` header at `route.ts:39` | Passes auth and path confinement |
| 2 | `parseHttpByteRange(range, stat.size)` rejects negative/inverted bounds at `lib/http-security.ts:27` | Returns `{ ok: false }` |
| 3 | Route returns `416 Range Not Satisfiable` (`Content-Range: bytes */size`) before any `Buffer.alloc` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Malformed or inverted byte ranges are rejected with HTTP `416` without allocating unbounded buffers.

### Cross-Origin Request Spoofing Custom Header
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Request Forgery |
| Impact | Medium |
| Affected File | `lib/server/request-auth.ts:38` |
| Test Scenario | `POST /api/projects` with `Origin: https://evil.example`, `Host: localhost:3000`, and `X-Requested-With: FrameLedger` |

#### How It Was Fixed
Updated `isAllowedMutationOrigin()` in `lib/http-security.ts` to validate any supplied `Origin` header against normalized `X-Forwarded-Host` / `Host` before checking custom headers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/projects` invokes `verifyMutationOrigin(req)` at `app/api/projects/route.ts:37` | Delegates to `isAllowedMutationOrigin()` |
| 2 | `isAllowedMutationOrigin()` compares `new URL(origin).host` (`evil.example`) to `targetHost` (`localhost:3000`) at `lib/http-security.ts:67` | Mismatch returns `false` immediately |
| 3 | Route returns `403 Invalid origin.` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Any request carrying a mismatched `Origin` header is rejected with HTTP `403`, even when `X-Requested-With` or `Authorization` headers are attached.
