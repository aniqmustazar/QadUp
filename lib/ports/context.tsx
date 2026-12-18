'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { QadUpPorts } from './index';

const PortsContext = createContext<QadUpPorts | null>(null);

export function PortsProvider({ value, children }: { value: QadUpPorts; children: ReactNode }) {
  return <PortsContext.Provider value={value}>{children}</PortsContext.Provider>;
}

function usePorts(): QadUpPorts {
  const ports = useContext(PortsContext);
  if (!ports) throw new Error('PortsProvider is missing above this component');
  return ports;
}

export const useQada = () => usePorts().qada;
export const useReminders = () => usePorts().reminders;
export const useTanya = () => usePorts().tanya;
export const useSunnah = () => usePorts().sunnah;
export const useSettings = () => usePorts().settings;
