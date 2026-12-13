const app = require('./src/app');
const connectDB = require('./src/config/database');
const ensureDefaults = require('./src/config/ensureDefaults');
require('dotenv').config();

const PORT = process.env.PORT || 5000;

connectDB().then(async () => {
  await ensureDefaults();
  // Employees whose last working day is over are moved to 'exited' and their login disabled
  const { applyDueExits } = require('./src/services/exitService');
  const runExits = () => applyDueExits()
    .then((n) => n && console.log(`Exit: ${n} employee(s) moved to exited`))
    .catch((err) => console.error('Exit job failed:', err.message));
  runExits();
  setInterval(runExits, 60 * 60 * 1000);
  app.listen(PORT, () => {
    console.log(`✅ Server running on port ${PORT} [${process.env.NODE_ENV}]`);
  });
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err.message);
  process.exit(1);
});
