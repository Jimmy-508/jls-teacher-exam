import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { initializeAppearanceSettings } from './services/appearanceService';
import { USER_SETTINGS_STORAGE_KEY } from './services/userSettingsService';
import './styles.css';

const disposeAppearance = applySavedAppearanceSettings();
import.meta.hot?.dispose(disposeAppearance);

function applySavedAppearanceSettings() {
  try {
    const rawSettings = window.localStorage.getItem(USER_SETTINGS_STORAGE_KEY);
    return initializeAppearanceSettings(rawSettings ? JSON.parse(rawSettings) : undefined);
  } catch {
    return initializeAppearanceSettings(undefined);
  }
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
