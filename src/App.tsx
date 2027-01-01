import { BrowserRouter, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, ToastProvider, useAuth, WorkspaceProvider } from './lib/store';
import { Shell } from './components/Shell';
import { KeepAliveRoutes, type KeepAliveRoute } from './components/KeepAliveRoutes';
import { BrandMark } from './components/BrandMark';
import Dashboard from './pages/Dashboard';
import CreativeCore from './pages/CreativeCore';
import Projects from './pages/Projects';
import Assets from './pages/Assets';
import ImageStudio from './pages/ImageStudio';
import ProImageStudio from './pages/ProImageStudio';
import DesignStudio from './pages/DesignStudio';
import PhotoStudio from './pages/PhotoStudio';
import VideoStudio from './pages/VideoStudio';
import VideoStudioPro from './pages/VideoStudioPro';
import MusicVideo from './pages/MusicVideo';
import MusicStudioPro from './pages/MusicStudioPro';
import AudioEditor from './pages/AudioEditor';
import CaptionsPage from './pages/Captions';
import Clipper from './pages/Clipper';
import GifStudio from './pages/GifStudio';
import Converter from './pages/Converter';
import Animation3D from './pages/Animation3D';
import Workflows from './pages/Workflows';
import RenderCenter from './pages/RenderCenter';
import Models from './pages/Models';
import Social from './pages/Social';
import Streaming from './pages/Streaming';
import Vtuber from './pages/Vtuber';
import VtuberOutput from './pages/VtuberOutput';
import Settings from './pages/Settings';
import Guides from './pages/Guides';
import DownloadPage from './pages/Download';
import WhatsNew from './pages/WhatsNew';

function Splash() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
      <div style={{ textAlign: 'center' }}>
        <div className="splash-brand">
          <BrandMark size={84} />
          <div className="brand-name">MOD<span className="brand-hot">U</span>S<span className="brand-dot">.</span></div>
          <div className="brand-sub">CVG NETWORK STUDIOS</div>
        </div>
        <div className="mono" style={{ fontSize: 9.5, color: 'var(--dim)', letterSpacing: '0.18em', marginTop: 18 }}>LOADING LOCAL STUDIO</div>
      </div>
    </div>
  );
}

const ROUTES: KeepAliveRoute[] = [
  { path: '/', element: <Dashboard /> },
  { path: '/core', element: <CreativeCore /> },
  { path: '/projects', element: <Projects /> },
  { path: '/media', element: <Assets /> },
  { path: '/assets', element: <Assets /> },
  { path: '/image', element: <ImageStudio /> },
  { path: '/image-pro', element: <ProImageStudio /> },
  { path: '/design', element: <DesignStudio /> },
  { path: '/photo', element: <PhotoStudio /> },
  { path: '/video', element: <VideoStudio /> },
  // Old Video Editor links open Video Studio Pro.
  { path: '/editor', element: <Navigate to="/video-pro" replace /> },
  { path: '/video-pro', element: <VideoStudioPro /> },
  { path: '/music-videos', element: <MusicVideo /> },
  // Old Music Studio links open Music Studio Pro.
  { path: '/music', element: <Navigate to="/music-pro" replace /> },
  { path: '/music-pro', element: <MusicStudioPro /> },
  { path: '/audio', element: <AudioEditor /> },
  { path: '/captions', element: <CaptionsPage /> },
  { path: '/broadcast', element: <Streaming /> },
  { path: '/vtuber', element: <Vtuber /> },
  // Old Streaming Studio links open MODUS Broadcast Studio.
  { path: '/streaming', element: <Navigate to="/broadcast" replace /> },
  { path: '/clipper', element: <Clipper /> },
  { path: '/gif', element: <GifStudio /> },
  { path: '/converter', element: <Converter /> },
  { path: '/animation', element: <Animation3D /> },
  { path: '/workflows', element: <Workflows /> },
  { path: '/renders', element: <RenderCenter /> },
  { path: '/models', element: <Models /> },
  { path: '/social', element: <Social /> },
  { path: '/settings', element: <Settings /> },
  { path: '/guides', element: <Guides /> },
  { path: '/download', element: <DownloadPage /> },
  { path: '/whats-new', element: <WhatsNew /> },
];

function Root() {
  const { loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  // The output window is a clean avatar view (and a transparent page for browser sources),
  // so it sits outside the Shell and the tab keep-alive system.
  if (location.pathname.replace(/\/+$/, '') === '/vtuber-output') return <VtuberOutput />;
  return (
    <WorkspaceProvider>
      <Shell>
        <KeepAliveRoutes routes={ROUTES} />
      </Shell>
    </WorkspaceProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
