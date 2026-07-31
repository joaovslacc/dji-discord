// Ensures src/config/environment.ts (imported transitively by things like
// the logger and the database module) has the required variables present
// before any test module is evaluated. Tests never talk to a real Discord
// bot, but the env validation runs unconditionally at import time.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client-id';
process.env.NODE_ENV ??= 'test';
process.env.LOG_LEVEL ??= 'error';
