// What the app does. Each export is a function in app.json: it gets its arguments and ctx
// (ctx.items, ctx.data, ctx.conn, ctx.emit, ctx.notify, ctx.by, ctx.me). See pyl apps guide.
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, here

exports.day = async ({ date = today() }, ctx) => {
  const day = (await ctx.items.get(date)) || {};
  return { date, notes: day.notes || [] };
};

exports.add = async ({ text, date = today() }, ctx) => {
  const day = (await ctx.items.get(date)) || {};
  const notes = (day.notes || []).concat({ text, by: ctx.by.name, at: Date.now() });
  await ctx.items.set(date, { notes });
  ctx.emit('note.added', { date, by: ctx.by.name });
};
