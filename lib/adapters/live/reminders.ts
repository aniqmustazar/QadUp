// STUB — owned by T3. Replace with the full ReminderPort; keep the export name and type.
import type { ReminderPort } from '@/lib/ports';
import { stubPort } from './stub';

export const remindersPort: ReminderPort = stubPort<ReminderPort>('T3');
