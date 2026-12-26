import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './hooks/useAuth.jsx';
import { ToastProvider } from './hooks/useToast.jsx';
import { ConfirmProvider } from './hooks/useConfirm.jsx';
import consumeImpersonationHandoff from './utils/impersonationHandoff.js';
import { clearSwCachesAndReload } from './utils/lazyPage.js';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event?.preventDefault?.();
    clearSwCachesAndReload();
  });
}

const root = ReactDOM.createRoot(document.getElementById('root'));

consumeImpersonationHandoff()
  .catch(() => null)
  .then((handoffError) => root.render(
    <React.StrictMode>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <ToastProvider initialError={handoffError}>
          <ConfirmProvider>
            <AuthProvider>
              <App />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </BrowserRouter>
    </React.StrictMode>
  ));
