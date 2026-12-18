class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code; // optional machine-readable code, e.g. 'SUSPENDED'
  }
}
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (req, res) => res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON body' });
  if (err.code === 'P2023') return res.status(404).json({ message: 'Not found (invalid id)' });
  if (err.code === 'P2002') return res.status(409).json({ message: 'Already exists' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? 'Internal server error' : err.message, ...(status < 500 && typeof err.code === 'string' ? { code: err.code } : {}) });
};
module.exports = { HttpError, asyncHandler, notFound, errorHandler };
