import {
  MessageFlags,
  SlashCommandBuilder,
  type GuildMember,
  type GuildTextBasedChannel,
} from 'discord.js';
import type { Command } from '../command.js';
import { AppError } from '../../shared/errors/app-error.js';
import { isPlaylistUrl, resolveSingle } from '../../music/search-service.js';
import { enqueueResolvedTrack } from '../../discord/enqueue-helper.js';
import { ensureVoiceAccess } from '../../discord/voice-guard.js';
import { successEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('play-position')
    .setDescription('Insert a track at a specific position in the queue')
    .addIntegerOption((option) =>
      option
        .setName('position')
        .setDescription(
          '1-indexed position among upcoming tracks (current track is not a position)',
        )
        .setRequired(true)
        .setMinValue(1),
    )
    .addStringOption((option) =>
      option.setName('query').setDescription('YouTube video URL, or search text').setRequired(true),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const member = interaction.member as GuildMember;
    const existingPlayer = ctx.players.get(guild.id);
    const voiceChannelId = ensureVoiceAccess(member, existingPlayer);
    const position = interaction.options.getInteger('position', true);
    const query = interaction.options.getString('query', true).trim();

    if (isPlaylistUrl(query)) {
      throw new AppError(
        '/play-position only accepts a single video or a search query. Use /djplay for playlists.',
      );
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const textChannel = interaction.channel as GuildTextBasedChannel;
    const metadata = await resolveSingle(query);

    const result = await enqueueResolvedTrack({
      ctx,
      guildId: guild.id,
      voiceChannelId,
      textChannel,
      adapterCreator: guild.voiceAdapterCreator,
      requestedBy: member.id,
      track: metadata,
      mode: position,
    });

    await interaction.editReply({
      embeds: [
        successEmbed(
          result.startedPlaying
            ? `Now playing **${result.track.title}**. Check the panel in this channel.`
            : `Inserted **${result.track.title}** at position ${result.position}.`,
        ),
      ],
    });
  },
};
