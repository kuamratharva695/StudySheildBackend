
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();

// Render proxy configuration
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors());
// keep the raw body: Cashfree's webhook signature is calculated over the exact bytes it sent
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(morgan('dev'));

// Admin panel page (one HTML file). It needs its own inline script, so it gets its own Content-Security-Policy.
app.get('/admin', (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'admin', 'admin.html'));
});

app.use('/api', routes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
