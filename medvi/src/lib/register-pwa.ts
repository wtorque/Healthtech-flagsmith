// Cache only the compiled production shell, never development pages or input.
export function registerPwa() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(registration => registration.update())
      // Browsers may disable workers. The online app must still work normally.
      .catch(() => console.warn('App-shell offline cache is unavailable.'));
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
