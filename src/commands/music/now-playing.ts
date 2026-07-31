import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import type { Command } from '../command.js';
import { AppError, QueueError } from '../../shared/errors/app-error.js';
import { nowPlayingEmbed } from '../../discord/embeds.js';
import { buildPlaybackControls } from '../../discord/components.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('now-playing')
    .setDescription('Show the currently playing track'),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    const track = player?.queue.getCurrent();
    if (!track) {
      throw new QueueError('Nothing is currently playing.');
    }

    await interaction.reply({
      embeds: [
        nowPlayingEmbed(track, {
          title: player!.queue.isPaused() ? 'Now playing (paused)' : 'Now playing',
        }),
      ],
      components: [buildPlaybackControls(guild.id)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
