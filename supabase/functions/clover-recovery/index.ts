import { serveRecovery } from '../_shared/recovery.ts';

// Keep this endpoint compatible with previously published app versions.
serveRecovery(value => [...value].length >= 12 && !value.includes('\0') && new TextEncoder().encode(value).length <= 72);
