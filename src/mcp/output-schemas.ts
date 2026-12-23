import * as z from 'zod/v4';

/**
 * Result shapes of the tools agents chain together. Objects are open and only the
 * fields every answer carries are required, so providers may add detail.
 */
const page = z.looseObject({
  items: z.array(z.unknown()),
  provider: z.string().optional(),
  connection_id: z.string().optional(),
});

export const OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  search_tracks: page,
  search_artists: page,
  search_albums: page,
  get_my_playlists: page,
  get_playlist_tracks: page,
  get_devices: z.looseObject({ devices: z.array(z.unknown()) }),
  get_server_info: z.looseObject({
    name: z.string(),
    version: z.string(),
    mcp_protocol_versions: z.array(z.string()),
    tool_profile: z.string(),
    safe_mode: z.boolean(),
    available_tools: z.number().int(),
  }),
};
