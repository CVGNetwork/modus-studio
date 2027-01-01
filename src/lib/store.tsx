import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Project, ToastKind, User } from './types';

// ---------- Toasts ----------
type Toast = { id: number; kind: ToastKind; message: string };
type ToastCtx = { push: (message: string, kind?: ToastKind) => void; success: (m: string) => void; error: (m: string) => void; info: (m: string) => void };
const ToastContext = createContext<ToastCtx | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(1);
  const push = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = seq.current++;
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6500 : 4200);
  }, []);
  const value = useMemo<ToastCtx>(() => ({
    push,
    success: (m) => push(m, 'success'),
    error: (m) => push(m, 'error'),
    info: (m) => push(m, 'info'),
  }), [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <span className="toast-dot" />
            <span>{t.message}</span>
            <button className="toast-close" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss">×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastCtx {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

// ---------- Studio profile (local mode, no sign-in) ----------
type AuthCtx = {
  user: User | null;
  studioName: string;
  personalized: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  canWrite: boolean;
  isOwner: boolean;
  isAdmin: boolean;
};
const AuthContext = createContext<AuthCtx | null>(null);
const LOCAL_PROFILE = { id: 'local', name: 'Studio', email: '', role: 'owner', color: '#ff2333' } as User;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [studioName, setStudioName] = useState('My Studio');
  const [personalized, setPersonalized] = useState(true);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/api/auth/status');
      setUser(data.user || LOCAL_PROFILE);
      if (data.studioName) setStudioName(data.studioName);
      setPersonalized(data.personalized === undefined ? true : Boolean(data.personalized));
    } catch {
      setUser(LOCAL_PROFILE);
      setPersonalized(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo<AuthCtx>(() => ({
    user, studioName, personalized, loading, refresh,
    // Local studio mode: there is no sign-in and no role restriction on this computer.
    canWrite: true,
    isOwner: true,
    isAdmin: true,
  }), [user, studioName, personalized, loading, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthCtx {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

// ---------- Workspace (projects + active project) ----------
type WorkspaceCtx = {
  projects: Project[];
  activeProjectId: string;
  activeProject: Project | null;
  setActiveProjectId: (id: string) => void;
  refreshProjects: () => Promise<Project[]>;
  system: any;
  refreshSystem: () => Promise<void>;
};
const WorkspaceContext = createContext<WorkspaceCtx | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveId] = useState<string>(() => localStorage.getItem('modus.activeProject') || '');
  const [system, setSystem] = useState<any>(null);

  const refreshProjects = useCallback(async () => {
    try {
      const data = await api('/api/projects');
      setProjects(data.projects || []);
      return data.projects || [];
    } catch {
      return [];
    }
  }, []);

  const refreshSystem = useCallback(async () => {
    try {
      const data = await api('/api/system');
      setSystem(data);
    } catch {}
  }, []);

  useEffect(() => {
    refreshProjects();
    refreshSystem();
    const t = setInterval(refreshSystem, 45000);
    return () => clearInterval(t);
  }, [user, refreshProjects, refreshSystem]);

  useEffect(() => {
    if (activeProjectId && projects.length && !projects.some((p) => p.id === activeProjectId)) {
      const fallback = projects[0]?.id || '';
      setActiveId(fallback);
      if (fallback) localStorage.setItem('modus.activeProject', fallback);
      else localStorage.removeItem('modus.activeProject');
    }
  }, [projects, activeProjectId]);

  const setActiveProjectId = useCallback((id: string) => {
    setActiveId(id);
    if (id) localStorage.setItem('modus.activeProject', id);
    else localStorage.removeItem('modus.activeProject');
  }, []);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const value = useMemo<WorkspaceCtx>(() => ({ projects, activeProjectId, activeProject, setActiveProjectId, refreshProjects, system, refreshSystem }), [projects, activeProjectId, activeProject, setActiveProjectId, refreshProjects, system, refreshSystem]);
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceCtx {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
