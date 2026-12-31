'use strict';
const assert = require('node:assert/strict');
const { whatChanged, batchChanges } = require('../src/web-outline');

const buttons = Array.from({ length: 60 }, (_, i) => `- button "Review ${i}" [ref_${i + 1}]`);
const page = buttons.join('\n');
const read = { step: 3, doc: 'tab 2', body: page };
const after = (now) => batchChanges('old', 'tab 1', now, read.doc, 'demo', read);
const whole = (now) => '\nThe page now:\n' + now;

assert.match(after(page), /matches step 3/);
const renamed = page.replace('Review 7"', 'Done"');
const summary = after(renamed);
assert.match(summary, /since step 3/);
assert.ok(summary.includes('- button "Done" [ref_8]'));
assert.ok(summary.includes('Gone: ' + buttons[7]));
assert.ok(summary.length < page.length / 10);

// A new document can have identical text and recycled ref numbers.
assert.equal(batchChanges('old', 'tab 1', page, 'tab 3', 'demo', read), whole(page));
assert.equal(batchChanges('old', 'tab 1', page, 'tab 2', 'demo'), whole(page));
assert.equal(batchChanges(page, 'tab 2', renamed, 'tab 2', 'demo'), whatChanged(page, renamed, true, 'demo'));
assert.equal(after(''), '');

const sorted = [buttons.at(-1), ...buttons.slice(0, -1)].join('\n');
for (const changed of [sorted, sorted.replace('Review 59', 'Done'), '  ' + page]) {
  assert.equal(after(changed), whole(changed));
}
// Removing several controls must identify which ones remain.
const remaining = buttons.slice(8).join('\n');
const removed = after(remaining);
for (const line of buttons.slice(0, 8)) assert.ok(removed.includes(line));
assert.ok(removed.length < remaining.length);
assert.equal(after(buttons[0]), whole(buttons[0]));
