import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/google-sans-flex/wght.css';
import '@fontsource-variable/roboto/wght.css';
import '@xyflow/react/dist/style.css';
import './styles.css';
import './material.css';
import './workspace.css';
import './motion.css';
import './launcher.css';
import './popups.css';
import './tour.css';
import './auth.css';
import './design.css';
import App from './App';
import { AppErrorBoundary } from './components/ErrorPages';
import { applyAppearance } from './appearance';
import { installMotionTokens } from './motion';

installMotionTokens(document.documentElement);

try {
  applyAppearance(localStorage.getItem('branchboard.theme') ?? 'system');
} catch {
  /* Safe defaults when storage is disabled. */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);

// Offline shell: production builds only (dev and tests never register a worker).
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      /* The app works without it; offline reloads simply are not available. */
    });
  });
