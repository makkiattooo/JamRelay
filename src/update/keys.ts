/**
 * Ed25519 public keys (PEM) whose signature makes a release installable.
 *
 * Generate a pair with `npm run release:keygen`, add the public key here and store the
 * private key only as the RELEASE_SIGNING_KEY secret of the release workflow. While
 * this list is empty the updater refuses every release: it never installs unverified code.
 */
export const TRUSTED_RELEASE_KEYS: readonly string[] = [
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA0Ei3V2mImgaDoqB+eekxMNp+zXdhID85PKYRG/yP5eI=
-----END PUBLIC KEY-----
`,
];
