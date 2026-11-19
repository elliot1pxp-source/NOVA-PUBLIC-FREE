# Security configuration

## Server-side encryption key

NOVA encrypts its stored provider settings, paid-code records, and settings
history with AES-256-GCM. Set `NOVA_ENCRYPTION_KEY` to a fresh random secret
for production deployments. For example, `openssl rand -base64 32` generates a
value suitable for a server-side environment variable. Keep the same value on
every app instance and across deployments, and store it outside the repository.
Do not name it with a `NEXT_PUBLIC_` prefix.

If `NOVA_ENCRYPTION_KEY` is not set, NOVA derives the storage key from
`ADMIN_KEY` for backward compatibility. In that case, changing `ADMIN_KEY`
also makes existing encrypted records unreadable. A dedicated encryption key
avoids coupling data access to admin login rotation.

Records written by older NOVA versions remain readable and are encrypted the
next time they are saved. To migrate existing records, save the provider
settings and edit and save each paid code from the admin console after setting
`NOVA_ENCRYPTION_KEY`. Keep old storage backups protected because they may
contain unencrypted records.

## Other protections

- Provider keys are write-only in the admin API. Paid-code responses expose
  whether a key is configured, but never return its value.
- The local data directory uses owner-only permissions, and the data file is
  written with owner-only read and write access.
- HTTP responses include browser security headers. HSTS is enabled in
  production builds.

Encryption at rest does not protect secrets from a compromised running server
or from server-side backups that were created before encryption was enabled.
