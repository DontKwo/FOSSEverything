import React from 'react';
import { createRoot } from 'react-dom/client';
import './astryx/themeTokens.css';
import { App } from './App';

window.addEventListener('error', (ev: ErrorEvent): void => {
  // Global uncaught error handler registration (Rule 63).
  void ev;
});

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
