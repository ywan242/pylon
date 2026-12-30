'use strict';
// What's typed right after a click on a conversation, before its page can take it: kept here and given to the page once
// it has drawn (task-drawn), so it lands in that one's box. Only words: what a key does (an arrow, Escape) was meant for
// what's on screen, and a yes for a card is never given unseen.
const MOST = 2000;

// t: whose page it is; its keys are kept until typedIn takes them.
function keepTyped(t, wc) {
  if (t.typing || wc.isDestroyed()) return;
  let text = '';
  const on = (e, k) => {
    if (k.type !== 'keyDown' || k.meta || k.control || k.isComposing) return;
    if (k.key === 'Backspace') text = [...text].slice(0, -1).join('');
    else if (k.key === 'Enter') { if (k.shift || text.trim()) text += k.shift ? '\n' : SEND; }
    else if ([...k.key].length === 1 && text.length < MOST) text += k.key;
    else return;
    e.preventDefault();
  };
  wc.on('before-input-event', on);
  t.typing = () => { t.typing = null; if (!wc.isDestroyed()) wc.off('before-input-event', on); return text; };
}
const typedIn = (t) => (t.typing ? t.typing() : '');
const SEND = '\r'; // Return: what's before it is a message (task.js, typed)

module.exports = { keepTyped, typedIn };
