import { SlashCommandBuilder, MessageFlags, type GuildMember } from 'discord.js';
import type { Command } from '../command.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ensureControlAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('move')
    .setDescription('Move a track to a different position in the queue')
    .addIntegerOption((option) =>
      option.setName('from').setDescription('Current position').setRequired(true).setMinValue(1),
    )
    .addIntegerOption((option) =>
      option.setName('to').setDescription('New position').setRequired(true).setMinValue(1),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    ensureControlAccess(interaction.member as GuildMember, player);

    const from = interaction.options.getInteger('from', true);
    const to = interaction.options.getInteger('to', true);
    const track = player!.queue.move(from, to);
    await player!.refreshDashboard();

    await interaction.reply({
      embeds: [successEmbed(`Moved **${track.title}** from position ${from} to ${to}.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
