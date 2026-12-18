const { HttpError } = require('./error');

module.exports = (schema, src = 'body') => (req, res, next) => {
  const r = schema.safeParse(req[src]);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.') || src}: ${i.message}`).join(', ');
    return next(new HttpError(400, msg));
  }
  req[src] = r.data;
  next();
};
