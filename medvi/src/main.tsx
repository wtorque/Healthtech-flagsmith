import { createRoot } from 'react-dom/client';
import flagsmith from '@flagsmith/flagsmith';
import { FlagsmithProvider } from '@flagsmith/flagsmith/react';
import { ErrorBoundary } from '@/components/error-boundary';
import Home from '@/pages/home';
import { registerPwa } from '@/lib/register-pwa';
import { ENVIRONMENT_KEY, DEFAULT_FLAGS, anonymousId } from '@/lib/flags';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <FlagsmithProvider
      flagsmith={flagsmith}
      options={{
        environmentID: ENVIRONMENT_KEY,
        identity: anonymousId(),
        // Records which version an anonymous visitor saw and which buttons they tap.
        enableEvents: true,
        defaultFlags: DEFAULT_FLAGS,
        // If Flagsmith is unreachable the app keeps working on DEFAULT_FLAGS.
        onError: (error: Error) => console.warn('Flagsmith unavailable, using defaults:', error.message),
      }}
    >
      <Home />
    </FlagsmithProvider>
  </ErrorBoundary>,
);
registerPwa();
