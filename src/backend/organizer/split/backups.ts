import fs from 'fs';
import path from 'path';
import type {
  SplitBackupDeleteResult,
  SplitBackupEntry,
  SplitBackupListing,
} from '../../../common/organizer/split';
import {
  isCaseInsensitivePlatform,
  organizerIsPathInside,
} from '../../../common/organizer/paths';
import type { AppPaths } from '../../helpers/appPaths';

/** Root of the originals moved aside by the split "backup" policy. */
export function splitBackupRoot(paths: AppPaths): string {
  return path.join(paths.backupDir, 'split-sources');
}

/**
 * True when `filePath` belongs to the split backup tree. Pure and
 * platform-parameterised so Windows/UNC forms can be tested on every CI host.
 */
export function isSplitBackupPath(
  filePath: string,
  rootDir: string,
  platform: string = process.platform,
): boolean {
  return organizerIsPathInside(filePath, rootDir, {
    caseInsensitive: isCaseInsensitivePlatform(platform),
  });
}

function displayRelativePath(rootDir: string, filePath: string): string {
  return path.relative(rootDir, filePath).split(path.sep).join('/');
}

/**
 * Lists every file in the split-sources backup area. Symbolic links are
 * skipped so a cleanup can never follow one outside the backup folder.
 */
export async function listSplitBackups(
  paths: AppPaths,
): Promise<SplitBackupListing> {
  const rootDir = splitBackupRoot(paths);
  const entries: SplitBackupEntry[] = [];

  const walk = async (directory: string): Promise<void> => {
    let rows: fs.Dirent[];
    try {
      rows = await fs.promises.readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const row of rows) {
      const filePath = path.join(directory, row.name);
      if (row.isDirectory()) {
        await walk(filePath);
        continue;
      }
      if (!row.isFile()) continue;
      try {
        const stats = await fs.promises.stat(filePath);
        entries.push({
          path: filePath,
          relativePath: displayRelativePath(rootDir, filePath),
          sizeBytes: stats.size,
          modifiedAt: stats.mtimeMs,
        });
      } catch {
        // A file that disappears mid-scan is not worth failing the listing.
      }
    }
  };

  await walk(rootDir);
  entries.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath),
  );
  return {
    rootDir,
    entries,
    totalBytes: entries.reduce((total, entry) => total + entry.sizeBytes, 0),
  };
}

/** Removes empty directories left behind after backup files are deleted. */
async function pruneEmptyParents(
  rootDir: string,
  filePath: string,
  platform: string,
): Promise<void> {
  let current = path.dirname(filePath);
  while (
    isSplitBackupPath(current, rootDir, platform) &&
    path.resolve(current) !== path.resolve(rootDir)
  ) {
    try {
      const entries = await fs.promises.readdir(current);
      if (entries.length > 0) return;
      await fs.promises.rmdir(current);
    } catch {
      return;
    }
    current = path.dirname(current);
  }
}

/**
 * Permanently deletes the selected split backups. Every requested path must be
 * a regular file inside the split-sources tree; anything else is skipped with a
 * warning so a bad renderer request cannot remove unrelated app data.
 */
export async function deleteSplitBackups(
  paths: AppPaths,
  requested: readonly string[],
): Promise<SplitBackupDeleteResult> {
  const platform = process.platform;
  const rootDir = path.resolve(splitBackupRoot(paths));
  const deleted: string[] = [];
  const warnings: string[] = [];
  let freedBytes = 0;

  for (const candidate of new Set(requested)) {
    if (!candidate.trim()) continue;
    const filePath = path.resolve(candidate);
    const relative = path.relative(rootDir, filePath);
    if (
      !relative ||
      relative.startsWith('..') ||
      path.isAbsolute(relative) ||
      !isSplitBackupPath(filePath, rootDir, platform)
    ) {
      warnings.push(`Skipped ${candidate}: it is not inside the split backup folder.`);
      continue;
    }

    try {
      const stats = await fs.promises.lstat(filePath);
      if (!stats.isFile()) {
        warnings.push(`Skipped ${candidate}: it is not a regular file.`);
        continue;
      }
      await fs.promises.rm(filePath, { force: true });
      deleted.push(filePath);
      freedBytes += stats.size;
      await pruneEmptyParents(rootDir, filePath, platform);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      warnings.push(
        code === 'ENOENT'
          ? `${path.basename(filePath)} was already removed.`
          : `Could not delete ${path.basename(filePath)}: ${
              error instanceof Error ? error.message : String(error)
            }`,
      );
    }
  }

  return { deleted, freedBytes, warnings };
}
