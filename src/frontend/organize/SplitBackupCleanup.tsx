import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Modal, Spinner } from 'react-bootstrap';
import { toast } from 'react-toastify';
import {
  PROMISE_CHANNEL,
  isSamePath,
  type SplitBackupEntry,
} from '../../common';
import { backendErrorMessage, backendFailure, useBackend } from '../helpers';
import { Button } from '../ui/Button';
import { formatBytes } from '../run/format';

interface SplitBackupCleanupProps {
  /** Backup files created by the split that just completed, preselected. */
  currentPaths: string[];
  onClose: () => void;
}

const List = styled.div`
  display: grid;
  max-height: min(48vh, 440px);
  overflow: auto;
  border: 1px solid var(--hb-border);
  border-radius: var(--hb-radius-sm);
`;

const Row = styled.label`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: var(--hb-space-sm);
  align-items: center;
  padding: var(--hb-space-xs) var(--hb-space-sm);
  cursor: pointer;

  & + & {
    border-top: 1px solid var(--hb-border);
  }

  &:hover {
    background: var(--hb-surfaceMuted);
  }

  input {
    margin: 0;
  }
`;

const PathText = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--hb-font-xs);
`;

const PathMeta = styled.span`
  display: flex;
  align-items: center;
  gap: var(--hb-space-xs);
  flex-wrap: wrap;
`;

const Size = styled.span`
  color: var(--hb-textMuted);
  font-size: var(--hb-font-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

const CurrentBadge = styled.span`
  padding: 0 var(--hb-space-xs);
  border-radius: var(--hb-radius-sm);
  background: var(--hb-surfaceMuted);
  color: var(--hb-textMuted);
  font-size: var(--hb-font-xs);
  line-height: 1.6;
  white-space: nowrap;
`;

const Summary = styled.div`
  display: flex;
  align-items: center;
  gap: var(--hb-space-sm);
  flex-wrap: wrap;
  color: var(--hb-textMuted);
  font-size: var(--hb-font-xs);
  font-variant-numeric: tabular-nums;
`;

const Hint = styled.p`
  margin: 0;
  color: var(--hb-textMuted);
  font-size: var(--hb-font-xs);
`;

/**
 * Offered once after an apply that moved split originals into the backup area.
 * It lists every split backup, preselects only this run's files, and deletes the
 * selected files permanently. The split outputs and any older backups are left
 * untouched unless the user explicitly selects them.
 */
export const SplitBackupCleanup: React.FC<SplitBackupCleanupProps> = ({
  currentPaths,
  onClose,
}) => {
  const listing = useBackend({
    channel: PROMISE_CHANNEL.OrganizeListSplitBackups,
  });
  const remove = useBackend({
    channel: PROMISE_CHANNEL.OrganizeDeleteSplitBackups,
    skip: true,
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [initialized, setInitialized] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const entries = listing.data?.entries ?? [];
  const isCurrent = (entry: SplitBackupEntry): boolean =>
    currentPaths.some((path) => isSamePath(path, entry.path));

  useEffect(() => {
    if (initialized || !listing.data) return;
    setSelected(
      new Set(
        listing.data.entries
          .filter((entry) =>
            currentPaths.some((path) => isSamePath(path, entry.path)),
          )
          .map((entry) => entry.path),
      ),
    );
    setInitialized(true);
  }, [currentPaths, initialized, listing.data]);

  const selectedEntries = entries.filter((entry) => selected.has(entry.path));
  const selectedBytes = selectedEntries.reduce(
    (total, entry) => total + entry.sizeBytes,
    0,
  );
  const totalBytes = listing.data?.totalBytes ?? 0;
  const failure = backendErrorMessage(listing.error);

  const toggle = (path: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const deleteSelected = async () => {
    if (selected.size === 0) return;
    setDeleting(true);
    try {
      const result = await remove.refetch({ paths: [...selected] });
      const message = backendFailure(
        result,
        'Could not delete the selected split backups.',
      );
      if (message) {
        toast.error(message);
        return;
      }
      const deleted = result?.data;
      if (!deleted) return;
      if (deleted.deleted.length === 0 && deleted.warnings.length > 0) {
        toast.error(deleted.warnings[0]);
        return;
      }
      if (deleted.warnings.length > 0) {
        toast.info(deleted.warnings[0]);
      }
      if (deleted.deleted.length > 0) {
        toast.success(
          `Deleted ${deleted.deleted.length} split backup(s), freeing ${formatBytes(
            deleted.freedBytes,
          )}.`,
        );
      }
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not delete the selected split backups.',
      );
    } finally {
      setDeleting(false);
    }
  };

  const currentCount = entries.filter(isCurrent).length;
  const loading = listing.loading || (!listing.data && !failure);

  return (
    <Modal
      show
      centered
      size="lg"
      onHide={() => {
        if (!deleting) onClose();
      }}
    >
      <Modal.Header closeButton>
        <Modal.Title style={{ fontSize: 'var(--hb-font-md)' }}>
          Clean up split backups
        </Modal.Title>
      </Modal.Header>
      <Modal.Body style={{ display: 'grid', gap: 'var(--hb-space-sm)' }}>
        <Hint>
          The split finished, so its original files were moved into the split
          backup folder. Deleting them is permanent: the new episode files stay,
          but Undo can no longer restore these originals.
        </Hint>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <Spinner animation="border" size="sm" />
          </div>
        ) : failure ? (
          <Hint>{failure}</Hint>
        ) : entries.length === 0 ? (
          <Hint>No split backups remain.</Hint>
        ) : (
          <>
            <Summary>
              <span>
                {entries.length} backup file(s) · {formatBytes(totalBytes)} total
              </span>
              <span>
                {currentCount} from this run
              </span>
              <span style={{ marginLeft: 'auto' }}>
                {selectedEntries.length} selected ·{' '}
                {formatBytes(selectedBytes)}
              </span>
            </Summary>
            <div style={{ display: 'flex', gap: 'var(--hb-space-xs)' }}>
              <Button
                compact
                variant="ghost"
                onClick={() =>
                  setSelected(new Set(entries.map((entry) => entry.path)))
                }
              >
                Select all
              </Button>
              <Button
                compact
                variant="ghost"
                onClick={() => setSelected(new Set())}
              >
                Clear selection
              </Button>
            </div>
            <List>
              {entries.map((entry) => (
                <Row key={entry.path}>
                  <input
                    type="checkbox"
                    checked={selected.has(entry.path)}
                    onChange={() => toggle(entry.path)}
                    aria-label={`Delete ${entry.relativePath}`}
                  />
                  <PathMeta>
                    <PathText title={entry.path}>
                      {entry.relativePath}
                    </PathText>
                    {isCurrent(entry) && (
                      <CurrentBadge>This run</CurrentBadge>
                    )}
                  </PathMeta>
                  <Size>{formatBytes(entry.sizeBytes)}</Size>
                </Row>
              ))}
            </List>
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="ghost" onClick={onClose} disabled={deleting}>
          Keep backups
        </Button>
        <Button
          variant="danger"
          onClick={() => void deleteSelected()}
          disabled={deleting || selected.size === 0}
        >
          {deleting
            ? 'Deleting…'
            : `Delete selected (${selectedEntries.length}, ${formatBytes(
                selectedBytes,
              )})`}
        </Button>
      </Modal.Footer>
    </Modal>
  );
};
