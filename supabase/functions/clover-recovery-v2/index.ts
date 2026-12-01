import { validNewPassword } from '../_shared/password.ts';
import { serveRecovery } from '../_shared/recovery.ts';

serveRecovery(validNewPassword);
