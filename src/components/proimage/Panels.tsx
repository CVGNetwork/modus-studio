import { LayersPanel, ChannelsPanel, PathsPanel, HistoryPanel, NavigatorPanel, InfoPanel, PanelEmpty } from './PanelsCore';
import {
  ColorPanel, SwatchesPanel, AdjustmentsPanel, PropertiesPanel, BrushesPanel, BrushSettingsPanel, CharacterPanel,
  ParagraphPanel, GradientsPanel, PatternsPanel, FontsPanel,
} from './PanelsTools';
import ToolOptions, { type ToolOptionsActions } from './ToolOptions';
import type { PanelId } from '../../lib/proImage/catalog';
import type { PanelCtx } from './panelCtx';

export type PanelUI = {
  toolId: string;
  actions: ToolOptionsActions;
  historyLabels: string[];
  layersCount: number;
  pathsCount: number;
};

export function PanelContent({ panelId, ctx, ui }: { panelId: PanelId; ctx: PanelCtx | null; ui: PanelUI }) {
  if (!ctx) return <PanelEmpty text="Open a document to use this panel." />;
  switch (panelId) {
    case 'layers': return <LayersPanel ctx={ctx} />;
    case 'channels': return <ChannelsPanel ctx={ctx} />;
    case 'paths': return <PathsPanel ctx={ctx} />;
    case 'history': return <HistoryPanel ctx={ctx} />;
    case 'navigator': return <NavigatorPanel ctx={ctx} />;
    case 'info': return <InfoPanel ctx={ctx} />;
    case 'color': return <ColorPanel ctx={ctx} />;
    case 'swatches': return <SwatchesPanel ctx={ctx} />;
    case 'adjustments': return <AdjustmentsPanel ctx={ctx} />;
    case 'properties': return <PropertiesPanel ctx={ctx} />;
    case 'brushes': return <BrushesPanel ctx={ctx} />;
    case 'brushSettings': return <BrushSettingsPanel ctx={ctx} />;
    case 'character': return <CharacterPanel ctx={ctx} />;
    case 'paragraph': return <ParagraphPanel ctx={ctx} />;
    case 'gradients': return <GradientsPanel ctx={ctx} />;
    case 'patterns': return <PatternsPanel ctx={ctx} />;
    case 'fonts': return <FontsPanel ctx={ctx} />;
    case 'toolOptions':
      return (
        <div className="pro-tooloptions-panel">
          <ToolOptions toolId={ui.toolId} workspace={ctx.workspace} opts={ctx.opts} setOpt={ctx.setOpt} actions={ui.actions} />
        </div>
      );
    default: return <PanelEmpty text="This panel is not available." />;
  }
}

export { PanelEmpty };
