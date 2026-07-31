import {
  MessageFlags,
  SlashCommandBuilder,
  type GuildMember,
  type GuildTextBasedChannel,
} from 'discord.js';
import type { Command } from '../command.js';
import { env } from '../../config/environment.js';
import { AppError } from '../../shared/errors/app-error.js';
import { isPlaylistUrl, isUrl, resolveSingle, searchYoutube } from '../../music/search-service.js';
import { enqueueResolvedTrack } from '../../discord/enqueue-helper.js';
import { ensureVoiceAccess } from '../../discord/voice-guard.js';
import { buildSearchSelectionComponents } from '../../discord/components.js';
import { searchResultsEmbed, successEmbed, infoEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('play-next')
    .setDescription('Add a track to play immediately after the current one')
    .addStringOption((option) =>
      option.setName('query').setDescription('YouTube video URL, or search text').setRequired(true),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const member = interaction.member as GuildMember;
    const existingPlayer = ctx.players.get(guild.id);
    const voiceChannelId = ensureVoiceAccess(member, existingPlayer);
    const query = interaction.options.getString('query', true).trim();

    if (isPlaylistUrl(query)) {
      throw new AppError(
        '/play-next only accepts a single video or a search query. Use /djplay for playlists.',
      );
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const textChannel = interaction.channel as GuildTextBasedChannel;

    if (isUrl(query) || env.AUTO_PLAY_FIRST_RESULT) {
      const metadata = await resolveSingle(query);
      const result = await enqueueResolvedTrack({
        ctx,
        guildId: guild.id,
        voiceChannelId,
        textChannel,
        adapterCreator: guild.voiceAdapterCreator,
        requestedBy: member.id,
        track: metadata,
        mode: 'next',
      });
      await interaction.editReply({
        embeds: [
          successEmbed(
            result.startedPlaying
              ? `Now playing **${result.track.title}**. Check the panel in this channel.`
              : `**${result.track.title}** will play next.`,
          ),
        ],
      });
      return;
    }

    const results = await searchYoutube(query, env.SEARCH_RESULT_COUNT);
    const token = interaction.id;
    await interaction.editReply({
      embeds: [searchResultsEmbed(query, results)],
      components: buildSearchSelectionComponents(token, results),
    });

    ctx.pendingSearches.create(
      token,
      {
        userId: member.id,
        guildId: guild.id,
        voiceChannelId,
        textChannelId: textChannel.id,
        results,
        mode: 'play-next',
      },
      env.SEARCH_SELECTION_TIMEOUT_MS,
      () => {
        interaction
          .editReply({
            embeds: [infoEmbed('Search expired', 'No selection was made in time.')],
            components: [],
          })
          .catch(() => undefined);
      },
    );
  },
};
