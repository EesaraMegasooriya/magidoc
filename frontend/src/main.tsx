import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import { MOBILE_QUERY } from './lib/useIsMobile';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ConfirmHost } from './components/ConfirmHost';
import './index.css';
import { initTheme } from './store/theme';
import { installChunkErrorRecovery } from './lib/version';
import { UpdateBanner } from './components/UpdateBanner';

initTheme();
installChunkErrorRecovery();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <ConfirmHost />
        <UpdateBanner />
        <Toaster
          position={window.matchMedia(MOBILE_QUERY).matches ? 'top-center' : 'bottom-right'}
          gutter={8}
          toastOptions={{
            duration: 3500,
            style: {
              background: 'var(--surface)',
              color: 'var(--fg)',
              border: '1px solid var(--border-strong)',
              boxShadow: '0 10px 30px -10px rgb(0 0 0 / 0.25)',
              fontSize: 13,
              borderRadius: 10,
              padding: '10px 14px',
            },
            success: { iconTheme: { primary: 'var(--success)', secondary: 'var(--surface)' } },
            error: { iconTheme: { primary: 'var(--danger)', secondary: 'var(--surface)' } },
          }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
