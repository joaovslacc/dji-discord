import { MessageFlags, type ButtonInteraction, type GuildMember } from 'discord.js';
import type { BotContext } from './context.js';
import { buildDashboardPayload, buildQueueComponents, buildQueuePage } from './components.js';
import { errorEmbed, infoEmbed } from './embeds.js';
import { ensureControlAccess } from './voice-guard.js';
import { AppError } from '../shared/errors/app-error.js';
import { env } from '../config/environment.js';
import type { LoopMode } from '../music/queue-manager.js';

const LOOP_CYCLE: LoopMode[] = ['off', 'track', 'queue'];

async function replyEphemeral(interaction: ButtonInteraction, content: string): Promise<void> {
  await interaction.reply({
    embeds: [infoEmbed('Playback', content)],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleQueuePage(
  interaction: ButtonInteraction,
  ctx: BotContext,
  parts: string[],
): Promise<void> {
  const [, guildId, pageStr] = parts;
  const player = guildId ? ctx.players.get(guildId) : undefined;
  if (!player || player.queue.isEmpty()) {
    await interaction.update({
      embeds: [infoEmbed('Queue', 'There is no active queue in this server anymore.')],
      components: [],
    });
    return;
  }
  const requestedPage = Number.parseInt(pageStr ?? '1', 10) || 1;
  const { embed, page, totalPages } = buildQueuePage(player, requestedPage, env.QUEUE_PAGE_SIZE);
  await interaction.update({
    embeds: [embed],
    components: buildQueueComponents(player.guildId, page, totalPages),
  });
}

async function handlePlaybackControl(
  interaction: ButtonInteraction,
  ctx: BotContext,
  parts: string[],
): Promise<void> {
  const [, action, guildId] = parts;
  const targetGuildId = guildId ?? interaction.guildId;
  const player = targetGuildId ? ctx.players.get(targetGuildId) : undefined;

  try {
    ensureControlAccess(interaction.member as GuildMember | null, player);
  } catch (error) {
    if (error instanceof AppError) {
      await interaction.reply({
        embeds: [errorEmbed(error.userMessage)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    throw error;
  }

  switch (action) {
    case 'pauseresume': {
      if (player!.queue.isPaused()) {
        player!.resume();
      } else {
        player!.pause();
      }
      await interaction.update(buildDashboardPayload(player!));
      return;
    }
    case 'skip': {
      // The actual transition to the next track happens asynchronously
      // once the audio player reports idle, which independently refreshes
      // the dashboard (see GuildPlayer.onIdle) — just acknowledge the click.
      await player!.skip();
      await interaction.deferUpdate();
      return;
    }
    case 'stop': {
      // stopAndClear() already refreshes the dashboard message itself as
      // part of tearing the player down, so just acknowledge the click.
      await player!.stopAndClear();
      await interaction.deferUpdate();
      return;
    }
    case 'shuffle': {
      if (player!.queue.getUpcoming().length >= 2) {
        player!.queue.shuffle();
      }
      await interaction.update(buildDashboardPayload(player!));
      return;
    }
    case 'loop': {
      const current = player!.queue.getLoopMode();
      const next = LOOP_CYCLE[(LOOP_CYCLE.indexOf(current) + 1) % LOOP_CYCLE.length]!;
      player!.queue.setLoopMode(next);
      await interaction.update(buildDashboardPayload(player!));
      return;
    }
    default:
      await replyEphemeral(interaction, 'Unknown action.');
  }
}

async function handleSearchCancel(
  interaction: ButtonInteraction,
  ctx: BotContext,
  parts: string[],
): Promise<void> {
  const token = parts[1];
  if (token) ctx.pendingSearches.clear(token);
  await interaction.update({
    embeds: [infoEmbed('Search cancelled', 'No track was played.')],
    components: [],
  });
}

export async function handleButtonInteraction(
  interaction: ButtonInteraction,
  ctx: BotContext,
): Promise<void> {
  const parts = interaction.customId.split(':');
  const prefix = parts[0];

  switch (prefix) {
    case 'queue_page':
      await handleQueuePage(interaction, ctx, parts);
      return;
    case 'playctl':
      await handlePlaybackControl(interaction, ctx, parts);
      return;
    case 'search_cancel':
      await handleSearchCancel(interaction, ctx, parts);
      return;
    default:
      // Unknown/legacy component id; fail safe rather than throwing.
      await interaction.reply({
        embeds: [errorEmbed('This button is no longer valid.')],
        flags: MessageFlags.Ephemeral,
      });
  }
}
