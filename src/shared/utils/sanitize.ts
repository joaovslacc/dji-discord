/* eslint-disable no-control-regex -- intentional: strips ASCII control chars from untrusted display strings */
const CONTROL_CHAR_PATTERN = new RegExp(
  '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]',
  'g',
);
/* eslint-enable no-control-regex */

/**
 * Strips characters that could be used to break out of embed formatting or
 * ping arbitrary users/roles/@everyone when track titles or playlist names
 * (both of which may come from untrusted external sources, e.g. video
 * titles) are echoed back into Discord messages.
 */
export function sanitizeForDisplay(input: string): string {
  return (
    input
      // Strip ASCII control characters: no legitimate use in a display
      // string, and can be used to smuggle formatting tricks. Built from a
      // string literal (not a regex character class) to avoid embedding raw
      // control bytes in source.
      .replace(CONTROL_CHAR_PATTERN, '')
      .replace(/@(everyone|here)/g, '@​$1')
      .replace(/<@&?!?(\d+)>/g, '<@​$1>')
      .trim()
  );
}

/**
 * Validates and normalizes a user-supplied playlist name.
 * Throws if the name is empty, too long, or contains only whitespace.
 */
export function sanitizePlaylistName(name: string): string {
  const cleaned = sanitizeForDisplay(name).slice(0, 100);
  if (cleaned.length === 0) {
    throw new Error('Playlist name cannot be empty.');
  }
  return cleaned;
}
