import { ARENAS } from './game/maps/arenas.ts';
import { MODES } from './game/modes.ts';
import type { Account } from './game/persistence/account.ts';
import type { JoinTarget, RoomInfo } from './net/protocol.ts';
import {
  apiBase,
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

async function get<T>(path: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(`${apiBase()}${path}`, { signal });
    return res.ok ? await res.json() as T : null;
  } catch { return null; }
}

export function bindLanding(
  enter: () => Promise<void>, signal: AbortSignal, account: Account, code: string,
  actions: { arm(): void; cancel(): void; join(target: JoinTarget): void },
): void {
  const join = document.querySelector<HTMLButtonElement>('#land-join')!;
  const lobby = document.querySelector<HTMLButtonElement>('#land-play')!;
  const status = document.getElementById('land-status')!;
  const connect = document.querySelector<HTMLButtonElement>('#connect-wallet')!;
  const label = join.querySelector('span')!;
  let target: JoinTarget = { quick: 'any' };
  connect.classList.toggle('hidden', !!readStoredSession());

  if (code) void preview();
  else void get<{ players: number }>('/health', signal).then(data => {
    if (data?.players) document.getElementById('land-online')!.textContent = `${data.players} online now`;
  });

  /** Say what the link leads to before asking anybody to click it. */
  async function preview(): Promise<void> {
    target = { code };
    label.textContent = 'Join match';
    const data = await get<{ room: RoomInfo }>(`/room?code=${encodeURIComponent(code)}`, signal);
    if (signal.aborted) return;
    if (!data) {
      target = { quick: 'any' };
      label.textContent = 'Play';
      status.textContent = 'That match has ended. Hit Play for another one.';
      return;
    }
    const { room } = data;
    document.querySelector<HTMLImageElement>('#land-invite-map')!.src = `/previews/${room.map}.jpg`;
    document.getElementById('land-invite-name')!.textContent = room.name;
    document.getElementById('land-invite-mode')!.textContent = `${MODES[room.mode].name} · ${ARENAS[room.map]}`;
    document.getElementById('land-invite-seats')!.textContent = `${room.humans} of ${room.seats} players in`;
    document.getElementById('land-invite')!.classList.remove('hidden');
    document.getElementById('land-copy')!.textContent = 'You’ve been invited to a match.';
  }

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
      if (quick) label.textContent = 'Try again';
      connect.classList.toggle('hidden', !!readStoredSession());
      join.disabled = lobby.disabled = connect.disabled = false;
      return;
    }

    history.pushState(null, '', '/play');
    document.body.classList.remove('landing');
    await enter();
    if (quick && !signal.aborted) actions.join(target);
  }

  window.addEventListener('popstate', () => location.reload(), { signal });
  join.addEventListener('click', () => void play('join'), { signal });
  lobby.addEventListener('click', () => void play('lobby'), { signal });
  connect.addEventListener('click', () => void play('wallet'), { signal });
}
