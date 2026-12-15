import { env } from './config/env.js';
import { createApp } from './app.js';

const { app, queue } = createApp();

// Periodic retention cleanup of expired encrypted biometric media (every 30 minutes)
const cleanupInterval = setInterval(() => {
  void queue.purgeExpiredMedia().then((count) => {
    if (count > 0) {
      console.log(`[retention] Purged ${count} expired verification media items`);
    }
  });
}, 30 * 60 * 1000);
cleanupInterval.unref();

app.listen(env.PORT, () => {
  console.log(`[aalo-verification-server] listening on port ${env.PORT} (${env.NODE_ENV})`);
});
