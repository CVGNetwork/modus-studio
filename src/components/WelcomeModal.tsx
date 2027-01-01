import { useState } from 'react';
import { Sparkles, User } from 'lucide-react';
import { Modal, InfoNote, Spinner } from './ui';
import { api } from '../lib/api';
import { useAuth, useToast } from '../lib/store';
import '../styles/welcome.css';

// First-run personalization: asks for the creator name and studio name once per workspace.
export default function WelcomeModal() {
  const { loading, personalized, refresh } = useAuth();
  const toast = useToast();
  const [name, setName] = useState('');
  const [studio, setStudio] = useState('');
  const [saving, setSaving] = useState(false);

  if (loading || personalized) return null;

  const cleanName = name.replace(/\s+/g, ' ').trim().slice(0, 60);
  const cleanStudio = studio.replace(/\s+/g, ' ').trim().slice(0, 60);
  const suggestedStudio = cleanName ? `${cleanName}'s Studio` : 'My Studio';

  async function save(skip = false) {
    if (saving) return;
    if (!skip && !cleanName) {
      toast.error('Enter your name or creator name.');
      return;
    }
    const finalName = skip ? 'Creator' : cleanName;
    const finalStudio = skip ? 'My Studio' : (cleanStudio || `${finalName}'s Studio`);
    setSaving(true);
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: {
          settings: {
            owner_name: finalName,
            studio_name: finalStudio,
            personalized_at: new Date().toISOString(),
          },
        },
      });
      await refresh();
      toast.success(skip ? 'Workspace ready.' : `Welcome, ${finalName}!`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save your workspace.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => void save(true)}
      title="Welcome to MODUS"
      subtitle="Let's make this workspace yours."
      size="md"
      footer={
        <div className="welcome-footer">
          <button type="button" className="btn" onClick={() => void save(true)} disabled={saving}>Skip</button>
          <button type="submit" form="welcome-form" className="btn btn-primary" disabled={saving || !cleanName}>
            {saving ? <Spinner size={13} /> : <Sparkles size={14} />}Save and continue
          </button>
        </div>
      }
    >
      <form id="welcome-form" className="welcome-form" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        <p className="welcome-lead">
          Tell MODUS what to call you. Your name and studio name stay on this computer and appear on the Dashboard, sidebar, settings and guides.
        </p>
        <label className="field">
          <span className="label">Your name or creator name</span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Alex"
            aria-label="Your name or creator name"
            maxLength={60}
            autoFocus
          />
          <span className="field-hint">This is how MODUS greets you.</span>
        </label>
        <label className="field">
          <span className="label">Studio name (optional)</span>
          <input
            className="input"
            value={studio}
            onChange={(e) => setStudio(e.target.value)}
            placeholder={suggestedStudio}
            aria-label="Studio name"
            maxLength={60}
          />
          <span className="field-hint">Leave empty to use {suggestedStudio}. You can change this later in Settings.</span>
        </label>
        <InfoNote tone="neutral" icon={<User size={15} />}>
          These names are stored on this computer only. You can change them later in Settings → General.
        </InfoNote>
      </form>
    </Modal>
  );
}
