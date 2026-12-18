// STUB — owned by T1. Replace with the full SettingsPort; keep the export name and type.
import type { SettingsPort } from '@/lib/ports';
import { stubPort } from './stub';

export const settingsPort: SettingsPort = stubPort<SettingsPort>('T1');
