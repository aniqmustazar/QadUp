// Assembles the production ports from the per-feature live adapters. Never imports dev/**.
import type { QadUpPorts } from '@/lib/ports';
import { qadaPort } from './qada';
import { remindersPort } from './reminders';
import { settingsPort } from './settings';
import { sunnahPort } from './sunnah';
import { tanyaPort } from './tanya';

export const livePorts: QadUpPorts = {
  qada: qadaPort,
  reminders: remindersPort,
  tanya: tanyaPort,
  sunnah: sunnahPort,
  settings: settingsPort,
};
