import { store } from '../lib/store';
import { go, useStoreVersion } from './kit';

export function SyncBanner() {
  useStoreVersion();
  const { state, message } = store.status;
  const pending = store.outbox.length;
  if (store.storageError) return <div className="banner error">{store.storageError}</div>;
  if (state === 'offline')
    return (
      <div className="banner offline" role="status">
        <span>{pending ? `Offline · ${pending} change${pending > 1 ? 's' : ''} saved on this phone, will upload automatically.` : 'Offline · showing the copy saved on this phone.'}</span>
      </div>
    );
  if (state === 'auth')
    return (
      <div className="banner error" role="alert">
        <span>{message}</span>
        <button className="tlink" onClick={() => go('login')}>
          Sign in
        </button>
      </div>
    );
  if (state === 'error')
    return (
      <div className="banner error" role="alert">
        <span>{message}</span>
        <button className="tlink" onClick={() => go('settings')}>
          Fix
        </button>
      </div>
    );
  return null;
}
