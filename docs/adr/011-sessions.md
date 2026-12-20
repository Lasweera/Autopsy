# ADR-011: Opaque, revocable bearer sessions

Status: Accepted
Date: 2026-12-20

**Context.** Authorization tests need real identities. The blueprint suggests short-lived access tokens plus refresh tokens.

**Decision.** A random 256-bit token, valid 12 hours, stored only as a SHA-256 digest and sent as `Authorization: Bearer`. Logout deletes it. Passwords use scrypt. Register and login are limited to 10 per minute per address; other routes to 600 per route.

**Options considered.** JWT access and refresh pairs (more moving parts, harder to revoke); cookies (need CSRF protection).

**Consequences.** One database lookup per request.

**Known gaps (Phase 6).** No refresh, password reset or email verification. Registration reveals whether an email is taken. The rate limit is in memory, so it resets on restart.

**Revisit when** the web app gets a sign-in screen or the API is hosted.
