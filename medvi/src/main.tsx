import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import flagsmith from '@flagsmith/flagsmith';
import { FlagsmithProvider } from '@flagsmith/flagsmith/react';
import { ErrorBoundary } from '@/components/error-boundary';
import Home from '@/pages/home';
import ComparePage from '@/pages/compare';
import ChatPage from '@/pages/chat';
import TranslatorPage from '@/pages/translator';
import { registerPwa } from '@/lib/register-pwa';
import { ENVIRONMENT_KEY, DEFAULT_FLAGS, anonymousId } from '@/lib/flags';
import './index.css';

// A few screens, switched by the URL hash, so no router is needed.
function Screen() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => { setHash(window.location.hash); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  if (hash === '#compare') return <ComparePage />;
  if (hash === '#chat') return <ChatPage />;
  if (hash === '#translator') return <TranslatorPage />;
  return <Home />;
}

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
      <Screen />
    </FlagsmithProvider>
  </ErrorBoundary>,
);
registerPwa();
