import ClipperFind from './ClipperFind';
import ClipperLibrary from './ClipperLibrary';
import ClipperSetup from './ClipperSetup';
import type { Clip } from '../../lib/types';

export type ClipperHubTab = 'find' | 'library' | 'setup';

export default function ClipperPro({ mode, canWrite, projectId, onOpen }: { mode: ClipperHubTab; canWrite: boolean; projectId: string; onOpen: (clip: Clip) => void }) {
  if (mode === 'find') return <ClipperFind projectId={projectId} onOpen={onOpen} />;
  if (mode === 'library') return <ClipperLibrary canWrite={canWrite} onOpen={onOpen} />;
  return <ClipperSetup canWrite={canWrite} />;
}
