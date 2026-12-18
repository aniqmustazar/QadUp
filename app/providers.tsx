'use client';

import type { ReactNode } from 'react';
import { PortsProvider } from '@/lib/ports/context';
import { livePorts } from '@/lib/adapters/live';

// Production always gets the live ports. Fixture ports exist only under app/preview/** (Ainin).
export function Providers({ children }: { children: ReactNode }) {
  return <PortsProvider value={livePorts}>{children}</PortsProvider>;
}
