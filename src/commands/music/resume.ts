import { SlashCommandBuilder, MessageFlags, type GuildMember } from 'discord.js';
import type { Command } from '../command.js';
import { AppError, QueueError } from '../../shared/errors/app-error.js';
import { ensureControlAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder().setName('resume').setDescription('Resume the current track'),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    ensureControlAccess(interaction.member as GuildMember, player);

    if (!player!.resume()) {
      throw new QueueError('Playback is not currently paused.');
    }
    await player!.refreshDashboard();

    await interaction.reply({ embeds: [successEmbed('Resumed.')], flags: MessageFlags.Ephemeral });
  },
};
