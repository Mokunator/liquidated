import './landing.css';
import {
  connectPhantom,
  fetchSessionProfile,
  loginGuestSession,
  readStoredSession,
  verifyLogin,
  writeStoredSession,
  clearStoredSession,
} from './net/wallet.ts';

const authBox = document.getElementById('land-auth');
const playLink = document.getElementById('land-play');
const statusEl = document.getElementById('land-status');
const connectBtn = document.getElementById('connect-wallet') as HTMLButtonElement | null;
const guestBtn = document.getElementById('play-guest') as HTMLButtonElement | null;

function setStatus(message: string): void {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.classList.toggle('hidden', !message);
}

function showPlay(): void {
  authBox?.classList.add('hidden');
  playLink?.classList.remove('hidden');
}

function showAuth(): void {
  playLink?.classList.add('hidden');
  authBox?.classList.remove('hidden');
}

function setBusy(busy: boolean): void {
  if (connectBtn) connectBtn.disabled = busy;
  if (guestBtn) guestBtn.disabled = busy;
}

async function restoreLanding(): Promise<void> {
  const session = readStoredSession();
  if (!session) {
    showAuth();
    return;
  }
  try {
    const restored = await fetchSessionProfile(session.token);
    if (!restored) {
      clearStoredSession();
      showAuth();
      return;
    }
    if (restored.wallet) writeStoredSession(session.token, restored.wallet);
    if (restored.profile) showPlay();
    else location.replace('/play');
  } catch {
    showAuth();
    setStatus('Could not reach the server');
  }
}

connectBtn?.addEventListener('click', () => {
  void (async () => {
    setBusy(true);
    setStatus('');
    try {
      const signed = await connectPhantom();
      const auth = await verifyLogin(signed.wallet, signed.nonce, signed.signature);
      writeStoredSession(auth.token, signed.wallet);
      location.href = '/play';
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Login failed');
      setBusy(false);
    }
  })();
});

guestBtn?.addEventListener('click', () => {
  void (async () => {
    setBusy(true);
    setStatus('');
    try {
      await loginGuestSession();
      location.href = '/play';
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not start a guest session');
      setBusy(false);
    }
  })();
});

void restoreLanding();
