import {
  entersState,
  joinVoiceChannel,
  VoiceConnectionStatus,
  type DiscordGatewayAdapterCreator,
  type VoiceConnection,
} from '@discordjs/voice';
import { logger } from '../shared/logger/logger.js';

export interface ConnectParams {
  guildId: string;
  channelId: string;
  adapterCreator: DiscordGatewayAdapterCreator;
}

/**
 * Joins a voice channel and installs the reconnection handling recommended
 * by @discordjs/voice: a `Disconnected` state can mean either "temporarily
 * moved/renegotiating" or "actually kicked/channel deleted". We give the
 * connection a brief window to resolve itself before tearing it down, which
 * avoids spawning duplicate connections on transient network blips while
 * still cleaning up promptly on a real disconnect.
 */
export function connectToChannel(params: ConnectParams): VoiceConnection {
  const connection = joinVoiceChannel({
    guildId: params.guildId,
    channelId: params.channelId,
    adapterCreator: params.adapterCreator,
    selfDeaf: true,
    selfMute: false,
  });

  connection.on('stateChange', (oldState, newState) => {
    logger.debug(
      { guildId: params.guildId, from: oldState.status, to: newState.status },
      'Voice connection state changed',
    );
  });

  connection.on(VoiceConnectionStatus.Disconnected, () => {
    void (async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
        // A reconnect (e.g. the bot was moved between channels) is already
        // underway; nothing to do.
      } catch {
        if (connection.state.status !== VoiceConnectionStatus.Destroyed) {
          logger.info({ guildId: params.guildId }, 'Voice connection lost; destroying it');
          connection.destroy();
        }
      }
    })();
  });

  connection.on('error', (error) => {
    logger.warn({ guildId: params.guildId, err: error.message }, 'Voice connection error');
  });

  return connection;
}

export function destroyConnection(connection: VoiceConnection): void {
  if (connection.state.status !== VoiceConnectionStatus.Destroyed) {
    connection.destroy();
  }
}
