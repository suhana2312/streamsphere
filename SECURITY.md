# Security Policy

- Never commit `.env`, API keys, TLS private keys, database passwords, or real payment credentials.
- Playback authorization is strictly server-side at session creation, heartbeat renewal, and CDN stream validation.
- Expired subscriptions immediately block playback and revoke active playback token JTIs.
- Report vulnerabilities privately to the repository maintainers before public disclosure.
