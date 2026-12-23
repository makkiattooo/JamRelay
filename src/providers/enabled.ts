/**
 * Providers that are released and supported. The SoundCloud, YouTube and Apple Music
 * adapters stay in the tree; adding an ID here makes one configurable again. Credentials
 * already stored for a disabled provider are left untouched.
 */
export const ENABLED_PROVIDERS: ReadonlySet<string> = new Set(['spotify']);

const SETTINGS_PREFIX: Record<string, string> = {
  soundcloud: 'SOUNDCLOUD_',
  youtube: 'YOUTUBE_',
  'apple-music': 'APPLE_MUSIC_',
};

/** Environment without the settings of providers that are not released. */
export const withoutDisabledProviders = <T extends Record<string, string | undefined>>(env: T): T =>
  Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        !Object.entries(SETTINGS_PREFIX).some(
          ([provider, prefix]) => !ENABLED_PROVIDERS.has(provider) && key.startsWith(prefix),
        ),
    ),
  ) as T;
