---
'hbbatchbeast': patch
---

Offer to clean up split backups after an apply that moved original multi-episode files into the backup folder. The prompt lists every file in the split-sources backup area with its size and the total disk usage, preselects only the files from the split that just finished, and lets older backups be selected or deselected before permanently deleting the selection. Deleting a backup removes the ability to restore that original with Undo, so the prompt says so explicitly; no split output or backup is removed unless the user chooses Delete selected.
