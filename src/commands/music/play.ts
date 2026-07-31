import {
  MessageFlags,
  SlashCommandBuilder,
  type GuildMember,
  type GuildTextBasedChannel,
} from 'discord.js';
import type { Command } from '../command.js';
import { env } from '../../config/environment.js';
import { AppError } from '../../shared/errors/app-error.js';
import {
  isPlaylistUrl,
  isUrl,
  resolvePlaylistTracks,
  resolveSingle,
  searchYoutube,
} from '../../music/search-service.js';
import { enqueueResolvedTrack } from '../../discord/enqueue-helper.js';
import { ensureVoiceAccess } from '../../discord/voice-guard.js';
import { buildSearchSelectionComponents } from '../../discord/components.js';
import { searchResultsEmbed, successEmbed, infoEmbed } from '../../discord/embeds.js';

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('djplay')
    .setDescription('DJiDJi: play a YouTube video/playlist, or search YouTube for a track')
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('YouTube video/playlist URL, or search text')
        .setRequired(true),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const member = interaction.member as GuildMember;
    const existingPlayer = ctx.players.get(guild.id);
    const voiceChannelId = ensureVoiceAccess(member, existingPlayer);
    const query = interaction.options.getString('query', true).trim();

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const textChannel = interaction.channel as GuildTextBasedChannel;

    if (isPlaylistUrl(query)) {
      const tracks = await resolvePlaylistTracks(query, env.MAX_PLAYLIST_IMPORT_SIZE);
      const player = ctx.players.getOrCreate(guild.id);
      player.textChannel = textChannel;
      player.connect({ channelId: voiceChannelId, adapterCreator: guild.voiceAdapterCreator });

      for (const track of tracks) {
        player.queue.addToEnd({
          videoId: track.videoId,
          title: track.title,
          url: track.url,
          durationSeconds: track.durationSeconds,
          thumbnailUrl: track.thumbnailUrl,
          author: track.author,
          requestedBy: member.id,
        });
      }
      await player.ensurePlaybackStarted();
      await player.refreshDashboard();

      await interaction.editReply({
        embeds: [
          successEmbed(
            `Added **${tracks.length}** track(s) from the playlist to the queue. Check the panel in this channel.` +
              (tracks.length >= env.MAX_PLAYLIST_IMPORT_SIZE
                ? `\n(Only the first ${env.MAX_PLAYLIST_IMPORT_SIZE} tracks were imported.)`
                : ''),
          ),
        ],
      });
      return;
    }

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
        mode: 'end',
      });
      await interaction.editReply({
        embeds: [
          successEmbed(
            result.startedPlaying
              ? `Now playing **${result.track.title}**. Check the panel in this channel.`
              : `Added **${result.track.title}** to the queue (position ${result.position}).`,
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
        mode: 'play',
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
