import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/bebas-neue/400.css';
import './styles.css';
import App from './App';
import './styles/red-layout.css';
import './styles/appearance.css';
import './styles/proimage.css';
import './styles/videopro.css';
import './styles/media-nav.css';
import './styles/modus-refresh.css';
import { initAppearance } from './lib/appearance';
import { APP_VERSION } from './lib/changelog';

initAppearance();
document.title = `MODUS - v${APP_VERSION}`;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
