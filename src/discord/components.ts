import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import type { YoutubeTrackMetadata } from '../music/audio-source.js';
import type { GuildPlayer } from '../music/guild-player.js';
import type { LoopMode } from '../music/queue-manager.js';
import { COLOR_PRIMARY } from './embeds.js';
import { formatDuration, truncate } from '../shared/utils/format.js';

export interface QueuePage {
  embed: EmbedBuilder;
  page: number;
  totalPages: number;
}

/** Builds one page of the /queue view. Clamps `page` into the valid range. */
export function buildQueuePage(
  player: GuildPlayer,
  requestedPage: number,
  pageSize: number,
): QueuePage {
  const current = player.queue.getCurrent();
  const upcoming = player.queue.getUpcoming();
  const totalPages = Math.max(1, Math.ceil(upcoming.length / pageSize));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const start = (page - 1) * pageSize;
  const pageItems = upcoming.slice(start, start + pageSize);

  const nowPlayingLine = current
    ? `**Now playing:** [${truncate(current.title, 80)}](${current.url}) — ${formatDuration(current.durationSeconds)} • requested by <@${current.requestedBy}>`
    : '_Nothing is currently playing._';

  const lines = pageItems.map(
    (track, index) =>
      `**${start + index + 1}.** [${truncate(track.title, 60)}](${track.url}) — ${formatDuration(track.durationSeconds)} • <@${track.requestedBy}>`,
  );

  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle('Queue')
    .setDescription(
      `${nowPlayingLine}\n\n${lines.length ? lines.join('\n') : '_No upcoming tracks._'}`,
    )
    .setFooter({
      text: `Page ${page}/${totalPages} • ${upcoming.length} queued • Total duration: ${formatDuration(player.queue.totalDurationSeconds())}${player.queue.getLoopMode() !== 'off' ? ` • Loop: ${player.queue.getLoopMode()}` : ''}`,
    });

  return { embed, page, totalPages };
}

export function buildQueueComponents(
  guildId: string,
  page: number,
  totalPages: number,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`queue_page:${guildId}:${page - 1}`)
      .setLabel('◀ Prev')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`queue_page:${guildId}:${page + 1}`)
      .setLabel('Next ▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages),
  );
  return [row];
}

const LOOP_LABELS: Record<LoopMode, string> = {
  off: 'Desligado',
  track: 'Música',
  queue: 'Fila',
};

/** Buttons attached to the dashboard / "now playing" messages for quick playback control. */
export function buildPlaybackControls(
  guildId: string,
  loopMode: LoopMode = 'off',
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`playctl:pauseresume:${guildId}`)
      .setLabel('Pausar/Retomar')
      .setEmoji('⏯️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`playctl:skip:${guildId}`)
      .setLabel('Pular')
      .setEmoji('⏭️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`playctl:stop:${guildId}`)
      .setLabel('Parar')
      .setEmoji('⏹️')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`playctl:shuffle:${guildId}`)
      .setLabel('Embaralhar')
      .setEmoji('🔀')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`playctl:loop:${guildId}`)
      .setLabel(`Loop: ${LOOP_LABELS[loopMode]}`)
      .setEmoji('🔁')
      .setStyle(loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
  );
}

export interface DashboardPayload {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
}

const DASHBOARD_QUEUE_PREVIEW = 5;

/**
 * Builds the persistent "control panel" message: current track, a preview of
 * upcoming tracks, and playback buttons. This is the single message that
 * gets edited in place (via GuildPlayer.refreshDashboard) instead of the bot
 * posting a new message for every action.
 */
export function buildDashboardPayload(player: GuildPlayer): DashboardPayload {
  const current = player.queue.getCurrent();

  if (!current) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle('🎵 Painel de música')
          .setDescription('Nada tocando no momento. Use `/djplay` para começar.'),
      ],
      components: [],
    };
  }

  const upcoming = player.queue.getUpcoming();
  const preview = upcoming.slice(0, DASHBOARD_QUEUE_PREVIEW);
  const queueLines = preview.map(
    (track, index) =>
      `**${index + 1}.** [${truncate(track.title, 50)}](${track.url}) — ${formatDuration(track.durationSeconds)}`,
  );
  if (upcoming.length > preview.length) {
    queueLines.push(`_e mais ${upcoming.length - preview.length} música(s)…_`);
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle(player.queue.isPaused() ? '⏸️ Pausado' : '🎵 Tocando agora')
    .setDescription(`[${truncate(current.title, 100)}](${current.url})`)
    .addFields(
      { name: 'Duração', value: formatDuration(current.durationSeconds), inline: true },
      { name: 'Pedido por', value: `<@${current.requestedBy}>`, inline: true },
      { name: 'Loop', value: LOOP_LABELS[player.queue.getLoopMode()], inline: true },
      {
        name: `Próximas músicas (${upcoming.length})`,
        value: queueLines.length ? queueLines.join('\n') : '_Fila vazia._',
      },
    );

  if (current.author) {
    embed.addFields({ name: 'Canal', value: truncate(current.author, 100), inline: true });
  }
  if (current.thumbnailUrl) {
    embed.setThumbnail(current.thumbnailUrl);
  }
  embed.setFooter({
    text: `Duração total da fila: ${formatDuration(player.queue.totalDurationSeconds())}`,
  });

  return {
    embeds: [embed],
    components: [buildPlaybackControls(player.guildId, player.queue.getLoopMode())],
  };
}

const SEARCH_OPTION_LIMIT = 10;

/** Select menu + cancel button used by `/djplay <search text>`. */
export function buildSearchSelectionComponents(
  token: string,
  results: YoutubeTrackMetadata[],
): ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`search_select:${token}`)
    .setPlaceholder('Choose a track to play')
    .addOptions(
      results.slice(0, SEARCH_OPTION_LIMIT).map((result, index) => ({
        label: truncate(result.title, 100),
        description: truncate(
          `${result.author ?? 'Unknown channel'} • ${formatDuration(result.durationSeconds)}`,
          100,
        ),
        value: String(index),
      })),
    );

  const cancelRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`search_cancel:${token}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary),
  );

  return [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), cancelRow];
}
