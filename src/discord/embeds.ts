import { EmbedBuilder } from 'discord.js';
import type { Track } from '../music/queue-manager.js';
import { formatDuration, truncate } from '../shared/utils/format.js';
import type { YoutubeTrackMetadata } from '../music/audio-source.js';

export const COLOR_PRIMARY = 0x5865f2;
export const COLOR_ERROR = 0xed4245;
export const COLOR_SUCCESS = 0x57f287;
export const COLOR_WARNING = 0xfee75c;

export function nowPlayingEmbed(
  track: Track,
  opts: { title?: string; queuePosition?: number } = {},
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle(opts.title ?? 'Now playing')
    .setDescription(`[${truncate(track.title, 256)}](${track.url})`)
    .addFields(
      { name: 'Duration', value: formatDuration(track.durationSeconds), inline: true },
      { name: 'Requested by', value: `<@${track.requestedBy}>`, inline: true },
    );

  if (track.author) {
    embed.addFields({ name: 'Channel', value: truncate(track.author, 100), inline: true });
  }
  if (opts.queuePosition !== undefined) {
    embed.addFields({ name: 'Position in queue', value: String(opts.queuePosition), inline: true });
  }
  if (track.thumbnailUrl) {
    embed.setThumbnail(track.thumbnailUrl);
  }
  return embed;
}

export function errorEmbed(message: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLOR_ERROR).setTitle('Error').setDescription(message);
}

export function infoEmbed(title: string, description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLOR_PRIMARY).setTitle(title).setDescription(description);
}

export function successEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLOR_SUCCESS).setDescription(description);
}

export function warningEmbed(title: string, description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLOR_WARNING).setTitle(title).setDescription(description);
}

export function searchResultsEmbed(query: string, results: YoutubeTrackMetadata[]): EmbedBuilder {
  const lines = results.map(
    (result, index) =>
      `**${index + 1}.** [${truncate(result.title, 80)}](${result.url})\n` +
      `${result.author ?? 'Unknown channel'} • ${formatDuration(result.durationSeconds)}`,
  );
  return new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle(`Search results for "${truncate(query, 80)}"`)
    .setDescription(lines.join('\n\n'))
    .setFooter({ text: 'Choose a track below, or Cancel. This selection will expire soon.' });
}
