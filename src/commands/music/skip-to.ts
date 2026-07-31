import { SlashCommandBuilder, MessageFlags, type GuildMember } from 'discord.js';
import type { Command } from '../command.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ensureControlAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('skip-to')
    .setDescription('Skip directly to a specific position in the queue')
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

    const position = interaction.options.getInteger('position', true);
    const target = await player!.skipTo(position);

    await interaction.reply({
      embeds: [successEmbed(`Skipped ahead. Now playing **${target.title}**.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
