import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);

// Offline support: the app opens even with no internet. Updates install on the next launch.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker not registered', e));
  });
}

// Ask the browser not to clear this app's storage when the phone is low on space.
navigator.storage?.persist?.().catch(() => undefined);
