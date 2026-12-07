import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { appPaths } from '../src/backend/helpers/appPaths';
import {
  deleteSplitBackups,
  isSplitBackupPath,
  listSplitBackups,
  splitBackupRoot,
} from '../src/backend/organizer/split/backups';

let root: string;
let paths: ReturnType<typeof appPaths>;

function writeBackup(relativePath: string, contents: string): string {
  const filePath = path.join(splitBackupRoot(paths), relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
  return filePath;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hbb-split-backups-'));
  paths = appPaths({
    userDataPath: path.join(root, 'userData'),
    logsPath: path.join(root, 'logs'),
  });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('split backup paths', () => {
  it('recognises POSIX paths inside the backup root', () => {
    const backupRoot = '/home/ada/.config/HBBatchBeast/backups/split-sources';
    expect(
      isSplitBackupPath(
        `${backupRoot}/2026-01-01T00-00-00-000Z/Show/S01E01-E02.mkv`,
        backupRoot,
        'linux',
      ),
    ).toBe(true);
    expect(
      isSplitBackupPath(
        '/home/ada/.config/HBBatchBeast/backups/split-sources-old/a.mkv',
        backupRoot,
        'linux',
      ),
    ).toBe(false);
  });

  it('recognises Windows drive-letter and UNC paths, case-insensitively', () => {
    const backupRoot =
      'C:\\Users\\Ada\\AppData\\Roaming\\HBBatchBeast\\backups\\split-sources';
    expect(
      isSplitBackupPath(
        'c:/users/ada/appdata/roaming/hbbatchbeast/backups/split-sources/run/Show/a.mkv',
        backupRoot,
        'win32',
      ),
    ).toBe(true);
    expect(
      isSplitBackupPath(
        'C:\\Users\\Ada\\AppData\\Roaming\\HBBatchBeast\\backups\\split-sources-other\\a.mkv',
        backupRoot,
        'win32',
      ),
    ).toBe(false);
    expect(
      isSplitBackupPath(
        '\\\\server\\share\\HBBatchBeast\\backups\\split-sources\\run\\a.mkv',
        '\\\\server\\share\\HBBatchBeast\\backups\\split-sources',
        'win32',
      ),
    ).toBe(true);
  });
});

describe('split backup cleanup', () => {
  it('lists every backup file with sizes and a slash-separated relative path', async () => {
    const video = writeBackup('run-1/Show/S01E01-E02.mkv', '1234567890');
    const subtitle = writeBackup('run-1/Show/S01E01-E02.srt', 'abc');
    fs.mkdirSync(path.join(paths.backupDir, 'plex'), { recursive: true });
    fs.writeFileSync(path.join(paths.backupDir, 'plex', 'library.db'), 'db');

    const listing = await listSplitBackups(paths);

    expect(listing.rootDir).toBe(splitBackupRoot(paths));
    expect(listing.totalBytes).toBe(13);
    expect(listing.entries.map((entry) => entry.path)).toEqual([
      video,
      subtitle,
    ]);
    expect(listing.entries.map((entry) => entry.relativePath)).toEqual([
      'run-1/Show/S01E01-E02.mkv',
      'run-1/Show/S01E01-E02.srt',
    ]);
    expect(listing.entries.map((entry) => entry.sizeBytes)).toEqual([10, 3]);
  });

  it('returns an empty listing when no split backup exists yet', async () => {
    await expect(listSplitBackups(paths)).resolves.toMatchObject({
      entries: [],
      totalBytes: 0,
    });
  });

  it('deletes selected files, reports the freed space and prunes empty folders', async () => {
    const video = writeBackup('run-1/Show/S01E01-E02.mkv', '1234567890');
    const subtitle = writeBackup('run-1/Show/S01E01-E02.srt', 'abc');
    const other = writeBackup('run-2/Other/S02E01-E02.mkv', 'other');

    const result = await deleteSplitBackups(paths, [video, subtitle]);

    expect(result.deleted).toEqual([video, subtitle]);
    expect(result.freedBytes).toBe(13);
    expect(result.warnings).toEqual([]);
    expect(fs.existsSync(video)).toBe(false);
    expect(fs.existsSync(subtitle)).toBe(false);
    expect(fs.existsSync(path.join(splitBackupRoot(paths), 'run-1'))).toBe(
      false,
    );
    expect(fs.existsSync(other)).toBe(true);
  });

  it('refuses paths outside the split backup area', async () => {
    const outside = path.join(paths.backupDir, 'plex', 'library.db');
    fs.mkdirSync(path.dirname(outside), { recursive: true });
    fs.writeFileSync(outside, 'db');

    const result = await deleteSplitBackups(paths, [
      outside,
      `${outside}-missing`,
    ]);

    expect(result.deleted).toEqual([]);
    expect(result.freedBytes).toBe(0);
    expect(result.warnings).toHaveLength(2);
    expect(fs.existsSync(outside)).toBe(true);
  });

  it('does not follow symlinks out of the backup area', async () => {
    const target = path.join(root, 'outside.mkv');
    fs.writeFileSync(target, 'secret');
    const link = path.join(splitBackupRoot(paths), 'run-1', 'link.mkv');
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(target, link);

    const listing = await listSplitBackups(paths);
    expect(listing.entries).toEqual([]);

    const result = await deleteSplitBackups(paths, [link]);
    expect(result.deleted).toEqual([]);
    expect(result.warnings[0]).toContain('not a regular file');
    expect(fs.existsSync(target)).toBe(true);
  });
});
