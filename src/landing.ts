import type { Account } from './game/persistence/account.ts';
import {
  connectPhantom,
  loginGuestSession,
  readStoredSession,
  verifyLogin,
  writeStoredSession,
} from './net/wallet.ts';

async function createGuestProfile(account: Account): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const id = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const callsign = `Guest${id.toString(36).toUpperCase()}`;
    if (await account.available(callsign)) {
      await account.create(callsign);
      return;
    }
  }
  throw new Error('Could not reserve a guest callsign. Try again.');
}

export function bindLanding(
  enter: () => Promise<void>, signal: AbortSignal, account: Account,
  actions: { arm(): void; cancel(): void; join(): void },
): void {
  const join = document.querySelector<HTMLButtonElement>('#land-join')!;
  const lobby = document.querySelector<HTMLButtonElement>('#land-play')!;
  const status = document.getElementById('land-status')!;
  const connect = document.querySelector<HTMLButtonElement>('#connect-wallet')!;
  connect.classList.toggle('hidden', !!readStoredSession());

  async function play(mode: 'join' | 'lobby' | 'wallet'): Promise<void> {
    const quick = mode === 'join';
    join.disabled = lobby.disabled = connect.disabled = true;
    status.textContent = mode === 'wallet' ? 'Confirm in Phantom…' : 'Connecting…';
    try {
      // Pointer lock and audio need the original click, before any network wait.
      if (quick) actions.arm();
      if (!readStoredSession()) {
        if (mode === 'wallet') {
          const signed = await connectPhantom();
          const auth = await verifyLogin(signed.wallet, signed.nonce, signed.signature);
          if (signal.aborted) return;
          writeStoredSession(auth.token, signed.wallet);
        } else await loginGuestSession();
      }
      signal.throwIfAborted();
      if (!await account.restore(false)) throw new Error('Session expired. Try again or reconnect Phantom.');
      if (quick && !account.profile) await createGuestProfile(account);
      signal.throwIfAborted();
    } catch (err) {
      if (quick) actions.cancel();
      if (signal.aborted) return;
      status.textContent = err instanceof Error && !(err instanceof TypeError)
        ? err.message : 'Could not reach the game server. Try again.';
      if (quick) join.querySelector('span')!.textContent = 'Retry Join';
      connect.classList.toggle('hidden', !!readStoredSession());
      join.disabled = lobby.disabled = connect.disabled = false;
      return;
    }

    history.pushState(null, '', '/play');
    document.title = 'LIQUIDATED · Team Deathmatch';
    document.body.classList.remove('landing');
    await enter();
    if (quick && !signal.aborted) actions.join();
  }

  window.addEventListener('popstate', () => location.reload(), { signal });
  join.addEventListener('click', () => void play('join'), { signal });
  lobby.addEventListener('click', () => void play('lobby'), { signal });
  connect.addEventListener('click', () => void play('wallet'), { signal });
}
