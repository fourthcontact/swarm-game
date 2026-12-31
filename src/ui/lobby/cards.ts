/** Multiplayer cards (#162): messages, the desync card and the Multiplayer entry. */

import { relayField } from '../menu/settings';

import { el } from '../common/dom';

/** A dialog with a title, a line of text and some buttons (a lost host, a refused join…). */
export function messageCard(title: string, text: string, buttons: { label: string; primary?: boolean; on: () => void }[]): HTMLDivElement {
  const m = el(`<div class="screen modal dim"><div class="card"><h2></h2><p></p><div class="row end"></div></div></div>`);
  m.querySelector('h2')!.textContent = title;
  m.querySelector('p')!.textContent = text;
  const row = m.querySelector('.row')!;
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.textContent = b.label;
    if (b.primary) btn.className = 'primary';
    btn.addEventListener('click', b.on);
    row.appendChild(btn);
  }
  return m;
}

/**
 * Players' games stopped matching (#165): the match is halted. Everyone can
 * download a report; the host can send everyone the agreed world (resync)
 * or play on as is.
 */
export function desyncCard(o: {
  when: string;
  host: boolean;
  download: () => void;
  resync?: () => void;
  resume?: () => void;
  leave: () => void;
}): { el: HTMLDivElement; detail: (text: string) => void; canResync: (on: boolean) => void } {
  const m = el(`
    <div class="screen modal dim">
      <div class="card">
        <h2>The games stopped matching</h2>
        <p></p>
        <p class="hint detail">${o.host ? 'Comparing everyone’s game…' : 'Waiting for the host to compare everyone’s game…'}</p>
        <p class="hint">A report helps us find the cause: download it and send it to the developers.</p>
        <div class="menu-buttons">
          ${o.host ? '<button class="primary" data-a="resync" disabled>Resync and continue</button><button data-a="resume">Play on as is</button>' : ''}
          <button data-a="download">Download report</button>
          <button data-a="leave">Leave room</button>
        </div>
      </div>
    </div>`);
  m.querySelector('p')!.textContent = `At ${o.when}, players’ games disagreed about the match, so it has stopped for everyone.${o.host ? '' : ' The host can resync everyone, or play on.'}`;
  const detail = m.querySelector('.detail') as HTMLElement;
  const resync = m.querySelector('[data-a=resync]') as HTMLButtonElement | null;
  resync?.addEventListener('click', () => o.resync?.());
  m.querySelector('[data-a=resume]')?.addEventListener('click', () => o.resume?.());
  m.querySelector('[data-a=download]')!.addEventListener('click', o.download);
  m.querySelector('[data-a=leave]')!.addEventListener('click', o.leave);
  return {
    el: m,
    detail: (text) => (detail.textContent = text),
    canResync: (on) => {
      if (resync) resync.disabled = !on;
    },
  };
}

/** A match saved when everyone lost touch (#191), as the Multiplayer menu lists it. */
export interface SavedMatchItem {
  label: string;
  open: () => void;
  del: () => void;
}

/** The Multiplayer entry: host a room, or paste a link to join one. */
export function multiplayerMenu(h: { host: () => void; join: (link: string) => void; back: () => void; saved?: SavedMatchItem[] }): HTMLDivElement {
  const m = el(`
    <div class="screen modal">
      <div class="card">
        <h2>Multiplayer</h2>
        <p class="hint">Play with friends over the internet, up to twelve of you on a Giant map. Host a room and send them the link: no accounts, no server.</p>
        <div class="menu-buttons">
          <button class="primary" data-a="host">Host a game</button>
        </div>
        <div class="field">
          <label>Join a game <small>paste the link your host sent</small></label>
          <div class="row"><input class="join" spellcheck="false" placeholder="https://…#room=…"><button class="small" data-a="join">Join</button></div>
        </div>
        <div class="field saved-matches" hidden>
          <label>Saved matches <small>picked up where everyone lost touch</small></label>
          <div class="saved-list"></div>
        </div>
        <div class="relay-field"></div>
        <div class="row end"><button data-a="back">Back</button></div>
      </div>
    </div>`);
  m.querySelector('.relay-field')!.replaceWith(relayField());
  // matches saved when everyone lost touch (#191): open the room again, or forget it
  const saved = h.saved ?? [];
  const list = m.querySelector('.saved-list')!;
  (m.querySelector('.saved-matches') as HTMLElement).hidden = saved.length === 0;
  for (const s of saved) {
    const row = el(`<div class="row saved-match"><span class="grow"></span><button class="small primary" data-a="open">Open</button><button class="small" data-a="del">Delete</button></div>`);
    row.querySelector('span')!.textContent = s.label;
    row.querySelector('[data-a=open]')!.addEventListener('click', s.open);
    row.querySelector('[data-a=del]')!.addEventListener('click', s.del);
    list.appendChild(row);
  }
  const input = m.querySelector('.join') as HTMLInputElement;
  m.querySelector('[data-a=host]')!.addEventListener('click', h.host);
  m.querySelector('[data-a=join]')!.addEventListener('click', () => h.join(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') h.join(input.value);
  });
  m.querySelector('[data-a=back]')!.addEventListener('click', h.back);
  return m;
}
