import { PanelFrame } from './Dock';
import { PreviewControls, PreviewStage } from './PreviewStage';
import { MediaPanel } from './MediaPanel';
import { TimelinePanel } from './TimelinePanel';
import { EffectControlsPanel, EffectsPanel } from './EffectPanels';
import { ColorPanel, ScopesPanel } from './ColorPanels';
import { TextPanel, MetadataPanel, HistoryPanel, SourcePanel } from './TextPanels';
import { AudioMixerPanel, AudioLevelsPanel, WaveformPanel, VoiceoverPanel } from './AudioPanels';
import { AiPanel } from './AiPanel';
import { useVp } from './ctx';

export function PremiereWorkspace() {
  const vp = useVp();
  return (
    <div className="vp-ws vp-ws-premiere">
      <aside className="vp-pre-left vp-col">
        <PanelFrame id="media" title="Project & Media" pad={false} bodyClass="vpd-fill"><MediaPanel /></PanelFrame>
        <PanelFrame id="effects" title="Effects & Transitions" pad={false} bodyClass="vpd-fill"><EffectsPanel /></PanelFrame>
        <PanelFrame id="text" title="Essential Graphics & Titles" pad={false} bodyClass="vpd-fill"><TextPanel /></PanelFrame>
      </aside>
      <section className="vp-pre-center">
        <div className="vp-pre-monitors">
          <PanelFrame id="preview" title="Program Monitor" pad={false} bodyClass="vpd-fill">
            <div className="vpp-monitor"><PreviewStage /><PreviewControls /></div>
          </PanelFrame>
          <PanelFrame id="source" title="Source Monitor" pad={false} bodyClass="vpd-fill"><SourcePanel /></PanelFrame>
        </div>
        <PanelFrame id="timeline" title="Timeline" pad={false} bodyClass="vpd-fill vpd-timeline"><TimelinePanel mode="full" /></PanelFrame>
      </section>
      <aside className="vp-pre-right vp-col">
        <PanelFrame id="effectControls" title="Effect Controls" pad={false} bodyClass="vpd-fill"><EffectControlsPanel /></PanelFrame>
        <PanelFrame id="color" title="Color Grading" pad={false} bodyClass="vpd-fill"><ColorPanel /></PanelFrame>
        <PanelFrame id="scopes" title="Scopes" pad={false} bodyClass="vpd-fill"><ScopesPanel /></PanelFrame>
        <PanelFrame id="audioMixer" title="Audio Track Mixer" pad={false} bodyClass="vpd-fill"><AudioMixerPanel /></PanelFrame>
        <PanelFrame id="ai" title="MODUS AI Tools" pad={false} bodyClass="vpd-fill"><AiPanel /></PanelFrame>
        <PanelFrame id="metadata" title="Metadata" pad={false} bodyClass="vpd-fill"><MetadataPanel /></PanelFrame>
        <PanelFrame id="history" title="History" pad={false} bodyClass="vpd-fill"><HistoryPanel /></PanelFrame>
      </aside>
      {vp.workspace === 'premiere' && vp.gradeBypass && <div className="vp-global-banner">Before/After: color grade is bypassed in the Program Monitor. Turn it off in the Color Grading panel.</div>}
    </div>
  );
}

export function AudioWorkspace() {
  return (
    <div className="vp-ws vp-ws-audio">
      <div className="va-top">
        <PanelFrame id="waveform" title="Waveform Editor" pad={false} bodyClass="vpd-fill"><WaveformPanel initialMode="wave" /></PanelFrame>
        <PanelFrame id="spectral" title="Spectral Frequency Editing" pad={false} bodyClass="vpd-fill"><WaveformPanel initialMode="spectral" /></PanelFrame>
        <PanelFrame id="audioLevels" title="Loudness & Mastering" pad={false} bodyClass="vpd-fill"><AudioLevelsPanel /></PanelFrame>
      </div>
      <div className="va-mid">
        <PanelFrame id="auditionTracks" title="Multitrack Audio Editor" pad={false} bodyClass="vpd-fill"><TimelinePanel mode="audio" /></PanelFrame>
        <PanelFrame id="audioFx" title="Effects Rack" pad={false} bodyClass="vpd-fill"><EffectControlsPanel /></PanelFrame>
      </div>
      <div className="va-bot">
        <PanelFrame id="audioMixer" title="Mixer" pad={false} bodyClass="vpd-fill"><AudioMixerPanel /></PanelFrame>
        <PanelFrame id="voiceover" title="Voiceover Recorder" pad={false} bodyClass="vpd-fill"><VoiceoverPanel /></PanelFrame>
        <PanelFrame id="ai" title="AI Audio Tools" pad={false} bodyClass="vpd-fill"><AiPanel /></PanelFrame>
      </div>
    </div>
  );
}
