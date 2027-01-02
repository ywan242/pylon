'use strict';
// The card to sign in to Claude or ChatGPT, where Pylon runs on a server (src/signin-far.js, docs/SERVER-SIGNIN.md). Its page opens
// in this phone's browser: Claude's shows a code to bring back (paste), ChatGPT's asks for the one on the card (type).
// Kept on the phone until it's over, for a phone that puts Pylon away meanwhile: that the page was opened, and what's in the box.
// It counts for one try only (c.run): the next one has another address.
const aiAt = (id) => (id ? `pylon-ai-${id}` : 'pylon-ai'); // (each of this phone's Pylons has its own: pylons.js)

// o: { S, keep, kept, esc, call, drop, drawCard, mac }
function aiCard({ S, keep, kept, esc, call, drop, drawCard, mac }) {
  let busy = '', told = 0;
  const KEY = () => aiAt(S.dev && S.dev.id);
  const now = (c) => `${c.run} ${c.detail}`; // (sent, until it says something else)
  const mine = (c) => { const x = kept(KEY()); return x && x.run === c.run ? x : { run: c.run, talk: c.id, v: '' }; };
  const note = (c, patch) => keep(KEY(), Object.assign(mine(c), patch));
  const going = (c) => !!c.checking || busy === now(c);
  const opened = (c) => !!(c.opened || mine(c).opened);
  // Said once more when it may not have gone: the phone's browser came to the front as it was said.
  const tell = (c) => { if (S.up && !c.opened && told !== c.run) { told = c.run; call('ai', { does: 'opened', ai: c.q.slice(3) }).catch(() => { told = 0; }); } };
  const page = (c, words, cls) => (c.url && !going(c) ? `<a class="bt ${cls}" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" data-aipage>${words}</a>` : `<button class="bt ${cls}" disabled>${words}</button>`);
  return {
    // What else its look follows (drawCard's key).
    key: (c) => (c && c.k === 'ai' ? [opened(c), busy === now(c)] : 0),
    html(c) {
      const say = `<div class="d${c.bad ? ' bad' : ''}">${esc(c.detail)}</div>`;
      if (!c.way) return say;
      if (c.way === 'type') return `${say}<div class="aitype" aria-label="Code">${esc(c.type || ' ')}</div>${page(c, 'Copy code and open the page', 'p big')}`;
      if (!opened(c)) return `${say}${page(c, `Open ${esc(c.name)}’s page`, 'p big')}`;
      if (!c.opened) tell(c);
      const v = mine(c).v, wait = going(c);
      return `${say}<input class="aicode${c.bad ? ' bad' : ''}" id="aicode" aria-label="Code" placeholder="Code" value="${esc(v)}" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" ${wait ? 'disabled' : ''}>`
        + `<div class="bs">${page(c, 'Open the page', 'soft')}<button class="bt p" data-aigo ${wait || !v.trim() ? 'disabled' : ''}>${wait ? 'Signing in…' : 'Continue'}</button></div>`;
    },
    // Its link tapped: the browser follows it by itself.
    page(c) {
      if (c.type) navigator.clipboard.writeText(c.type).catch(() => drop('Couldn’t copy it. Type it there.'));
      note(c, { opened: true }); tell(c);
      setTimeout(drawCard, 400); // (the link stays what it was until the browser has it)
    },
    // Typed or pasted; what's pasted goes on by itself.
    typed(c, input, pasted) {
      note(c, { v: input.value });
      if (pasted && input.value.trim()) this.send(c);
      else document.querySelector('[data-aigo]').disabled = !input.value.trim();
    },
    async send(c) {
      const code = mine(c).v.trim();
      if (!code || going(c)) return;
      if (!S.up) { drop(`Not connected to ${mac()}. The code wasn’t sent.`); return; }
      const i = document.querySelector('#aicode'); if (i) i.blur();
      busy = now(c); drawCard();
      try { await call('ai', { does: 'code', ai: c.q.slice(3), code }); } catch (e) { drop(S.up ? e.message : 'The connection was lost. Check whether the code went.'); }
      // (What came of it comes with the card, a moment after.)
      setTimeout(() => { if (busy) { busy = ''; drawCard(); } }, 1500);
    },
    // The conversation it was kept for shows another try, or none: nothing of it stays here.
    over(talk, cards) { const x = kept(KEY()); if (x && x.talk === talk && !cards.some((c) => c.k === 'ai' && c.run === x.run)) keep(KEY(), null); },
  };
}
module.exports = { aiCard, aiAt };
