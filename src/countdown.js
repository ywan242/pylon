'use strict';
// A question that answers itself when nobody does (the Update Pylon card): it counts only while
// the user can see it and nothing would be cut off, starts over when they look away and come
// back, and stops for good once they touch anything. The clock is here, in Pylon's main process;
// the page only draws it.
//   ms: how long. canCount(): on show, and nothing else working. changed(until): the time it goes
//   off, or 0 while it isn't counting. fire(): time's up.
function countdown({ ms, canCount, changed, fire, every = 250 }) {
  let until = 0, over = false;
  const set = (v) => { if (v !== until) { until = v; changed(until); } };
  const end = () => { over = true; clearInterval(timer); };
  const tick = () => {
    if (over) return;
    if (!canCount()) { set(0); return; }
    // The Mac slept, or Pylon hung: nobody saw those seconds go by.
    const now = Date.now();
    if (!until || now - last > 3000) set(now + ms);
    else if (now >= until) { end(); fire(); }
    last = now;
  };
  let last = Date.now();
  const timer = setInterval(tick, every);
  return {
    touch() { if (!over && until) { end(); set(0); } }, // seen and touched: it waits from here on
    stop() { end(); },
  };
}
module.exports = { countdown };
