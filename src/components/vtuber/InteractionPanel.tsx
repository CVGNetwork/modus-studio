// Visual node editor for MODUS VTuber Interaction Studio workflows.
// Nodes are drag-positioned cards. Wires show the real execution path:
// trigger → condition → action 1..N. Every field changes the saved workflow.
import { type PointerEvent as ReactPointerEvent } from 'react';
import type { AutomationAction, AutomationActionType, AutomationWorkflow } from '../../lib/vtuber/types';
import { ACCESSORY_DEFS, ANIMATION_DEFS, EXPRESSION_DEFS, POSE_DEFS } from '../../lib/vtuber/data';
import { AUTOMATION_ACTION_LABELS, AUTOMATION_EVENT_KINDS, SFX_LABELS, SFX_NAMES, newAction } from '../../lib/vtuber/interaction';
import type { SfxName } from '../../lib/vtuber/types';

const TRIGGER_TYPES: { value: AutomationWorkflow['trigger']['type']; label: string }[] = [
  { value: 'event', label: 'Stream / API event' }, { value: 'timer', label: 'Timer interval' }, { value: 'key', label: 'Keyboard key' },
  { value: 'gesture', label: 'Hand gesture' }, { value: 'manual', label: 'Manual / test only' },
];
const GESTURES = ['open_palm', 'fist', 'pointing', 'peace', 'rock', 'ok', 'pinch', 'finger_heart', 'thumbs_up', 'thumbs_down', 'two_fingers', 'three_fingers', 'four_fingers', 'wave', 'grab'];
const BACKGROUNDS = [['transparent', 'Transparent'], ['green', 'Green screen'], ['dark', 'Dark studio'], ['neon', 'Neon stage'], ['sunset', 'Sunset'], ['solid', 'Solid colour']];

function ActionValue({ action, onChange }: { action: AutomationAction; onChange: (value: string) => void }) {
  const v = action.value || '';
  const sel = (opts: [string, string][]) => (
    <select className="vt-select vt-node-input" value={v} onChange={(e) => onChange(e.target.value)}>
      {opts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  );
  if (action.type === 'expression') return sel(EXPRESSION_DEFS.map((e) => [e.id, e.name]));
  if (action.type === 'pose') return sel(POSE_DEFS.filter((p) => p.id.startsWith('stand-') || p.id.startsWith('sit-') || p.id.startsWith('social-') || p.id.startsWith('react-') || p.id.startsWith('gaming-')).map((p) => [p.id, p.category + ' · ' + p.name]));
  if (action.type === 'animation') return sel(ANIMATION_DEFS.map((a) => [a.id, a.name]));
  if (action.type === 'accessory') return sel(ACCESSORY_DEFS.map((a) => [a.id, a.name]));
  if (action.type === 'background') return sel(BACKGROUNDS as [string, string][]);
  if (action.type === 'physics') return sel([['on', 'Physics on'], ['off', 'Physics off']]);
  if (action.type === 'sound') return sel(SFX_NAMES.map((s) => [s, SFX_LABELS[s as SfxName]]));
  if (action.type === 'spawn') return <input className="input vt-text vt-node-input" value={v} maxLength={12} placeholder="❤️ ⭐ ✨ 🎉" onChange={(e) => onChange(e.target.value)} />;
  if (action.type === 'message') return <input className="input vt-text vt-node-input" value={v} maxLength={90} placeholder="Hello {user}!" onChange={(e) => onChange(e.target.value)} />;
  return <span className="vt-node-novalue">No value needed</span>;
}

export function InteractionNodeEditor(props: {
  workflow: AutomationWorkflow;
  onChange: (patch: Partial<AutomationWorkflow>) => void;
}) {
  const wf = props.workflow;
  const layout = wf.layout || {};
  const tPos = layout.trigger || { x: 12, y: 14 };
  const cPos = layout.condition || { x: 252, y: 14 };
  const aPos = (i: number) => layout[`act-${i}`] || { x: 492, y: 14 + i * 104 };
  const maxY = Math.max(tPos.y, cPos.y, ...wf.actions.map((_, i) => aPos(i).y));
  const canvasH = Math.max(360, maxY + 200);

  const setTrigger = (patch: Partial<AutomationWorkflow['trigger']>) => props.onChange({ trigger: { ...wf.trigger, ...patch } });
  const setCond = (patch: Partial<AutomationWorkflow['condition']>) => props.onChange({ condition: { ...wf.condition, ...patch } });
  const setAction = (i: number, patch: Partial<AutomationAction>) => props.onChange({ actions: wf.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const addAction = () => {
    const i = wf.actions.length;
    props.onChange({
      actions: [...wf.actions, newAction('expression')],
      layout: { ...layout, [`act-${i}`]: { x: 492, y: 14 + i * 104 } },
    });
  };
  const removeAction = (i: number) => props.onChange({ actions: wf.actions.filter((_, j) => j !== i) });
  const moveAction = (i: number, dir: number) => {
    const j = i + dir; if (j < 0 || j >= wf.actions.length) return;
    const next = wf.actions.slice(); const [item] = next.splice(i, 1); next.splice(j, 0, item);
    props.onChange({ actions: next });
  };
  const dragNode = (nodeId: string, def: { x: number; y: number }, e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('input,select,button,textarea')) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY, ox: layout[nodeId]?.x ?? def.x, oy: layout[nodeId]?.y ?? def.y };
    const move = (ev: PointerEvent) => {
      const nx = Math.max(0, start.ox + ev.clientX - start.x), ny = Math.max(0, start.oy + ev.clientY - start.y);
      props.onChange({ layout: { ...(wf.layout || {}), [nodeId]: { x: Math.round(nx), y: Math.round(ny) } } });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const tOut = { x: tPos.x + 208, y: tPos.y + 74 };
  const cIn = { x: cPos.x, y: cPos.y + 74 };
  const cOut = { x: cPos.x + 208, y: cPos.y + 74 };
  const wire = (a: { x: number; y: number }, b: { x: number; y: number }) => `M ${a.x} ${a.y} C ${a.x + 70} ${a.y}, ${b.x - 70} ${b.y}, ${b.x} ${b.y}`;

  return (
    <div className="vt-node-canvas" style={{ height: canvasH }} data-testid="node-canvas">
      <svg className="vt-node-wires" width="100%" height={canvasH} aria-hidden="true">
        <path d={wire(tOut, cIn)} className={wf.enabled ? 'is-live' : ''} />
        {wf.actions.map((a, i) => {
          const p = aPos(i);
          return <path key={a.id} d={wire(cOut, { x: p.x, y: p.y + 46 })} className={wf.enabled && wf.condition.enabled ? 'is-live' : ''} />;
        })}
      </svg>

      <div className="vt-node vt-node-trigger" style={{ left: tPos.x, top: tPos.y }}>
        <div className="vt-node-head" onPointerDown={(e) => dragNode('trigger', { x: 12, y: 14 }, e)} title="Drag node to move"><span>TRIGGER</span><b>::</b></div>
        <select className="vt-select vt-node-input" value={wf.trigger.type} onChange={(e) => setTrigger({ type: e.target.value as AutomationWorkflow['trigger']['type'] })}>
          {TRIGGER_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        {wf.trigger.type === 'event' && (
          <>
            <select className="vt-select vt-node-input" value={wf.trigger.eventKind || 'api'} onChange={(e) => setTrigger({ eventKind: e.target.value })}>
              {AUTOMATION_EVENT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
            <input className="input vt-text vt-node-input" placeholder="Match text (optional)" value={wf.trigger.match || ''} onChange={(e) => setTrigger({ match: e.target.value })} />
          </>
        )}
        {wf.trigger.type === 'timer' && (
          <label className="vt-node-field">Every <input className="input vt-text" type="number" min={1} max={3600} value={wf.trigger.intervalSec ?? 30} onChange={(e) => setTrigger({ intervalSec: Math.max(1, Number(e.target.value) || 30) })} /> s</label>
        )}
        {wf.trigger.type === 'key' && (
          <label className="vt-node-field">Key <input className="input vt-text" maxLength={12} value={wf.trigger.key || ''} placeholder="g" onChange={(e) => setTrigger({ key: e.target.value })} /></label>
        )}
        {wf.trigger.type === 'gesture' && (
          <select className="vt-select vt-node-input" value={wf.trigger.gesture || 'peace'} onChange={(e) => setTrigger({ gesture: e.target.value })}>
            {GESTURES.map((g) => <option key={g} value={g}>{g.replace(/_/g, ' ')}</option>)}
          </select>
        )}
        {wf.trigger.type === 'manual' && <div className="vt-node-note">Runs only from the Test button.</div>}
      </div>

      <div className="vt-node vt-node-condition" style={{ left: cPos.x, top: cPos.y }}>
        <div className="vt-node-head" onPointerDown={(e) => dragNode('condition', { x: 252, y: 14 }, e)} title="Drag node to move"><span>CONDITION</span><b>::</b></div>
        <label className="vt-node-check"><input type="checkbox" checked={wf.condition.enabled} onChange={(e) => setCond({ enabled: e.target.checked })} /> Only run when</label>
        <div className="vt-node-row">
          <select className="vt-select vt-node-input" value={wf.condition.field} onChange={(e) => setCond({ field: e.target.value as AutomationWorkflow['condition']['field'] })}>
            <option value="reward">reward</option><option value="text">text</option><option value="user">user</option><option value="amount">amount</option><option value="eventKind">event</option>
          </select>
          <select className="vt-select vt-node-input" value={wf.condition.op} onChange={(e) => setCond({ op: e.target.value as AutomationWorkflow['condition']['op'] })}>
            <option value="contains">contains</option><option value="equals">equals</option><option value="gt">&gt;</option><option value="lt">&lt;</option>
          </select>
        </div>
        <input className="input vt-text vt-node-input" placeholder="Value (e.g. heart)" value={wf.condition.value} onChange={(e) => setCond({ value: e.target.value })} />
      </div>

      {wf.actions.map((a, i) => {
        const p = aPos(i);
        return (
          <div key={a.id} className="vt-node vt-node-action" style={{ left: p.x, top: p.y }}>
            <div className="vt-node-head" onPointerDown={(e) => dragNode(`act-${i}`, { x: 492, y: 14 + i * 104 }, e)} title="Drag node to move">
              <span>ACTION {i + 1}</span>
              <span className="vt-node-tools">
                <button type="button" onClick={() => moveAction(i, -1)} title="Move up" disabled={i === 0}>↑</button>
                <button type="button" onClick={() => moveAction(i, 1)} title="Move down" disabled={i === wf.actions.length - 1}>↓</button>
                <button type="button" onClick={() => removeAction(i)} title="Remove action">×</button>
              </span>
            </div>
            <select className="vt-select vt-node-input" value={a.type} onChange={(e) => setAction(i, { type: e.target.value as AutomationActionType, value: newAction(e.target.value as AutomationActionType).value })}>
              {(Object.keys(AUTOMATION_ACTION_LABELS) as AutomationActionType[]).map((t) => <option key={t} value={t}>{AUTOMATION_ACTION_LABELS[t]}</option>)}
            </select>
            <ActionValue action={a} onChange={(value) => setAction(i, { value })} />
            <label className="vt-node-field">Delay <input className="input vt-text" type="number" min={0} max={60000} step={50} value={a.delayMs || 0} onChange={(e) => setAction(i, { delayMs: Math.max(0, Number(e.target.value) || 0) })} /> ms</label>
          </div>
        );
      })}
      <button type="button" className="btn btn-sm vt-node-add" style={{ left: 492, top: 14 + wf.actions.length * 104 }} onClick={addAction}>+ Add action</button>
    </div>
  );
}
