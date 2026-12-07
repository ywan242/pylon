// What the app does. Each export is a function in app.json: it gets its arguments and ctx
// (ctx.data, ctx.conn, ctx.emit, ctx.notify, ctx.by, ctx.me). See pyl apps guide.
// Its state is plain files in data/, the shapes app.json's "data" gives: agents may edit them
// directly with any tool, so each function reads them fresh and keeps nothing in memory.
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, here
const dayFile = (date) => `days/${date}.json`;

exports.day = async ({ date = today() }, ctx) => {
  const day = await ctx.data.read(dayFile(date), { notes: [] });
  return { date, notes: day.notes };
};

exports.add = async ({ text, date = today() }, ctx) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A date is YYYY-MM-DD.');
  const day = await ctx.data.read(dayFile(date), { notes: [] });
  day.notes.push({ text, by: ctx.by.agent ? `${ctx.by.name} · ${ctx.by.agent}` : ctx.by.name, at: Date.now() });
  await ctx.data.write(dayFile(date), day);
  ctx.emit('note.added', { date, by: ctx.by.name });
};

// Optional: what app.json's schemas can't say. Pylon runs it after the files are edited from
// outside and tells the agent what's wrong. It only reads.
exports.checkData = async ({ files }) =>
  files.filter((f) => f.startsWith('days/') && !/^days\/\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => `data/${f}: a day's file is named for the day, like days/2026-12-06.json.`);
