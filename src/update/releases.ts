import { createHash, createPublicKey, verify } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import semver from 'semver';
import { z } from 'zod';
import { plainText } from '../cli/metadata.js';
import { UpdateError } from './errors.js';

export const RELEASES_API = 'https://api.github.com/repos/makkiattooo/JamRelay/releases';
export const IMAGE_REPOSITORY = 'ghcr.io/makkiattooo/jamrelay';
export type Channel = 'stable' | 'beta' | 'nightly';

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  version: z.string().refine((v) => semver.valid(v) === v, 'not a SemVer version'),
  channel: z.enum(['stable', 'beta', 'nightly']),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  publishedAt: z.string().datetime(),
  /** Oldest installed version that may update straight to this release. */
  minimumVersion: z.string().refine((v) => Boolean(semver.valid(v))),
  node: z.string().max(100),
  /** Numeric prefix of the newest database migration. */
  databaseSchema: z.number().int().positive(),
  image: z.object({ digest: z.string().regex(/^sha256:[a-f0-9]{64}$/) }),
  npm: z.object({
    file: z.string().regex(/^[a-zA-Z0-9._-]+\.tgz$/),
    sha256,
    size: z.number().int().positive(),
    /** The package contains its dependencies, so the signature covers everything installed. */
    bundled: z.boolean().optional(),
  }),
  /** The one-command installers published with this release. */
  installers: z
    .array(z.object({ file: z.string().max(100), sha256, size: z.number().int().positive() }))
    .max(20)
    .optional(),
});
export type Manifest = z.infer<typeof manifestSchema>;

const releaseSchema = z.object({
  tag_name: z.string().max(100),
  draft: z.boolean(),
  prerelease: z.boolean(),
  body: z.string().max(100_000).nullable().optional(),
  assets: z
    .array(
      z.object({
        name: z.string().max(200),
        browser_download_url: z.string().max(1000),
        size: z.number().int().nonnegative(),
      }),
    )
    .max(100),
});
export type Release = {
  version: string;
  notes: string;
  assets: Map<string, { url: string; size: number }>;
};

export type Fetch = typeof fetch;

const channelOf = (version: string): Channel => {
  const tag = String(semver.prerelease(version)?.[0] ?? '');
  if (!tag) return 'stable';
  return tag === 'nightly' ? 'nightly' : 'beta';
};
const rank: Record<Channel, number> = { stable: 0, beta: 1, nightly: 2 };

async function get(request: Fetch, url: string) {
  let response: Response;
  try {
    response = await request(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'JamRelay-Updater' },
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new UpdateError('NETWORK', 'GitHub could not be reached. Nothing was changed.');
  }
  if (response.status === 403 || response.status === 429)
    throw new UpdateError('RATE_LIMITED', 'GitHub rate limit reached. Try again later.');
  if (!response.ok)
    throw new UpdateError('HTTP', `GitHub answered ${response.status} while reading releases.`);
  return response;
}

/** Published releases of the channel, newest first. Branches such as main are never a source. */
export async function listReleases(request: Fetch, channel: Channel): Promise<Release[]> {
  const response = await get(request, `${RELEASES_API}?per_page=100`);
  const parsed = z
    .array(releaseSchema)
    .max(100)
    .safeParse(await response.json());
  if (!parsed.success)
    throw new UpdateError('BAD_METADATA', 'GitHub returned release data that is not understood.');
  return parsed.data
    .flatMap((release) => {
      const version = semver.valid(release.tag_name);
      if (release.draft || !version) return [];
      const releaseChannel = channelOf(version);
      if (rank[releaseChannel] > rank[channel]) return [];
      if (release.prerelease !== (releaseChannel !== 'stable')) return [];
      return [
        {
          version,
          notes: plainText(release.body ?? '', 12_000),
          assets: new Map(
            release.assets.map((asset) => [
              asset.name,
              { url: asset.browser_download_url, size: asset.size },
            ]),
          ),
        },
      ];
    })
    .sort((a, b) => semver.rcompare(a.version, b.version));
}

const assetUrl = (release: Release, name: string) => {
  const asset = release.assets.get(name);
  if (!asset)
    throw new UpdateError(
      'UNSIGNED_RELEASE',
      `Release ${release.version} has no ${name}; it cannot be installed by the updater.`,
    );
  if (!asset.url.startsWith('https://github.com/makkiattooo/JamRelay/releases/download/'))
    throw new UpdateError('UNTRUSTED_URL', 'Release asset points outside the official repository.');
  return asset.url;
};

export function verifySignature(manifest: Buffer, signature: string, keys: readonly string[]) {
  return keys.some((key) => {
    try {
      return verify(null, manifest, createPublicKey(key), Buffer.from(signature.trim(), 'base64'));
    } catch {
      return false;
    }
  });
}

/** Downloads and authenticates the manifest of a release. */
export async function loadManifest(
  request: Fetch,
  release: Release,
  keys: readonly string[],
): Promise<Manifest> {
  if (!keys.length)
    throw new UpdateError(
      'NO_TRUSTED_KEY',
      'This build trusts no release signing key, so no release can be verified. See docs/operations/updating.md.',
    );
  const manifestUrl = assetUrl(release, 'manifest.json');
  const signatureUrl = assetUrl(release, 'manifest.json.sig');
  const raw = Buffer.from(await (await get(request, manifestUrl)).arrayBuffer());
  if (raw.length > 100_000) throw new UpdateError('BAD_METADATA', 'Release manifest is too large.');
  const signature = await (await get(request, signatureUrl)).text();
  if (!verifySignature(raw, signature, keys))
    throw new UpdateError(
      'BAD_SIGNATURE',
      `The signature of release ${release.version} is invalid. Nothing was changed.`,
    );
  let json: unknown;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new UpdateError('BAD_METADATA', 'Release manifest is not JSON.');
  }
  const manifest = manifestSchema.safeParse(json);
  if (!manifest.success || manifest.data.version !== release.version)
    throw new UpdateError('BAD_METADATA', 'Release manifest does not match the release.');
  return manifest.data;
}

/** Streams the package to disk and rejects it unless size and digest match the manifest. */
export async function downloadPackage(
  request: Fetch,
  release: Release,
  manifest: Manifest,
  target: string,
) {
  const response = await get(request, assetUrl(release, manifest.npm.file));
  const hash = createHash('sha256');
  let size = 0;
  try {
    await pipeline(
      Readable.fromWeb(response.body as never),
      new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length;
          if (size > manifest.npm.size) return done(new Error('too large'));
          hash.update(chunk);
          done(null, chunk);
        },
      }),
      createWriteStream(target, { mode: 0o600 }),
    );
  } catch {
    await rm(target, { force: true });
    throw new UpdateError('DOWNLOAD_FAILED', 'The package download was interrupted or oversized.');
  }
  if (size !== manifest.npm.size || hash.digest('hex') !== manifest.npm.sha256) {
    await rm(target, { force: true });
    throw new UpdateError(
      'CORRUPT_ARTIFACT',
      'The downloaded package does not match the signed manifest. Nothing was changed.',
    );
  }
}
