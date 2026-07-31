import { SlashCommandBuilder, MessageFlags, type GuildMember } from 'discord.js';
import type { Command } from '../command.js';
import { AppError, QueueError } from '../../shared/errors/app-error.js';
import { ensureControlAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder().setName('shuffle').setDescription('Shuffle the upcoming tracks'),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    ensureControlAccess(interaction.member as GuildMember, player);

    if (player!.queue.getUpcoming().length < 2) {
      throw new QueueError('Not enough upcoming tracks to shuffle.');
    }

    player!.queue.shuffle();
    await player!.refreshDashboard();

    await interaction.reply({
      embeds: [successEmbed('Shuffled the upcoming tracks.')],
      flags: MessageFlags.Ephemeral,
    });
  },
};
