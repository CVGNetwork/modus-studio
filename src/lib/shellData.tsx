import { createContext, useContext } from 'react';
import type { Job } from './types';

export type ShellActivity = {
  id: string;
  action: string;
  detail?: string;
  user_name?: string;
  created_at: string;
};

export type ShellUpdateStatus = {
  current?: string;
  pending?: boolean;
  download?: { busy?: boolean; progress?: number; error?: string } | null;
  check?: { available?: boolean; latest?: string; file?: string; url?: string; error?: string } | null;
} | null;

export type ShellData = {
  jobs: Job[];
  activity: ShellActivity[];
  update: ShellUpdateStatus;
  loadedAt: number;
  refresh: () => void;
};

export const ShellDataContext = createContext<ShellData>({
  jobs: [], activity: [], update: null, loadedAt: 0, refresh: () => {},
});

export function useShellData(): ShellData {
  return useContext(ShellDataContext);
}
