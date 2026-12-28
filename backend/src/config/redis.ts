import { ConnectionOptions } from 'bullmq';
import { env } from './env';

export function getRedisConnectionOptions(): ConnectionOptions {
  if (env.REDIS_URL) {
    const parsed = new URL(env.REDIS_URL);
    const isTls = parsed.protocol === 'rediss:';
    return {
      host: parsed.hostname,
      port: Number(parsed.port) || 6379,
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(isTls ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
  }

  return {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    ...(env.REDIS_PASSWORD ? { password: env.REDIS_PASSWORD } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}
