import {
  connectPhantom,
  fetchSessionProfile,
  loginGuestSession,
  readStoredSession,
  verifyLogin,
  writeStoredSession,
  clearStoredSession,
} from './net/wallet.ts';

export function bindLanding(enter: () => void, signal: AbortSignal): void {
  const authBox = document.getElementById('land-auth')!;
  const playLink = document.getElementById('land-play')!;
  const status = document.getElementById('land-status')!;
  const connect = document.querySelector<HTMLButtonElement>('#connect-wallet')!;
  const guest = document.querySelector<HTMLButtonElement>('#play-guest')!;

  function play(replace = false): void {
    if (signal.aborted) return;
    if (replace) history.replaceState(null, '', '/play');
    else history.pushState(null, '', '/play');
    document.title = 'LIQUIDATED · The Gauntlet';
    document.body.classList.remove('landing');
    enter();
  }

  async function login(wallet: boolean): Promise<void> {
    connect.disabled = guest.disabled = true;
    status.textContent = wallet ? 'Confirm in Phantom…' : 'Connecting…';
    try {
      if (wallet) {
        const signed = await connectPhantom();
        const auth = await verifyLogin(signed.wallet, signed.nonce, signed.signature);
        writeStoredSession(auth.token, signed.wallet);
      } else await loginGuestSession();
      play();
    } catch (err) {
      status.textContent = err instanceof Error && !(err instanceof TypeError)
        ? err.message : 'Could not reach the game server. Try again.';
      connect.disabled = guest.disabled = false;
    }
  }

  async function restore(): Promise<void> {
    status.textContent = '';
    const session = readStoredSession();
    if (session) {
      status.textContent = 'Restoring session…';
      try {
        const data = await fetchSessionProfile(session.token, signal);
        if (signal.aborted) return;
        status.textContent = '';
        if (data) {
          if (data.wallet) writeStoredSession(session.token, data.wallet);
          if (!data.profile) play(true);
          else playLink.classList.remove('hidden');
          return;
        }
        clearStoredSession();
      } catch {
        status.textContent = 'Could not reach the game server.';
      }
    }
    authBox.classList.remove('hidden');
  }

  window.addEventListener('popstate', () => location.reload(), { signal });
  playLink.addEventListener('click', e => { e.preventDefault(); play(); }, { signal });
  connect.addEventListener('click', () => void login(true), { signal });
  guest.addEventListener('click', () => void login(false), { signal });
  void restore();
}
