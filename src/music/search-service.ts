import * as audioSource from './audio-source.js';
import type { YoutubeTrackMetadata } from './audio-source.js';
import type { ResolvedTrackInfo, TrackResolver } from '../playlists/playlist-service.js';

export type { YoutubeTrackMetadata };

/** Adapts audio-source's YouTube resolution into the TrackResolver shape playlists depend on. */
export class YoutubeTrackResolver implements TrackResolver {
  async resolveSingle(query: string): Promise<ResolvedTrackInfo> {
    return audioSource.resolveSingle(query);
  }
}

/** Returns up to `count` search results for a free-text query. */
export async function searchYoutube(query: string, count: number): Promise<YoutubeTrackMetadata[]> {
  return audioSource.search(query, count);
}

/** Expands a playlist URL into up to `limit` tracks. */
export async function resolvePlaylistTracks(
  url: string,
  limit: number,
): Promise<YoutubeTrackMetadata[]> {
  return audioSource.resolvePlaylist(url, limit);
}

export const isUrl = audioSource.isUrl;
export const isPlaylistUrl = audioSource.isPlaylistUrl;
export const resolveSingle = audioSource.resolveSingle;
