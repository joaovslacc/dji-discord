import { SlashCommandBuilder, MessageFlags, type GuildMember } from 'discord.js';
import type { Command } from '../command.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ensureControlAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';
import type { LoopMode } from '../../music/queue-manager.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('loop')
    .setDescription('Set the loop mode')
    .addStringOption((option) =>
      option
        .setName('mode')
        .setDescription('off, track, or queue')
        .setRequired(true)
        .addChoices(
          { name: 'off', value: 'off' },
          { name: 'track', value: 'track' },
          { name: 'queue', value: 'queue' },
        ),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    ensureControlAccess(interaction.member as GuildMember, player);

    const mode = interaction.options.getString('mode', true) as LoopMode;
    player!.queue.setLoopMode(mode);
    await player!.refreshDashboard();

    const descriptions: Record<LoopMode, string> = {
      off: 'Loop disabled.',
      track: 'Now looping the current track.',
      queue: 'Now looping the whole queue.',
    };

    await interaction.reply({
      embeds: [successEmbed(descriptions[mode])],
      flags: MessageFlags.Ephemeral,
    });
  },
};
