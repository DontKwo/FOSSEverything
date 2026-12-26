import React from 'react';
import ReactDOM from 'react-dom/client';
import '@dontkwo/astryx-ui/themeTokens.css';
import './theme.css';
import './styles/app-template.css';
import { App } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
