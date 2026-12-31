import { repositoryFilePath, turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import {
  isWindowsAbsolutePath,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import type { ToolCallDiffTarget } from "../../diffPanelStore";
import type { TurnDiffFileChange, TurnDiffSummary } from "../../types";

export interface TurnChangedFile {
  readonly key: string;
  /** From the thread's folder for files inside it, else absolute. */
  readonly path: string;
  /** Absent for files only the agent's edit tool reported, which carries no counts. */
  readonly stat?: { readonly additions: number; readonly deletions: number };
  /** The file's path in the turn's snapshot diff; absent when no snapshot holds it. */
  readonly turnDiffPath?: string;
  /** The turn's own edits of this file, oldest first. */
  readonly edits: ReadonlyArray<ToolCallDiffTarget>;
}

export interface TurnChangedFiles {
  readonly files: ReadonlyArray<TurnChangedFile>;
  /** Counts files the snapshot left out of its list too. */
  readonly count: number;
  readonly additions: number;
  readonly deletions: number;
  /** Repositories that appeared during the turn, so there is nothing to compare them with. */
  readonly withoutBaseline: ReadonlyArray<string>;
}

function slashed(path: string): string {
  return isWindowsAbsolutePath(path) ? path.replaceAll("\\", "/") : path;
}

function recordedPaths(item: OrchestrationV2ProjectedTurnItem["item"]): ReadonlyArray<string> {
  if (item.type !== "file_change") return [];
  return item.changes?.length ? item.changes.map((change) => change.path) : [item.fileName];
}

/** Snapshot paths start at the Git root, which can sit above `cwd`. */
function isSnapshotFile(absolutePath: string, cwd: string, snapshotPath: string): boolean {
  if (!absolutePath.endsWith(`/${snapshotPath}`)) return false;
  const root = absolutePath.slice(0, -(snapshotPath.length + 1));
  return root === cwd || (cwd.startsWith(`${root}/`) && absolutePath.startsWith(`${cwd}/`));
}

/**
 * Joins what the turn's Git snapshots show with the edits its tools recorded, which also reach
 * files outside Git and outside the thread's folder.
 */
export function deriveTurnChangedFiles(input: {
  readonly summary: Pick<TurnDiffSummary, "files" | "filesTotal" | "repositories"> | undefined;
  readonly edits: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
  readonly workspaceRoot: string | undefined;
}): TurnChangedFiles {
  const { summary, workspaceRoot } = input;
  const editsByPath = new Map<string, ToolCallDiffTarget[]>();
  for (const { item, sourceThreadId, sourceItemId } of input.edits) {
    const target = {
      threadId: sourceThreadId,
      itemId: sourceItemId,
      revision: turnItemDetailRevision(item),
    };
    for (const recorded of new Set(recordedPaths(item))) {
      const path = slashed(
        workspaceRoot ? resolveWorkspaceFilePath(recorded, workspaceRoot) : recorded,
      );
      const targets = editsByPath.get(path);
      if (targets) targets.push(target);
      else editsByPath.set(path, [target]);
    }
  }

  const files: TurnChangedFile[] = [];
  const truncatedFolders: string[] = [];
  const addSnapshotFiles = (
    cwd: string | undefined,
    relativePath: string | undefined,
    list: { readonly files: ReadonlyArray<TurnDiffFileChange>; readonly filesTotal?: unknown },
  ) => {
    const folder = cwd === undefined ? undefined : slashed(cwd).replace(/\/+$/, "");
    for (const file of list.files) {
      const recordedPath =
        folder === undefined
          ? undefined
          : [...editsByPath.keys()].find((path) => isSnapshotFile(path, folder, file.path));
      const edits = recordedPath === undefined ? [] : editsByPath.get(recordedPath)!;
      if (recordedPath !== undefined) editsByPath.delete(recordedPath);
      const turnDiffPath =
        relativePath === undefined ? undefined : repositoryFilePath(relativePath, file.path);
      const outside = turnDiffPath === undefined || turnDiffPath.startsWith("../");
      files.push({
        key: `${folder ?? ""}\0${file.path}`,
        path:
          outside && folder !== undefined ? `${folder}/${file.path}` : (turnDiffPath ?? file.path),
        stat: { additions: file.additions, deletions: file.deletions },
        ...(turnDiffPath === undefined ? {} : { turnDiffPath }),
        edits,
      });
    }
    if (list.filesTotal !== undefined && folder !== undefined) truncatedFolders.push(folder);
  };
  const changes = summary && turnChanges(summary);
  // Repositories first: one inside the thread's folder owns its files.
  for (const repository of changes?.repositories ?? []) {
    addSnapshotFiles(repository.cwd, repository.relativePath, repository);
  }
  if (summary) addSnapshotFiles(workspaceRoot, "", summary);

  let recordedOnly = 0;
  for (const [path, edits] of editsByPath) {
    // The snapshot's own total may already count this file.
    if (truncatedFolders.some((folder) => path.startsWith(`${folder}/`))) continue;
    files.push({
      key: path,
      path: workspaceRelativeFilePath(path, workspaceRoot) ?? path,
      edits,
    });
    recordedOnly += 1;
  }

  return {
    files,
    count: (changes?.totals.count ?? 0) + recordedOnly,
    additions: changes?.totals.additions ?? 0,
    deletions: changes?.totals.deletions ?? 0,
    withoutBaseline: (changes?.repositories ?? []).flatMap((repository) =>
      repository.baselineMissing ? [repository.name] : [],
    ),
  };
}
