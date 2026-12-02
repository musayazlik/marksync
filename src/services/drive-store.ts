import { SYNC_SCHEMA, type SyncState } from '../core/types';
import { DriveClient, DriveError, quote, type DriveCodec } from '../platform/drive';
import { PRECONDITION_FAILED, type FileStore } from '../platform/store';
import { WebDavClient } from '../platform/webdav';
import { getAccessToken, invalidateToken } from '../platform/identity';
import { t } from '../shared/i18n';
import { backendItem, driveIdsItem, type Backend } from '../shared/state';
import { ConflictError, type RemoteStore } from '../sync/engine';

/**
 * Layout in the user's Google Drive:
 *
 *   My Drive/
 *     Markunify/
 *       sync-state.json        shared state, read and written by every browser
 *       backups/
 *         markunify-backup-2026-11-22T09-30-00Z-brave-on-windows.json
 *       browsers/
 *         <device id>.json     each browser's own tree, for "Import from another browser"
 *
 * Folder and file IDs are cached, so a routine change check is one small
 * request. If a cached ID stops working (the user deleted the folder), the
 * cache is cleared and the folders are looked up or created again.
 */
export const APP_FOLDER = 'Markunify';
export const BACKUPS_FOLDER = 'backups';
export const BROWSERS_FOLDER = 'browsers';
export const STATE_FILE = 'sync-state.json';

export interface AppFolders {
  folderId: string;
  backupsFolderId: string;
  browsersFolderId: string;
}

let codec: DriveCodec | undefined;
/** Set once by services/encryption-service.ts (kept apart to avoid an import cycle). */
export function setDriveCodec(c: DriveCodec): void {
  codec = c;
}

/** The storage this browser uses (read when the service worker starts and whenever it changes). */
let backend: Backend = { kind: 'drive' };
export const backendReady = backendItem.getValue().then((b) => {
  backend = b;
});
backendItem.watch((b) => {
  backend = b ?? { kind: 'drive' };
});
/** For tests and the connect flow: use this backend from now on. */
export function useBackend(b: Backend): void {
  backend = b;
}

function concrete(withCodec: boolean): FileStore {
  const c = withCodec ? codec : undefined;
  if (backend.kind === 'webdav') return new WebDavClient(backend, c);
  return new DriveClient(getAccessToken, invalidateToken, c);
}

/**
 * A store that picks Drive or WebDAV when it is used, after the saved choice
 * has been read: a sync right after the service worker starts never goes to
 * the wrong place.
 */
function client(withCodec: boolean): FileStore {
  const run = async <T>(task: (s: FileStore) => Promise<T>): Promise<T> => {
    await backendReady;
    return task(concrete(withCodec));
  };
  return {
    list: (q, orderBy, pageSize) => run((s) => s.list(q, orderBy, pageSize)),
    findByName: (name, parentId, folder) => run((s) => s.findByName(name, parentId, folder)),
    ensureFolder: (name, parentId) => run((s) => s.ensureFolder(name, parentId)),
    getMeta: (id) => run((s) => s.getMeta(id)),
    downloadJson: <T>(id: string) => run((s) => s.downloadJson<T>(id)),
    createJson: (name, parentId, data, appProperties) => run((s) => s.createJson(name, parentId, data, appProperties)),
    updateJson: (id, data, expectedVersion) => run((s) => s.updateJson(id, data, expectedVersion)),
    delete: (id) => run((s) => s.delete(id)),
  };
}

/** Access to Markunify's files (Google Drive or WebDAV); encrypts and decrypts them when encryption is on. */
export function driveClient(): FileStore {
  return client(true);
}

/** The same storage without encryption, for encryption.json and for rewriting files in another format. */
export function rawClient(): FileStore {
  return client(false);
}

const isNotFound = (err: unknown) => err instanceof DriveError && err.status === 404;

export async function appFolders(drive: FileStore): Promise<AppFolders> {
  const ids = await driveIdsItem.getValue();
  if (ids.folderId && ids.backupsFolderId && ids.browsersFolderId) {
    return { folderId: ids.folderId, backupsFolderId: ids.backupsFolderId, browsersFolderId: ids.browsersFolderId };
  }
  const folderId = await drive.ensureFolder(APP_FOLDER);
  const backupsFolderId = await drive.ensureFolder(BACKUPS_FOLDER, folderId);
  const browsersFolderId = await drive.ensureFolder(BROWSERS_FOLDER, folderId);
  const folders = { folderId, backupsFolderId, browsersFolderId };
  await driveIdsItem.setValue(folders);
  return folders;
}

/** Runs `task` with the app folders; if a cached folder is gone, looks them up again once. */
export async function withFolders<T>(drive: FileStore, task: (f: AppFolders) => Promise<T>): Promise<T> {
  try {
    return await task(await appFolders(drive));
  } catch (err) {
    if (!isNotFound(err)) throw err;
    await driveIdsItem.setValue({});
    return task(await appFolders(drive));
  }
}

/**
 * Requests from the UI name Drive files by ID. Before acting on one, check
 * it really is in the expected Markunify folder, so a stray or crafted ID can
 * never delete or restore an unrelated file (such as sync-state.json).
 */
export async function assertInFolder(drive: FileStore, fileId: string, folder: 'backups' | 'browsers'): Promise<void> {
  const folders = await appFolders(drive);
  const expected = folder === 'backups' ? folders.backupsFolderId : folders.browsersFolderId;
  const meta = await drive.getMeta(fileId);
  if (!meta.parents?.includes(expected)) {
    throw new Error(t(folder === 'backups' ? 'errNotBackup' : 'errNotSnapshot'));
  }
}

export class DriveRemoteStore implements RemoteStore {
  constructor(private readonly drive: FileStore) {}

  /** ID of sync-state.json, or undefined if no browser has created it yet. */
  private async stateFileId(): Promise<string | undefined> {
    const ids = await driveIdsItem.getValue();
    if (ids.stateFileId) return ids.stateFileId;
    const file = await withFolders(this.drive, (f) => this.drive.findByName(STATE_FILE, f.folderId));
    if (file) await driveIdsItem.setValue({ ...(await driveIdsItem.getValue()), stateFileId: file.id });
    return file?.id;
  }

  private async forgetStateFile() {
    const { stateFileId: _drop, ...rest } = await driveIdsItem.getValue();
    await driveIdsItem.setValue(rest);
  }

  /** Current version of the sync file: one small request. Null if it does not exist. */
  async currentVersion(): Promise<string | null> {
    const id = await this.stateFileId();
    if (!id) return null;
    try {
      return (await this.drive.getMeta(id)).version ?? null;
    } catch (err) {
      if (!isNotFound(err)) throw err;
      await this.forgetStateFile();
      return null;
    }
  }

  async load(): Promise<{ state: SyncState; version: string } | null> {
    const id = await this.stateFileId();
    if (!id) return null;
    try {
      // Read the version before the content: if the file changes in between,
      // the check in save() fails and the sync runs again.
      const meta = await this.drive.getMeta(id);
      const state = await this.drive.downloadJson<SyncState>(id);
      // Schema 1 is read and written back as the current schema; anything newer needs an update.
      if (typeof state !== 'object' || state === null || (state.schema !== 1 && state.schema !== SYNC_SCHEMA)) {
        throw new Error(t('errNewerSyncFile'));
      }
      return { state, version: meta.version ?? '' };
    } catch (err) {
      if (!isNotFound(err)) throw err;
      await this.forgetStateFile();
      return null;
    }
  }

  async save(state: SyncState, expectedVersion: string | null): Promise<string> {
    const id = await this.stateFileId();
    if (!id) {
      if (expectedVersion !== null) throw new ConflictError();
      const { created, oldest } = await withFolders(this.drive, async (f) => {
        let file;
        try {
          file = await this.drive.createJson(STATE_FILE, f.folderId, state);
        } catch (err) {
          // WebDAV: another browser created it a moment ago.
          if (err instanceof DriveError && err.status === PRECONDITION_FAILED) throw new ConflictError();
          throw err;
        }
        // Two browsers connecting for the first time at once can each create
        // the file. The oldest one wins; the other browser drops its copy and
        // merges into the winner on the retry.
        const all = await this.drive.list(`name = ${quote(STATE_FILE)} and ${quote(f.folderId)} in parents`, 'createdTime');
        return { created: file, oldest: all[0] ?? file };
      });
      await driveIdsItem.setValue({ ...(await driveIdsItem.getValue()), stateFileId: oldest.id });
      if (oldest.id !== created.id) {
        await this.drive.delete(created.id).catch(() => undefined);
        throw new ConflictError();
      }
      return created.version ?? '';
    }
    if (expectedVersion === null) throw new ConflictError();
    const meta = await this.drive.getMeta(id);
    if (meta.version !== expectedVersion) throw new ConflictError();
    try {
      // WebDAV checks the version again atomically (If-Match).
      return (await this.drive.updateJson(id, state, expectedVersion)).version ?? '';
    } catch (err) {
      if (err instanceof DriveError && err.status === PRECONDITION_FAILED) throw new ConflictError();
      throw err;
    }
  }
}
