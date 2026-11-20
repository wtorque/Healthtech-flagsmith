import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/components/error-boundary';
import Home from '@/pages/home';
import { registerPwa } from '@/lib/register-pwa';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Home />
  </ErrorBoundary>,
);
registerPwa();
