const config = require('./config');
const app = require('./app');
const prisma = require('./db');

const server = app.listen(config.port, '0.0.0.0', () => console.log(`Study Lock API running on http://localhost:${config.port}/api`));
const stop = async () => {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
