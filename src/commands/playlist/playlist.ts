import {
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  type GuildMember,
  type GuildTextBasedChannel,
} from 'discord.js';
import type { Command } from '../command.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ensureVoiceAccess } from '../../discord/voice-guard.js';
import { COLOR_PRIMARY, successEmbed } from '../../discord/embeds.js';
import { formatDuration, truncate } from '../../shared/utils/format.js';

const MAX_TRACKS_SHOWN = 30;

export const command: Command = {
  data: new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Manage your personal saved playlists')
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Create a new playlist')
        .addStringOption((o) =>
          o.setName('name').setDescription('Playlist name').setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete one of your playlists')
        .addStringOption((o) =>
          o.setName('name').setDescription('Playlist name').setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List your playlists'))
    .addSubcommand((sub) =>
      sub
        .setName('show')
        .setDescription('Show the tracks in a playlist')
        .addStringOption((o) =>
          o.setName('name').setDescription('Playlist name').setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a track to a playlist')
        .addStringOption((o) => o.setName('name').setDescription('Playlist name').setRequired(true))
        .addStringOption((o) =>
          o.setName('query').setDescription('YouTube video URL, or search text').setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a track from a playlist')
        .addStringOption((o) => o.setName('name').setDescription('Playlist name').setRequired(true))
        .addIntegerOption((o) =>
          o
            .setName('position')
            .setDescription('1-indexed track position')
            .setRequired(true)
            .setMinValue(1),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('rename')
        .setDescription('Rename a playlist')
        .addStringOption((o) => o.setName('name').setDescription('Current name').setRequired(true))
        .addStringOption((o) => o.setName('new_name').setDescription('New name').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('play')
        .setDescription('Queue an entire playlist')
        .addStringOption((o) =>
          o.setName('name').setDescription('Playlist name').setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('shuffle')
        .setDescription('Shuffle the track order within a playlist')
        .addStringOption((o) =>
          o.setName('name').setDescription('Playlist name').setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('clear')
        .setDescription('Remove every track from a playlist')
        .addStringOption((o) =>
          o.setName('name').setDescription('Playlist name').setRequired(true),
        ),
    ),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    switch (sub) {
      case 'create': {
        const name = interaction.options.getString('name', true);
        const playlist = ctx.playlists.createPlaylist(userId, name);
        await interaction.reply({
          embeds: [successEmbed(`Created playlist **${playlist.name}**.`)],
        });
        return;
      }

      case 'delete': {
        const name = interaction.options.getString('name', true);
        ctx.playlists.deletePlaylist(userId, name);
        await interaction.reply({ embeds: [successEmbed(`Deleted playlist **${name}**.`)] });
        return;
      }

      case 'list': {
        const playlists = ctx.playlists.listPlaylists(userId);
        if (playlists.length === 0) {
          await interaction.reply({
            embeds: [
              new EmbedBuilder()
                .setColor(COLOR_PRIMARY)
                .setDescription(
                  "You don't have any playlists yet. Create one with `/playlist create`.",
                ),
            ],
          });
          return;
        }
        const embed = new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle('Your playlists')
          .setDescription(playlists.map((p, i) => `**${i + 1}.** ${p.name}`).join('\n'));
        await interaction.reply({ embeds: [embed] });
        return;
      }

      case 'show': {
        const name = interaction.options.getString('name', true);
        const { playlist, tracks } = ctx.playlists.getPlaylistDetail(userId, name);
        const shown = tracks.slice(0, MAX_TRACKS_SHOWN);
        const lines = shown.map(
          (t, i) =>
            `**${i + 1}.** [${truncate(t.title, 70)}](${t.url}) — ${formatDuration(t.durationSeconds)}`,
        );
        const embed = new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle(`Playlist: ${playlist.name}`)
          .setDescription(lines.length ? lines.join('\n') : '_This playlist has no tracks yet._')
          .setFooter({
            text:
              tracks.length > MAX_TRACKS_SHOWN
                ? `Showing ${MAX_TRACKS_SHOWN} of ${tracks.length} tracks`
                : `${tracks.length} track(s)`,
          });
        await interaction.reply({ embeds: [embed] });
        return;
      }

      case 'add': {
        const name = interaction.options.getString('name', true);
        const query = interaction.options.getString('query', true);
        await interaction.deferReply();
        const track = await ctx.playlists.addTrack(userId, name, query);
        await interaction.editReply({
          embeds: [successEmbed(`Added **${track.title}** to **${name}**.`)],
        });
        return;
      }

      case 'remove': {
        const name = interaction.options.getString('name', true);
        const position = interaction.options.getInteger('position', true);
        const removed = ctx.playlists.removeTrack(userId, name, position);
        await interaction.reply({
          embeds: [successEmbed(`Removed **${removed.title}** from **${name}**.`)],
        });
        return;
      }

      case 'rename': {
        const name = interaction.options.getString('name', true);
        const newName = interaction.options.getString('new_name', true);
        const playlist = ctx.playlists.renamePlaylist(userId, name, newName);
        await interaction.reply({
          embeds: [successEmbed(`Renamed playlist to **${playlist.name}**.`)],
        });
        return;
      }

      case 'shuffle': {
        const name = interaction.options.getString('name', true);
        ctx.playlists.shufflePlaylist(userId, name);
        await interaction.reply({ embeds: [successEmbed(`Shuffled **${name}**.`)] });
        return;
      }

      case 'clear': {
        const name = interaction.options.getString('name', true);
        ctx.playlists.clearPlaylist(userId, name);
        await interaction.reply({ embeds: [successEmbed(`Cleared all tracks from **${name}**.`)] });
        return;
      }

      case 'play': {
        const name = interaction.options.getString('name', true);
        const member = interaction.member as GuildMember;
        const existingPlayer = ctx.players.get(guild.id);
        const voiceChannelId = ensureVoiceAccess(member, existingPlayer);

        const tracks = ctx.playlists.getPlayableTracks(userId, name, userId);
        if (tracks.length === 0) {
          throw new AppError(`Playlist **${name}** has no tracks to play.`);
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const textChannel = interaction.channel as GuildTextBasedChannel;
        const player = ctx.players.getOrCreate(guild.id);
        player.textChannel = textChannel;
        player.connect({ channelId: voiceChannelId, adapterCreator: guild.voiceAdapterCreator });

        for (const track of tracks) {
          player.queue.addToEnd(track);
        }
        await player.ensurePlaybackStarted();
        await player.refreshDashboard();

        await interaction.editReply({
          embeds: [
            successEmbed(
              `Queued **${tracks.length}** track(s) from **${name}**. Check the panel in this channel.`,
            ),
          ],
        });
        return;
      }

      default:
        throw new AppError('Unknown playlist subcommand.');
    }
  },
};
