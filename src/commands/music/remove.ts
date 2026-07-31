import { SlashCommandBuilder, MessageFlags, type GuildMember } from 'discord.js';
import type { Command } from '../command.js';
import { AppError, QueueError } from '../../shared/errors/app-error.js';
import { ensureControlAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Remove a track from the queue')
    .addIntegerOption((option) =>
      option
        .setName('position')
        .setDescription('1-indexed position among upcoming tracks')
        .setRequired(true)
        .setMinValue(1),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    ensureControlAccess(interaction.member as GuildMember, player);

    if (player!.queue.getUpcoming().length === 0) {
      throw new QueueError('There are no upcoming tracks to remove.');
    }

    const position = interaction.options.getInteger('position', true);
    const removed = player!.queue.removeAt(position);
    await player!.refreshDashboard();

    await interaction.reply({
      embeds: [successEmbed(`Removed **${removed.title}** from the queue.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
