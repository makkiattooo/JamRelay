/** Saving settings works whether or not the server is running. */
import {
  INSTALLATION_LOCKED_MESSAGE,
  lockInstallation,
  queueSettingsRestart,
  readSettingsRestartResult,
  saveSettings,
} from './installation.js';

/**
 * With the server stopped the file is written directly. A running server owns it, so the
 * change is handed to it: it validates, saves and restarts itself.
 */
export async function applySettings(
  path: string,
  next: Record<string, string>,
  changes: Record<string, string>,
): Promise<'saved' | 'restarting'> {
  let unlock: () => void;
  try {
    unlock = await lockInstallation(path);
  } catch (error) {
    if ((error as Error).message !== INSTALLATION_LOCKED_MESSAGE) throw error;
    const request = queueSettingsRestart(path, changes);
    let result = readSettingsRestartResult(request.result);
    for (let attempt = 0; !result && attempt < 40; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      result = readSettingsRestartResult(request.result);
    }
    if (!result)
      throw new Error('The server stopped responding before it accepted the new settings.');
    if (!result.ok) throw new Error(`Settings were saved nowhere: ${result.message}`);
    return 'restarting';
  }
  try {
    saveSettings(path, next);
    return 'saved';
  } finally {
    unlock();
  }
}

/** Keys whose value differs, which is all a running server needs to be told. */
export const changedSettings = (before: Record<string, string>, after: Record<string, string>) =>
  Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key] !== value));
