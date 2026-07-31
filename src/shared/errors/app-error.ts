/**
 * Base class for all expected/handled application errors.
 *
 * These are errors that should be shown to the Discord user as a friendly
 * message (via an ephemeral reply) rather than treated as a crash. Anything
 * that is NOT an AppError is considered unexpected and is logged with full
 * detail while the user only sees a generic failure message.
 */
export class AppError extends Error {
  public readonly userMessage: string;

  constructor(userMessage: string, options?: { cause?: unknown }) {
    super(userMessage);
    this.name = new.target.name;
    this.userMessage = userMessage;
    if (options?.cause !== undefined) {
      // Error.cause is supported in ES2022 but keep this explicit for clarity.
      (this as { cause?: unknown }).cause = options.cause;
    }
    Error.captureStackTrace?.(this, new.target);
  }
}

/** The user isn't in a voice channel, or isn't in the same one as the bot. */
export class VoiceChannelError extends AppError {}

/** A requested queue operation was invalid (bad position, empty queue, etc). */
export class QueueError extends AppError {}

/** Resolving/streaming a track from YouTube failed. */
export class AudioSourceError extends AppError {}

/** A playlist operation violated an ownership, uniqueness, or size rule. */
export class PlaylistError extends AppError {}

/** Environment/configuration is invalid at startup. */
export class ConfigError extends AppError {}
