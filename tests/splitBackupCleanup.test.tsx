// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'react-toastify';
import type { SplitBackupEntry } from '../src/common';
import { SplitBackupCleanup } from '../src/frontend/organize/SplitBackupCleanup';

const { listingState, deleteRefetch } = vi.hoisted(() => ({
  listingState: {
    entries: [] as SplitBackupEntry[],
    totalBytes: 0,
    error: undefined as unknown,
    loading: false,
  },
  deleteRefetch: vi.fn(),
}));

vi.mock('../src/frontend/helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/frontend/helpers')>()),
  useBackend: (options: { channel: string }) => {
    if (options.channel === 'ORGANIZE_LIST_SPLIT_BACKUPS') {
      return {
        loading: listingState.loading,
        error: listingState.error,
        data: {
          rootDir: '/home/ada/.config/HBBatchBeast/backups/split-sources',
          entries: listingState.entries,
          totalBytes: listingState.totalBytes,
        },
        refetch: vi.fn(),
      };
    }
    return {
      loading: false,
      error: undefined,
      data: undefined,
      refetch: deleteRefetch,
    };
  },
}));

const current: SplitBackupEntry = {
  path: '/home/ada/.config/HBBatchBeast/backups/split-sources/run-new/Show/S01E01-E02.mkv',
  relativePath: 'run-new/Show/S01E01-E02.mkv',
  sizeBytes: 1024,
  modifiedAt: 1,
};
const older: SplitBackupEntry = {
  path: '/home/ada/.config/HBBatchBeast/backups/split-sources/run-old/Show/S00E01-E02.mkv',
  relativePath: 'run-old/Show/S00E01-E02.mkv',
  sizeBytes: 2048,
  modifiedAt: 2,
};

beforeEach(() => {
  listingState.entries = [current, older];
  listingState.totalBytes = 3072;
  listingState.error = undefined;
  listingState.loading = false;
  deleteRefetch.mockReset();
  deleteRefetch.mockResolvedValue({
    data: {
      deleted: [current.path],
      freedBytes: current.sizeBytes,
      warnings: [],
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderPrompt(onClose = vi.fn()) {
  render(
    <SplitBackupCleanup currentPaths={[current.path]} onClose={onClose} />,
  );
  return onClose;
}

describe('SplitBackupCleanup', () => {
  it('lists all backups, preselects this run and shows total disk usage', async () => {
    renderPrompt();

    const currentBox = screen.getByRole('checkbox', {
      name: `Delete ${current.relativePath}`,
    }) as HTMLInputElement;
    const olderBox = screen.getByRole('checkbox', {
      name: `Delete ${older.relativePath}`,
    }) as HTMLInputElement;

    expect(currentBox.checked).toBe(true);
    expect(olderBox.checked).toBe(false);
    expect(screen.getByText(/2 backup file\(s\) · 3\.0 KB total/)).toBeTruthy();
    expect(screen.getByText(/1 from this run/)).toBeTruthy();
    expect(screen.getByText('This run')).toBeTruthy();
  });

  it('lets the user select older backups and deletes the selection permanently', async () => {
    const success = vi
      .spyOn(toast, 'success')
      .mockImplementation(() => '' as never);
    const onClose = renderPrompt();

    fireEvent.click(
      screen.getByRole('checkbox', { name: `Delete ${older.relativePath}` }),
    );
    const deleteButton = screen.getByRole('button', {
      name: /Delete selected \(2, 3\.0 KB\)/,
    });
    fireEvent.click(deleteButton);

    await waitFor(() =>
      expect(deleteRefetch).toHaveBeenCalledWith({
        paths: expect.arrayContaining([current.path, older.path]),
      }),
    );
    expect(deleteRefetch).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('supports select all and clear selection', async () => {
    renderPrompt();

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(
      screen.getByRole('button', { name: /Delete selected \(2, 3\.0 KB\)/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(
      (
        screen.getByRole('button', {
          name: /Delete selected \(0, 0 B\)/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it('reports an empty cleanup list without offering a delete', () => {
    listingState.entries = [];
    listingState.totalBytes = 0;
    renderPrompt();

    expect(screen.getByText('No split backups remain.')).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: /Delete selected/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});
