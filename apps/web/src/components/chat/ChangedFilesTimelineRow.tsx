import { part, plural, T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { use, useState } from "react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { MiddleTruncate } from "../ui/middle-truncate";
import { DiffStatLabel } from "./DiffStatLabel";
import { deriveTurnChangedFiles, type TurnChangedFile } from "./turnChangedFiles";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";

const EXPANDED_FILES_MAX = 10;

export function ChangedFilesTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "changed-files" }>;
}) {
  const gt = useGT();
  const { onOpenTurnDiff, onToggleWorkEntry, workGroupViewState, workspaceRoot } =
    use(TimelineRowCtx);
  const changes = deriveTurnChangedFiles({
    summary: row.summary,
    edits: row.edits,
    workspaceRoot,
  });
  const { files, count, additions, deletions, withoutBaseline } = changes;
  const [toggled, setToggled] = useState(() => workGroupViewState.expandedEntries.has(row.id));
  const expanded = count <= EXPANDED_FILES_MAX !== toggled;
  const toggle = () => {
    onToggleWorkEntry(row.id);
    // The virtualized list unmounts rows, so the choice also lives with the thread's view state.
    if (toggled) workGroupViewState.expandedEntries.delete(row.id);
    else workGroupViewState.expandedEntries.add(row.id);
    setToggled(!toggled);
  };
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  const hiddenCount = count - files.length;
  const hasTurnDiff = files.some((file) => file.stat !== undefined);

  return (
    <section
      className="rounded-lg border border-border/60 bg-secondary/40 text-xs"
      aria-label={gt`Changed files`}
    >
      <div className="flex items-center gap-2 px-3 py-1.5">
        <button
          type="button"
          aria-expanded={expanded}
          data-scroll-anchor-ignore
          onClick={toggle}
          className="flex min-h-6 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        >
          <Chevron aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">
            {count === 0
              ? gt`Files changed`
              : gt`${plural({ count }, { one: part`${{ count }} file changed`, other: part`${{ count }} files changed` })}`}
          </span>
          {additions > 0 || deletions > 0 ? (
            <DiffStatLabel additions={additions} deletions={deletions} layout="inline" />
          ) : null}
        </button>
        {hasTurnDiff && onOpenTurnDiff ? (
          <Button size="xs" variant="ghost-muted" onClick={() => onOpenTurnDiff(row.runId)}>
            <T>Open diff</T>
          </Button>
        ) : null}
      </div>
      {expanded ? (
        <div className="border-t border-border/60 px-1.5 py-1">
          <ul>
            {files.map((file) => (
              <ChangedFileItem key={file.key} file={file} runId={row.runId} />
            ))}
          </ul>
          {hiddenCount > 0 ? (
            <p className="px-2 py-1 text-muted-foreground">
              {gt`${plural({ count: hiddenCount }, { one: part`${{ count: hiddenCount }} more file in the full diff`, other: part`${{ count: hiddenCount }} more files in the full diff` })}`}
            </p>
          ) : null}
          {withoutBaseline.map((name) => (
            <p key={name} className="px-2 py-1 text-muted-foreground">
              {gt`${{ name }} has no snapshot from before this turn, so only the agent's own edits are listed.`}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ChangedFileItem({
  file,
  runId,
}: {
  file: TurnChangedFile;
  runId: Extract<TimelineRow, { kind: "changed-files" }>["runId"];
}) {
  const gt = useGT();
  const { onOpenToolDiff, onOpenTurnDiff } = use(TimelineRowCtx);
  const { turnDiffPath, edits } = file;
  const latestEdit = edits.at(-1);
  const opensTurnDiff = turnDiffPath !== undefined && onOpenTurnDiff !== undefined;
  const open = opensTurnDiff
    ? () => onOpenTurnDiff(runId, turnDiffPath)
    : latestEdit && onOpenToolDiff
      ? () => onOpenToolDiff(latestEdit)
      : undefined;
  const content = (
    <>
      <MiddleTruncate value={file.path} className="flex-1" />
      {file.stat ? (
        <DiffStatLabel additions={file.stat.additions} deletions={file.stat.deletions} />
      ) : null}
    </>
  );
  const className =
    "flex min-h-7 min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-left font-mono";
  return (
    <li className="flex flex-wrap items-center gap-1">
      {open ? (
        <button
          type="button"
          onClick={open}
          className={cn(
            className,
            "cursor-pointer hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
          )}
        >
          {content}
        </button>
      ) : (
        <div className={className}>{content}</div>
      )}
      {/* Without a snapshot no single diff spans several edits, so each opens on its own. */}
      {!opensTurnDiff && onOpenToolDiff && edits.length > 1
        ? edits.map((edit, index) => (
            <Button
              key={edit.itemId}
              size="xs"
              variant="ghost-muted"
              aria-label={gt`Open edit ${{ number: index + 1 }} of ${{ total: edits.length }}`}
              onClick={() => onOpenToolDiff(edit)}
            >
              {index + 1}
            </Button>
          ))
        : null}
    </li>
  );
}
