## Summary
<!-- Briefly describe what changed and which Assessment(s) this PR addresses -->

## Checklist
- [ ] Server-side validation & authorization enforced (no frontend-only security checks)
- [ ] Database migrations are forward-only and tested against existing seed data
- [ ] No secrets, tokens, or real user/payment data committed
- [ ] Automated unit/API/integration tests added (including failure & boundary paths)
- [ ] OpenAPI spec / Postman collection updated if endpoints changed
- [ ] CHANGELOG / release notes updated for schema or processing changes

## Media Security Review (required for playback, auth, CDN, or upload changes)
- [ ] Entitlement checked server-side at authorize, heartbeat, and CDN gate
- [ ] Signed URL TTL & JTI revocation verified
- [ ] Processing job remains retry-safe & idempotent
