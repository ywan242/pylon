'use strict';
// The Talk mark in the message box, beside Send: a call begun there is with that agent (docs/VOICE.md). Main says how it is
// (voice-main.js, talkMark), in the conversation's own view: '' none (voice can't be used, or not with this one), 'can', or
// 'on' while a call goes on: the strip stands over the box then, and the mark's place stays empty, so nothing moves.
// off: its Mac can't be reached; it stays in its place, dim.
const TALK_MARK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7v2M5 4.5v7M8 2.5v11M11 4.5v7M14 7v2"/></svg>';
const talkMark = (t, off) => (t.talk ? `<button type="button" class="ui-button ui-icon-button ic talkb${t.talk === 'on' && !off ? ' away' : ''}"${off ? ' disabled' : ''} data-act="talk" aria-label="Talk to ${esc(t.name)}" data-tip="Talk to ${esc(t.name)} (⌥Space)">${TALK_MARK}</button>` : '');
