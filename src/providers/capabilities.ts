import type { MusicCandidate } from '../music/normalize.js';

export interface IdentityCapability {
  getCurrentUser(): Promise<unknown>;
}

export type Page<T> = {
  items: T[];
  total?: number;
  limit?: number;
  offset?: number;
  next?: string | null;
};
export type CatalogArtist = { id: string; name: string; metadata?: Record<string, unknown> };
export type CatalogAlbum = {
  id: string;
  name: string;
  artists: Array<{ id?: string; name: string }>;
  type?: string;
  /** How the release relates to the artist it was listed for, for example appears_on. */
  group?: string;
  releaseDate?: string;
  totalTracks?: number;
  /** Present when the provider returns tracks together with the album. */
  tracks?: Page<MusicCandidate>;
  metadata?: Record<string, unknown>;
};
export type CatalogPlaylist = {
  id: string;
  name: string;
  trackCount?: number;
  metadata?: Record<string, unknown>;
};
export type CatalogSearchType = 'track' | 'album' | 'artist' | 'playlist';
export type CatalogSearchResult = {
  track?: Page<MusicCandidate>;
  album?: Page<CatalogAlbum>;
  artist?: Page<CatalogArtist>;
  playlist?: Page<CatalogPlaylist>;
  best?: { type: string; item: MusicCandidate | CatalogAlbum | CatalogArtist | CatalogPlaylist };
};

export interface CatalogCapability {
  searchTracks(query: string, options?: Record<string, unknown>): Promise<MusicCandidate[]>;
  searchArtists?(query: string, options?: Record<string, unknown>): Promise<unknown[]>;
  searchAlbums?(query: string, options?: Record<string, unknown>): Promise<unknown[]>;
  /** Several result types in one request, with the provider's own best match. */
  search?(
    query: string,
    options: { types: CatalogSearchType[]; limit: number; offset: number; bestMatch?: boolean },
  ): Promise<CatalogSearchResult>;
  getTrack(id: string): Promise<MusicCandidate | null>;
  getArtist?(id: string): Promise<unknown | null>;
  /** Batch lookups keep input order and return null for unknown items. */
  getTracks?(ids: string[]): Promise<Array<MusicCandidate | null>>;
  getAlbums?(ids: string[]): Promise<Array<CatalogAlbum | null>>;
  getArtists?(ids: string[]): Promise<Array<CatalogArtist | null>>;
  getAlbumTracks?(
    id: string,
    options: { limit: number; offset: number },
  ): Promise<Page<MusicCandidate>>;
  getArtistAlbums?(
    id: string,
    options: { groups: string[]; limit: number; offset: number },
  ): Promise<Page<CatalogAlbum>>;
  getTopTracks?(options?: Record<string, unknown>): Promise<unknown>;
  getTopArtists?(options?: Record<string, unknown>): Promise<unknown>;
}

export interface PlaylistReadCapability {
  listPlaylists(options?: Record<string, unknown>): Promise<unknown>;
  getPlaylist(id: string, options?: Record<string, unknown>): Promise<unknown>;
  getPlaylistTracks(id: string, options?: Record<string, unknown>): Promise<unknown>;
}

export interface PlaylistWriteCapability {
  createPlaylist(input: unknown): Promise<unknown>;
  /** position is honoured only where playlistOperations.positional is true. */
  addTracks(
    playlistId: string,
    trackIds: string[],
    options?: { position?: number },
  ): Promise<unknown>;
  removeTracks(
    playlistId: string,
    trackIds: string[],
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  reorderTracks(playlistId: string, input: unknown): Promise<unknown>;
  replaceTracks(playlistId: string, trackIds: string[]): Promise<unknown>;
  updatePlaylist(playlistId: string, input: unknown): Promise<unknown>;
  setCover?(playlistId: string, jpegBase64: string): Promise<unknown>;
}

export interface LibraryCapability {
  listSavedTracks(options?: Record<string, unknown>): Promise<unknown>;
  checkSavedTracks?(trackIds: string[]): Promise<unknown>;
  saveTracks(trackIds: string[]): Promise<unknown>;
  removeTracks(trackIds: string[]): Promise<unknown>;
  listSavedAlbums?(options?: { limit?: number; offset?: number }): Promise<Page<unknown>>;
  listFollowedArtists?(options?: { limit?: number; after?: string }): Promise<Page<CatalogArtist>>;
  /** Any library item by URI: tracks, albums, artists, playlists. */
  containsItems?(uris: string[]): Promise<boolean[]>;
  saveItems?(uris: string[]): Promise<unknown>;
  removeItems?(uris: string[]): Promise<unknown>;
}

export type PlaybackAction =
  'play' | 'pause' | 'next' | 'previous' | 'seek' | 'volume' | 'shuffle' | 'repeat' | 'transfer';
export interface PlaybackCapability {
  getPlaybackState(): Promise<unknown>;
  getCurrentlyPlaying?(): Promise<unknown>;
  getDevices?(): Promise<unknown[]>;
  getQueue?(): Promise<{ current: unknown; items: unknown[] }>;
  addToQueue?(uri: string, deviceId?: string): Promise<unknown>;
  controlPlayback(action: PlaybackAction, input?: Record<string, unknown>): Promise<unknown>;
}

export interface HistoryCapability {
  /** after and before are exclusive cursors in epoch milliseconds; pass at most one. */
  getRecentlyPlayed(options?: {
    limit?: number;
    after?: number;
    before?: number;
  }): Promise<unknown>;
}

export interface ProviderCapabilities {
  identity?: boolean;
  catalog?: boolean;
  playlistRead?: boolean;
  playlistWrite?: boolean;
  library?: boolean;
  playback?: boolean;
  history?: boolean;
  playlistOperations?: Partial<Record<PlaylistOperation, boolean>>;
}

export const PLAYLIST_OPERATIONS = [
  'create',
  'add',
  'remove',
  'reorder',
  'replace',
  'update',
  /** Insert at a position, move single items and remove without rewriting the rest. */
  'positional',
] as const;
export type PlaylistOperation = (typeof PLAYLIST_OPERATIONS)[number];

export type ProviderCapabilityName = keyof ProviderCapabilities;

export type ProviderCapabilityImplementations = {
  identity?: IdentityCapability;
  catalog?: CatalogCapability;
  playlistRead?: PlaylistReadCapability;
  playlistWrite?: PlaylistWriteCapability;
  library?: LibraryCapability;
  playback?: PlaybackCapability;
  history?: HistoryCapability;
};
