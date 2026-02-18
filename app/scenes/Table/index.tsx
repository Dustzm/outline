import { observer } from "mobx-react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { StaticContext } from "react-router";
import type { RouteComponentProps } from "react-router-dom";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import styled, { keyframes } from "styled-components";
import {
  applyTableSnapshotOperationInYDoc,
  createTableCellKey,
  normalizeTableSnapshot,
  readTableSnapshotFromYDoc,
  setTableCellInYDoc,
  TABLE_YJS_ROOT_KEY,
  writeTableSnapshotToYDoc,
} from "@shared/collaboration/table";
import { EditorUpdateError } from "@shared/collaboration/CloseEvents";
import EDITOR_VERSION from "@shared/editor/version";
import type {
  TableColumn,
  TableHorizontalAlign,
  TableRow,
  TableSnapshot,
} from "@shared/types";
import { DocumentKind } from "@shared/types";
import { sleep } from "@shared/utils/timers";
import type DocumentModel from "~/models/Document";
import CenteredContent from "~/components/CenteredContent";
import Flex from "~/components/Flex";
import PlaceholderDocument from "~/components/PlaceholderDocument";
import Error404 from "~/scenes/Errors/Error404";
import MarkAsViewed from "~/scenes/Document/components/MarkAsViewed";
import TableContextMenu from "~/scenes/Table/components/ContextMenu";
import TableHeader from "~/scenes/Table/components/Header";
import TableToolbar from "~/scenes/Table/components/Toolbar";
import {
  applyStylePatchToCells,
  copyStyleToCells,
  getAnchorCellKeysInBounds,
  getEffectiveCellStyle,
  mergeCellsInBounds,
  pruneUnusedStyles,
  resolveCellAnchorKey,
  splitMergesForCells,
  splitMergesTouchingRowsOrColumns,
  type TableStylePatch,
} from "~/scenes/Table/operations";
import env from "~/env";
import useCurrentUser from "~/hooks/useCurrentUser";
import useStores from "~/hooks/useStores";
import Logger from "~/utils/Logger";
import { client } from "~/utils/ApiClient";
import { NotFoundError } from "~/utils/errors";

type Params = {
  documentSlug: string;
  revisionId?: string;
};

type LocationState = {
  title?: string;
};

type Props = Partial<
  RouteComponentProps<Params, StaticContext, LocationState>
> & {
  document?: DocumentModel;
  forceReadOnly?: boolean;
};

const ROW_EXTENSION_SIZE = 25;
const COLUMN_EXTENSION_SIZE = 8;
const HEADER_HEIGHT = 42;
const ROW_LABEL_WIDTH = 56;
const EDGE_SCROLL_THRESHOLD = 24;
const EDGE_SCROLL_MAX_SPEED = 24;
const AWARENESS_THROTTLE_MS = 50;

function getColumnName(index: number): string {
  let value = index;
  let columnName = "";

  while (value >= 0) {
    columnName = String.fromCharCode((value % 26) + 65) + columnName;
    value = Math.floor(value / 26) - 1;
  }

  return columnName;
}

function createAdditionalRows(
  currentRows: TableRow[],
  count: number
): TableRow[] {
  const nextRows: TableRow[] = [];

  for (let index = 0; index < count; index += 1) {
    nextRows.push({
      id: `r${currentRows.length + index + 1}`,
      height: 36,
    });
  }

  return nextRows;
}

function createAdditionalColumns(
  currentColumns: TableColumn[],
  count: number
): TableColumn[] {
  const nextColumns: TableColumn[] = [];

  for (let index = 0; index < count; index += 1) {
    const position = currentColumns.length + index;
    nextColumns.push({
      id: `c${position + 1}`,
      name: getColumnName(position),
      width: 160,
    });
  }

  return nextColumns;
}

function createEmptySnapshot(): TableSnapshot {
  return normalizeTableSnapshot(undefined);
}

type TableGridProps = {
  snapshot: TableSnapshot;
  readOnly: boolean;
  onChangeCell: (rowId: string, columnId: string, value: string) => void;
  onSelectionChange: (selection: TableRangeSelection | null) => void;
  onSelectionDragChange: (isDragging: boolean) => void;
  onInsertRow: (rowId: string, position: "before" | "after") => void;
  onDeleteRows: (rowIds: string[]) => void;
  onInsertColumn: (columnId: string, position: "before" | "after") => void;
  onDeleteColumns: (columnIds: string[]) => void;
  onClearSelection: (selection: TableRangeSelection) => void;
  onPasteSelection: (
    selection: TableRangeSelection,
    values: string[][]
  ) => void;
  remoteSelections: TablePresenceSelection[];
};

type CollaborationCloseEvent = {
  event: Event & {
    code?: number;
  };
};

type TableSelectionMode = "cell" | "row" | "column";

interface TableRangeSelection {
  anchorRowId: string;
  anchorColumnId: string;
  focusRowId: string;
  focusColumnId: string;
  mode: TableSelectionMode;
}

interface TableRangeSelectionBounds {
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
}

interface TablePresenceSelection {
  userId: string;
  name: string;
  color: string;
  selection: TableRangeSelection;
}

interface TableContextTarget {
  kind: "cell" | "row" | "column";
  rowId?: string;
  columnId?: string;
}

interface TableSelectionOverlayRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function isTableLegacyCellSelection(
  value: unknown
): value is { rowId: string; columnId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "rowId" in value &&
    typeof value.rowId === "string" &&
    "columnId" in value &&
    typeof value.columnId === "string"
  );
}

function isTableRangeSelection(value: unknown): value is TableRangeSelection {
  return (
    typeof value === "object" &&
    value !== null &&
    "anchorRowId" in value &&
    typeof value.anchorRowId === "string" &&
    "anchorColumnId" in value &&
    typeof value.anchorColumnId === "string" &&
    "focusRowId" in value &&
    typeof value.focusRowId === "string" &&
    "focusColumnId" in value &&
    typeof value.focusColumnId === "string" &&
    "mode" in value &&
    (value.mode === "cell" || value.mode === "row" || value.mode === "column")
  );
}

function isTablePresenceUser(
  value: unknown
): value is { id: string; name: string; color: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "color" in value &&
    typeof value.color === "string"
  );
}

function parseNumericSuffix(value: string, prefix: string): number | null {
  if (!value.startsWith(prefix)) {
    return null;
  }

  const numericValue = Number(value.slice(prefix.length));
  return Number.isInteger(numericValue) ? numericValue : null;
}

function createNextRowId(rows: TableRow[]): string {
  const maxNumericId = rows.reduce((memo, row) => {
    const numericId = parseNumericSuffix(row.id, "r");
    return numericId && numericId > memo ? numericId : memo;
  }, 0);

  return `r${maxNumericId + 1}`;
}

function createNextColumn(columns: TableColumn[]): TableColumn {
  const maxNumericId = columns.reduce((memo, column) => {
    const numericId = parseNumericSuffix(column.id, "c");
    return numericId && numericId > memo ? numericId : memo;
  }, 0);
  const nextNumericId = maxNumericId + 1;

  return {
    id: `c${nextNumericId}`,
    name: getColumnName(nextNumericId - 1),
    width: 160,
  };
}

function getSelectionBounds(
  selection: TableRangeSelection,
  rowIndexById: Record<string, number>,
  columnIndexById: Record<string, number>,
  rowCount: number,
  columnCount: number
): TableRangeSelectionBounds | null {
  const anchorRowIndex = rowIndexById[selection.anchorRowId];
  const focusRowIndex = rowIndexById[selection.focusRowId];
  const anchorColumnIndex = columnIndexById[selection.anchorColumnId];
  const focusColumnIndex = columnIndexById[selection.focusColumnId];

  if (
    anchorRowIndex === undefined ||
    focusRowIndex === undefined ||
    anchorColumnIndex === undefined ||
    focusColumnIndex === undefined
  ) {
    return null;
  }

  const startRowIndex = Math.min(anchorRowIndex, focusRowIndex);
  const endRowIndex = Math.max(anchorRowIndex, focusRowIndex);
  const startColumnIndex = Math.min(anchorColumnIndex, focusColumnIndex);
  const endColumnIndex = Math.max(anchorColumnIndex, focusColumnIndex);

  if (selection.mode === "row") {
    return {
      startRowIndex,
      endRowIndex,
      startColumnIndex: 0,
      endColumnIndex: Math.max(0, columnCount - 1),
    };
  }

  if (selection.mode === "column") {
    return {
      startRowIndex: 0,
      endRowIndex: Math.max(0, rowCount - 1),
      startColumnIndex,
      endColumnIndex,
    };
  }

  return {
    startRowIndex,
    endRowIndex,
    startColumnIndex,
    endColumnIndex,
  };
}

function isCellInBounds(
  rowIndex: number,
  columnIndex: number,
  bounds: TableRangeSelectionBounds | null
): boolean {
  if (!bounds) {
    return false;
  }

  return (
    rowIndex >= bounds.startRowIndex &&
    rowIndex <= bounds.endRowIndex &&
    columnIndex >= bounds.startColumnIndex &&
    columnIndex <= bounds.endColumnIndex
  );
}

function isSelectionEqual(
  a: TableRangeSelection | null,
  b: TableRangeSelection | null
) {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
  }

  return (
    a.anchorRowId === b.anchorRowId &&
    a.anchorColumnId === b.anchorColumnId &&
    a.focusRowId === b.focusRowId &&
    a.focusColumnId === b.focusColumnId &&
    a.mode === b.mode
  );
}

function TableGrid({
  snapshot,
  readOnly,
  onChangeCell,
  onSelectionChange,
  onSelectionDragChange,
  onInsertRow,
  onDeleteRows,
  onInsertColumn,
  onDeleteColumns,
  onClearSelection,
  onPasteSelection,
  remoteSelections,
}: TableGridProps) {
  const { t } = useTranslation();
  const parentRef = useRef<HTMLDivElement>(null);
  const draftValueRef = useRef("");
  const selectionRef = useRef<TableRangeSelection | null>(null);
  const lastDragCellKeyRef = useRef<string | null>(null);
  const dragAnchorRef = useRef<{ rowId: string; columnId: string } | null>(
    null
  );
  const dragPointerIdRef = useRef<number | null>(null);
  const ignoreNextClickRef = useRef(false);
  const pointerPositionRef = useRef<{ x: number; y: number } | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const pointerSelectionRafRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const selectionEmitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const pendingSelectionEmitRef = useRef<TableRangeSelection | null>(null);
  const lastEmittedSelectionRef = useRef<TableRangeSelection | null>(null);
  const [editingCellKey, setEditingCellKey] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [copiedSelection, setCopiedSelection] =
    useState<TableRangeSelection | null>(null);

  const rows = snapshot.rows;
  const columns = snapshot.columns;
  const firstRowId = rows[0]?.id;
  const firstColumnId = columns[0]?.id;
  const lastRowId = rows[rows.length - 1]?.id;
  const lastColumnId = columns[columns.length - 1]?.id;
  const [selection, setSelection] = useState<TableRangeSelection | null>(
    firstRowId && firstColumnId && lastRowId && lastColumnId
      ? {
          anchorRowId: firstRowId,
          anchorColumnId: firstColumnId,
          focusRowId: firstRowId,
          focusColumnId: firstColumnId,
          mode: "cell",
        }
      : null
  );
  const [contextTarget, setContextTarget] = useState<TableContextTarget | null>(
    null
  );
  const rowIndexById = useMemo(
    () =>
      rows.reduce(
        (memo, row, index) => {
          memo[row.id] = index;
          return memo;
        },
        {} as Record<string, number>
      ),
    [rows]
  );
  const columnIndexById = useMemo(
    () =>
      columns.reduce(
        (memo, column, index) => {
          memo[column.id] = index;
          return memo;
        },
        {} as Record<string, number>
      ),
    [columns]
  );
  const resolveAnchorPosition = useCallback(
    (rowId: string, columnId: string) => {
      const anchorCellKey = resolveCellAnchorKey(snapshot, rowId, columnId);
      const [anchorRowId, anchorColumnId] = anchorCellKey.split(":");

      if (
        !anchorRowId ||
        !anchorColumnId ||
        rowIndexById[anchorRowId] === undefined ||
        columnIndexById[anchorColumnId] === undefined
      ) {
        return {
          rowId,
          columnId,
          cellKey: createTableCellKey(rowId, columnId),
        };
      }

      return {
        rowId: anchorRowId,
        columnId: anchorColumnId,
        cellKey: anchorCellKey,
      };
    },
    [columnIndexById, rowIndexById, snapshot]
  );
  const selectionBounds = useMemo(
    () =>
      selection
        ? getSelectionBounds(
            selection,
            rowIndexById,
            columnIndexById,
            rows.length,
            columns.length
          )
        : null,
    [columnIndexById, columns.length, rowIndexById, rows.length, selection]
  );
  const expandedSelectionBounds = useMemo(() => {
    if (!selection || !selectionBounds || selection.mode !== "cell") {
      return selectionBounds;
    }
    if (
      selection.anchorRowId !== selection.focusRowId ||
      selection.anchorColumnId !== selection.focusColumnId
    ) {
      return selectionBounds;
    }

    const merge = snapshot.merges[
      createTableCellKey(selection.focusRowId, selection.focusColumnId)
    ];
    if (!merge) {
      return selectionBounds;
    }

    return {
      ...selectionBounds,
      endRowIndex: Math.min(rows.length - 1, selectionBounds.startRowIndex + merge.rowSpan - 1),
      endColumnIndex: Math.min(
        columns.length - 1,
        selectionBounds.startColumnIndex + merge.colSpan - 1
      ),
    };
  }, [columns.length, rows.length, selection, selectionBounds, snapshot.merges]);
  const rowOffsets = useMemo(() => {
    const offsets = new Array(rows.length + 1).fill(0);
    for (let index = 0; index < rows.length; index += 1) {
      offsets[index + 1] = offsets[index] + (rows[index]?.height ?? 36);
    }
    return offsets;
  }, [rows]);
  const columnOffsets = useMemo(() => {
    const offsets = new Array(columns.length + 1).fill(0);
    for (let index = 0; index < columns.length; index += 1) {
      offsets[index + 1] = offsets[index] + (columns[index]?.width ?? 160);
    }
    return offsets;
  }, [columns]);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => rows[index]?.height ?? 36,
    overscan: isDraggingSelection ? 12 : 24,
  });
  const columnVirtualizer = useVirtualizer({
    horizontal: true,
    count: columns.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => columns[index]?.width ?? 160,
    overscan: isDraggingSelection ? 6 : 10,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const virtualColumns = columnVirtualizer.getVirtualItems();
  const totalWidth = columnVirtualizer.getTotalSize() + ROW_LABEL_WIDTH;
  const totalHeight = rowVirtualizer.getTotalSize() + HEADER_HEIGHT;
  const getOverlayRect = useCallback(
    (bounds: TableRangeSelectionBounds | null): TableSelectionOverlayRect | null => {
      if (!bounds) {
        return null;
      }

      const top = HEADER_HEIGHT + rowOffsets[bounds.startRowIndex];
      const left = ROW_LABEL_WIDTH + columnOffsets[bounds.startColumnIndex];
      const width =
        columnOffsets[bounds.endColumnIndex + 1] -
        columnOffsets[bounds.startColumnIndex];
      const height =
        rowOffsets[bounds.endRowIndex + 1] - rowOffsets[bounds.startRowIndex];

      if (width <= 0 || height <= 0) {
        return null;
      }

      return {
        top,
        left,
        width,
        height,
      };
    },
    [columnOffsets, rowOffsets]
  );
  const localSelectionOverlay = useMemo(
    () => getOverlayRect(expandedSelectionBounds),
    [expandedSelectionBounds, getOverlayRect]
  );
  const copiedSelectionBounds = useMemo(
    () =>
      copiedSelection
        ? getSelectionBounds(
            copiedSelection,
            rowIndexById,
            columnIndexById,
            rows.length,
            columns.length
          )
        : null,
    [columnIndexById, columns.length, copiedSelection, rowIndexById, rows.length]
  );
  const expandedCopiedSelectionBounds = useMemo(() => {
    if (!copiedSelection || !copiedSelectionBounds || copiedSelection.mode !== "cell") {
      return copiedSelectionBounds;
    }
    if (
      copiedSelection.anchorRowId !== copiedSelection.focusRowId ||
      copiedSelection.anchorColumnId !== copiedSelection.focusColumnId
    ) {
      return copiedSelectionBounds;
    }

    const merge = snapshot.merges[
      createTableCellKey(copiedSelection.focusRowId, copiedSelection.focusColumnId)
    ];
    if (!merge) {
      return copiedSelectionBounds;
    }

    return {
      ...copiedSelectionBounds,
      endRowIndex: Math.min(
        rows.length - 1,
        copiedSelectionBounds.startRowIndex + merge.rowSpan - 1
      ),
      endColumnIndex: Math.min(
        columns.length - 1,
        copiedSelectionBounds.startColumnIndex + merge.colSpan - 1
      ),
    };
  }, [
    columns.length,
    copiedSelection,
    copiedSelectionBounds,
    rows.length,
    snapshot.merges,
  ]);
  const copiedSelectionOverlay = useMemo(
    () => getOverlayRect(expandedCopiedSelectionBounds),
    [expandedCopiedSelectionBounds, getOverlayRect]
  );
  const hideLocalSelectionOverlay = useMemo(
    () => isSelectionEqual(selection, copiedSelection),
    [copiedSelection, selection]
  );
  const remoteSelectionOverlays = useMemo(() => {
    const overlays: Array<
      TableSelectionOverlayRect & {
        key: string;
        color: string;
        label: string;
      }
    > = [];

    for (const remoteSelection of remoteSelections) {
      const bounds = getSelectionBounds(
        remoteSelection.selection,
        rowIndexById,
        columnIndexById,
        rows.length,
        columns.length
      );
      const rect = getOverlayRect(bounds);
      if (!rect) {
        continue;
      }

      overlays.push({
        ...rect,
        key: `${remoteSelection.userId}:${remoteSelection.selection.anchorRowId}:${remoteSelection.selection.anchorColumnId}:${remoteSelection.selection.focusRowId}:${remoteSelection.selection.focusColumnId}:${remoteSelection.selection.mode}`,
        color: remoteSelection.color,
        label: remoteSelection.name,
      });
    }

    return overlays;
  }, [
    columnIndexById,
    columns.length,
    getOverlayRect,
    remoteSelections,
    rowIndexById,
    rows.length,
  ]);

  const emitSelectionChange = useCallback(
    (nextSelection: TableRangeSelection | null) => {
      if (isSelectionEqual(lastEmittedSelectionRef.current, nextSelection)) {
        return;
      }

      lastEmittedSelectionRef.current = nextSelection;
      onSelectionChange(nextSelection);
    },
    [onSelectionChange]
  );

  const scheduleSelectionEmit = useCallback(
    (nextSelection: TableRangeSelection | null) => {
      if (!isDraggingRef.current) {
        if (selectionEmitTimeoutRef.current) {
          clearTimeout(selectionEmitTimeoutRef.current);
          selectionEmitTimeoutRef.current = null;
        }
        pendingSelectionEmitRef.current = null;
        emitSelectionChange(nextSelection);
        return;
      }

      pendingSelectionEmitRef.current = nextSelection;
      if (selectionEmitTimeoutRef.current) {
        return;
      }

      selectionEmitTimeoutRef.current = setTimeout(() => {
        selectionEmitTimeoutRef.current = null;
        emitSelectionChange(pendingSelectionEmitRef.current);
      }, AWARENESS_THROTTLE_MS);
    },
    [emitSelectionChange]
  );

  const flushSelectionEmit = useCallback(() => {
    if (selectionEmitTimeoutRef.current) {
      clearTimeout(selectionEmitTimeoutRef.current);
      selectionEmitTimeoutRef.current = null;
    }

    emitSelectionChange(pendingSelectionEmitRef.current ?? selectionRef.current);
    pendingSelectionEmitRef.current = null;
  }, [emitSelectionChange]);

  const updateSelection = useCallback(
    (nextSelection: TableRangeSelection | null) => {
      if (isSelectionEqual(selectionRef.current, nextSelection)) {
        return;
      }

      selectionRef.current = nextSelection;
      setSelection(nextSelection);
      scheduleSelectionEmit(nextSelection);
    },
    [scheduleSelectionEmit]
  );

  const ensureCellSelection = useCallback(
    (rowId: string, columnId: string): TableRangeSelection => ({
      anchorRowId: rowId,
      anchorColumnId: columnId,
      focusRowId: rowId,
      focusColumnId: columnId,
      mode: "cell",
    }),
    []
  );

  const getIndexByOffset = useCallback((offsets: number[], offset: number) => {
    if (offsets.length <= 1) {
      return 0;
    }

    const maxOffset = offsets[offsets.length - 1] - 1;
    const clampedOffset = Math.max(0, Math.min(maxOffset, offset));
    let low = 0;
    let high = offsets.length - 2;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const start = offsets[mid];
      const end = offsets[mid + 1];

      if (clampedOffset >= start && clampedOffset < end) {
        return mid;
      }

      if (clampedOffset < start) {
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }

    return Math.max(0, Math.min(offsets.length - 2, low));
  }, []);

  const resolveCellAtClientPosition = useCallback(
    (clientX: number, clientY: number) => {
      const viewport = parentRef.current;
      if (!viewport || rows.length === 0 || columns.length === 0) {
        return null;
      }

      const rect = viewport.getBoundingClientRect();
      const localX = Math.max(
        ROW_LABEL_WIDTH,
        Math.min(rect.width - 1, clientX - rect.left)
      );
      const localY = Math.max(
        HEADER_HEIGHT,
        Math.min(rect.height - 1, clientY - rect.top)
      );
      const contentX = viewport.scrollLeft + (localX - ROW_LABEL_WIDTH);
      const contentY = viewport.scrollTop + (localY - HEADER_HEIGHT);
      const rowIndex = getIndexByOffset(rowOffsets, contentY);
      const columnIndex = getIndexByOffset(columnOffsets, contentX);
      const row = rows[rowIndex];
      const column = columns[columnIndex];

      if (!row || !column) {
        return null;
      }

      const anchorPosition = resolveAnchorPosition(row.id, column.id);

      return {
        rowId: anchorPosition.rowId,
        columnId: anchorPosition.columnId,
      };
    },
    [
      columnOffsets,
      columns,
      getIndexByOffset,
      resolveAnchorPosition,
      rowOffsets,
      rows,
    ]
  );

  const updateDragSelectionAtClientPosition = useCallback(
    (clientX: number, clientY: number) => {
      const anchor = dragAnchorRef.current;
      if (!anchor) {
        return;
      }

      const hitCell = resolveCellAtClientPosition(clientX, clientY);
      if (!hitCell) {
        return;
      }

      const nextCellKey = createTableCellKey(hitCell.rowId, hitCell.columnId);
      const currentSelection = selectionRef.current;
      if (
        currentSelection &&
        lastDragCellKeyRef.current === nextCellKey &&
        currentSelection.focusRowId === hitCell.rowId &&
        currentSelection.focusColumnId === hitCell.columnId &&
        currentSelection.anchorRowId === anchor.rowId &&
        currentSelection.anchorColumnId === anchor.columnId &&
        currentSelection.mode === "cell"
      ) {
        return;
      }

      lastDragCellKeyRef.current = nextCellKey;
      updateSelection({
        anchorRowId: anchor.rowId,
        anchorColumnId: anchor.columnId,
        focusRowId: hitCell.rowId,
        focusColumnId: hitCell.columnId,
        mode: "cell",
      });
    },
    [resolveCellAtClientPosition, updateSelection]
  );

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const stopPointerSelectionFrame = useCallback(() => {
    if (pointerSelectionRafRef.current !== null) {
      cancelAnimationFrame(pointerSelectionRafRef.current);
      pointerSelectionRafRef.current = null;
    }
  }, []);

  const focusGridViewport = useCallback(() => {
    const viewport = parentRef.current;
    if (!viewport) {
      return;
    }

    try {
      viewport.focus({ preventScroll: true });
    } catch {
      viewport.focus();
    }
  }, []);

  const endDragSelection = useCallback(
    (skipNextClick: boolean) => {
      if (!isDraggingRef.current) {
        return;
      }

      isDraggingRef.current = false;
      dragPointerIdRef.current = null;
      dragAnchorRef.current = null;
      setIsDraggingSelection(false);
      stopAutoScroll();
      stopPointerSelectionFrame();
      flushSelectionEmit();
      if (skipNextClick) {
        ignoreNextClickRef.current = true;
      }
    },
    [flushSelectionEmit, stopAutoScroll, stopPointerSelectionFrame]
  );

  const runAutoScrollFrame = useCallback(() => {
    if (!isDraggingRef.current) {
      stopAutoScroll();
      return;
    }

    const viewport = parentRef.current;
    const pointerPosition = pointerPositionRef.current;
    if (!viewport || !pointerPosition) {
      stopAutoScroll();
      return;
    }

    const rect = viewport.getBoundingClientRect();
    const distanceTop = pointerPosition.y - rect.top;
    const distanceBottom = rect.bottom - pointerPosition.y;
    const distanceLeft = pointerPosition.x - rect.left;
    const distanceRight = rect.right - pointerPosition.x;
    let deltaY = 0;
    let deltaX = 0;

    if (distanceTop < EDGE_SCROLL_THRESHOLD) {
      deltaY = -Math.min(
        EDGE_SCROLL_MAX_SPEED,
        EDGE_SCROLL_THRESHOLD - distanceTop
      );
    } else if (distanceBottom < EDGE_SCROLL_THRESHOLD) {
      deltaY = Math.min(
        EDGE_SCROLL_MAX_SPEED,
        EDGE_SCROLL_THRESHOLD - distanceBottom
      );
    }

    if (distanceLeft < EDGE_SCROLL_THRESHOLD) {
      deltaX = -Math.min(
        EDGE_SCROLL_MAX_SPEED,
        EDGE_SCROLL_THRESHOLD - distanceLeft
      );
    } else if (distanceRight < EDGE_SCROLL_THRESHOLD) {
      deltaX = Math.min(
        EDGE_SCROLL_MAX_SPEED,
        EDGE_SCROLL_THRESHOLD - distanceRight
      );
    }

    if (deltaX === 0 && deltaY === 0) {
      stopAutoScroll();
      return;
    }

    viewport.scrollLeft = Math.max(
      0,
      Math.min(
        viewport.scrollWidth - viewport.clientWidth,
        viewport.scrollLeft + deltaX
      )
    );
    viewport.scrollTop = Math.max(
      0,
      Math.min(
        viewport.scrollHeight - viewport.clientHeight,
        viewport.scrollTop + deltaY
      )
    );
    updateDragSelectionAtClientPosition(pointerPosition.x, pointerPosition.y);
    autoScrollRafRef.current = requestAnimationFrame(runAutoScrollFrame);
  }, [stopAutoScroll, updateDragSelectionAtClientPosition]);

  const startAutoScrollIfNeeded = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      return;
    }

    autoScrollRafRef.current = requestAnimationFrame(runAutoScrollFrame);
  }, [runAutoScrollFrame]);

  const updateAutoScrollByPointerPosition = useCallback(
    (clientX: number, clientY: number) => {
      const viewport = parentRef.current;
      if (!viewport) {
        return;
      }

      const rect = viewport.getBoundingClientRect();
      const nearVerticalEdge =
        clientY - rect.top < EDGE_SCROLL_THRESHOLD ||
        rect.bottom - clientY < EDGE_SCROLL_THRESHOLD;
      const nearHorizontalEdge =
        clientX - rect.left < EDGE_SCROLL_THRESHOLD ||
        rect.right - clientX < EDGE_SCROLL_THRESHOLD;

      if (nearVerticalEdge || nearHorizontalEdge) {
        startAutoScrollIfNeeded();
      } else {
        stopAutoScroll();
      }
    },
    [startAutoScrollIfNeeded, stopAutoScroll]
  );

  const handleCellPointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLDivElement>,
      rowId: string,
      columnId: string
    ) => {
      if (readOnly || editingCellKey || event.button !== 0) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      const anchorPosition = resolveAnchorPosition(rowId, columnId);
      setContextTarget(null);
      dragPointerIdRef.current = event.pointerId;
      dragAnchorRef.current = {
        rowId: anchorPosition.rowId,
        columnId: anchorPosition.columnId,
      };
      pointerPositionRef.current = {
        x: event.clientX,
        y: event.clientY,
      };
      lastDragCellKeyRef.current = anchorPosition.cellKey;
      isDraggingRef.current = true;
      setIsDraggingSelection(true);
      updateSelection(
        ensureCellSelection(anchorPosition.rowId, anchorPosition.columnId)
      );
      focusGridViewport();
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [
      editingCellKey,
      ensureCellSelection,
      focusGridViewport,
      readOnly,
      resolveAnchorPosition,
      updateSelection,
    ]
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent) => {
      if (
        !isDraggingRef.current ||
        dragPointerIdRef.current === null ||
        event.pointerId !== dragPointerIdRef.current
      ) {
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }
      pointerPositionRef.current = {
        x: event.clientX,
        y: event.clientY,
      };
      if (pointerSelectionRafRef.current === null) {
        pointerSelectionRafRef.current = requestAnimationFrame(() => {
          pointerSelectionRafRef.current = null;
          const pointerPosition = pointerPositionRef.current;
          if (!pointerPosition) {
            return;
          }

          updateDragSelectionAtClientPosition(
            pointerPosition.x,
            pointerPosition.y
          );
        });
      }
      updateAutoScrollByPointerPosition(event.clientX, event.clientY);
    },
    [updateAutoScrollByPointerPosition, updateDragSelectionAtClientPosition]
  );

  const handlePointerUpOrCancel = useCallback(
    (event: PointerEvent) => {
      if (
        dragPointerIdRef.current === null ||
        event.pointerId !== dragPointerIdRef.current
      ) {
        return;
      }

      endDragSelection(true);
    },
    [endDragSelection]
  );

  const handleCellClick = useCallback(
    (rowId: string, columnId: string, shiftKey: boolean) => {
      const anchorPosition = resolveAnchorPosition(rowId, columnId);

      if (ignoreNextClickRef.current) {
        ignoreNextClickRef.current = false;
        return;
      }

      if (shiftKey && selectionRef.current?.mode === "cell") {
        updateSelection({
          ...selectionRef.current,
          focusRowId: anchorPosition.rowId,
          focusColumnId: anchorPosition.columnId,
        });
        return;
      }

      updateSelection(
        ensureCellSelection(anchorPosition.rowId, anchorPosition.columnId)
      );
    },
    [ensureCellSelection, resolveAnchorPosition, updateSelection]
  );

  const handleRowHeaderClick = useCallback(
    (rowId: string, shiftKey: boolean) => {
      if (!firstColumnId || !lastColumnId) {
        return;
      }

      const anchorRowId =
        shiftKey && selectionRef.current?.mode === "row"
          ? selectionRef.current.anchorRowId
          : rowId;
      const focusRowId = rowId;

      updateSelection({
        anchorRowId,
        focusRowId,
        anchorColumnId: firstColumnId,
        focusColumnId: lastColumnId,
        mode: "row",
      });
    },
    [firstColumnId, lastColumnId, updateSelection]
  );

  const handleColumnHeaderClick = useCallback(
    (columnId: string, shiftKey: boolean) => {
      if (!firstRowId || !lastRowId) {
        return;
      }

      const anchorColumnId =
        shiftKey && selectionRef.current?.mode === "column"
          ? selectionRef.current.anchorColumnId
          : columnId;
      const focusColumnId = columnId;

      updateSelection({
        anchorRowId: firstRowId,
        focusRowId: lastRowId,
        anchorColumnId,
        focusColumnId,
        mode: "column",
      });
    },
    [firstRowId, lastRowId, updateSelection]
  );

  const handleStartEdit = useCallback(
    (rowId: string, columnId: string, initialValue: string) => {
      const anchorPosition = resolveAnchorPosition(rowId, columnId);
      const cellSelection = ensureCellSelection(
        anchorPosition.rowId,
        anchorPosition.columnId
      );
      updateSelection(cellSelection);
      setEditingCellKey(anchorPosition.cellKey);
      setDraftValue(initialValue);
      draftValueRef.current = initialValue;
    },
    [ensureCellSelection, resolveAnchorPosition, updateSelection]
  );

  const handleCancelEdit = useCallback(() => {
    setEditingCellKey(null);
    setDraftValue("");
    draftValueRef.current = "";
  }, []);

  const setCopiedSelectionFrom = useCallback(
    (nextSelection: TableRangeSelection | null) => {
      if (!nextSelection) {
        setCopiedSelection(null);
        return;
      }

      setCopiedSelection({
        anchorRowId: nextSelection.anchorRowId,
        anchorColumnId: nextSelection.anchorColumnId,
        focusRowId: nextSelection.focusRowId,
        focusColumnId: nextSelection.focusColumnId,
        mode: nextSelection.mode,
      });
    },
    []
  );

  const clearCopiedSelection = useCallback(() => {
    setCopiedSelection(null);
  }, []);

  const handleCommit = useCallback(
    (rowId: string, columnId: string, nextValue?: string) => {
      const anchorPosition = resolveAnchorPosition(rowId, columnId);
      const cellKey = anchorPosition.cellKey;
      const previousValue = snapshot.cells[cellKey]?.value ?? "";
      const value = nextValue ?? draftValueRef.current;

      if (value !== previousValue) {
        onChangeCell(anchorPosition.rowId, anchorPosition.columnId, value);
      }

      setEditingCellKey(null);
      setDraftValue("");
      draftValueRef.current = "";
    },
    [onChangeCell, resolveAnchorPosition, snapshot.cells]
  );

  const getSelectionMatrix = useCallback(
    (currentSelection: TableRangeSelection): string[][] => {
      const bounds = getSelectionBounds(
        currentSelection,
        rowIndexById,
        columnIndexById,
        rows.length,
        columns.length
      );

      if (!bounds) {
        return [];
      }

      const matrix: string[][] = [];

      for (
        let rowIndex = bounds.startRowIndex;
        rowIndex <= bounds.endRowIndex;
        rowIndex += 1
      ) {
        const row = rows[rowIndex];
        if (!row) {
          continue;
        }

        const values: string[] = [];
        for (
          let columnIndex = bounds.startColumnIndex;
          columnIndex <= bounds.endColumnIndex;
          columnIndex += 1
        ) {
          const column = columns[columnIndex];
          if (!column) {
            continue;
          }

          values.push(
            snapshot.cells[createTableCellKey(row.id, column.id)]?.value ?? ""
          );
        }
        matrix.push(values);
      }

      return matrix;
    },
    [columnIndexById, columns, rowIndexById, rows, snapshot.cells]
  );

  const copySelectionToClipboard = useCallback(
    async (currentSelection: TableRangeSelection | null) => {
      if (!currentSelection) {
        return false;
      }
      const matrix = getSelectionMatrix(currentSelection);
      if (matrix.length === 0) {
        return false;
      }
      const text = matrix.map((row) => row.join("\t")).join("\n");
      try {
        await navigator.clipboard.writeText(text);
        setCopiedSelectionFrom(currentSelection);
        return true;
      } catch (error) {
        Logger.warn("Unable to write selection to clipboard", error);
        return false;
      }
    },
    [getSelectionMatrix, setCopiedSelectionFrom]
  );

  const handlePasteText = useCallback(
    (text: string, currentSelection: TableRangeSelection | null) => {
      if (!text || !currentSelection || readOnly) {
        return false;
      }

      const rowsData = text
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .split("\n")
        .map((line) => line.split("\t"));
      const filteredRows = rowsData.filter(
        (row, index) =>
          !(row.length === 1 && row[0] === "" && index === rowsData.length - 1)
      );

      if (filteredRows.length === 0) {
        return false;
      }

      onPasteSelection(currentSelection, filteredRows);
      return true;
    },
    [onPasteSelection, readOnly]
  );

  const handleGridPaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      if (editingCellKey || readOnly) {
        return;
      }

      const text = event.clipboardData.getData("text/plain");
      if (!text) {
        return;
      }

      event.preventDefault();
      if (handlePasteText(text, selectionRef.current)) {
        clearCopiedSelection();
      }
    },
    [clearCopiedSelection, editingCellKey, handlePasteText, readOnly]
  );

  const handleGridKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const currentSelection = selectionRef.current;
      if (!currentSelection) {
        return;
      }

      if (
        !editingCellKey &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "c"
      ) {
        event.preventDefault();
        void copySelectionToClipboard(currentSelection);
        return;
      }

      if (!editingCellKey && event.key === "Escape") {
        if (copiedSelection) {
          event.preventDefault();
          clearCopiedSelection();
        }
        return;
      }

      if (readOnly || editingCellKey) {
        return;
      }

      const selectedKey = createTableCellKey(
        currentSelection.focusRowId,
        currentSelection.focusColumnId
      );
      const selectedValue = snapshot.cells[selectedKey]?.value ?? "";

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        onClearSelection(currentSelection);
        return;
      }

      if (event.key === "Enter" || event.key === "F2") {
        event.preventDefault();
        handleStartEdit(
          currentSelection.focusRowId,
          currentSelection.focusColumnId,
          selectedValue
        );
        return;
      }

      const focusRowIndex = rowIndexById[currentSelection.focusRowId];
      const focusColumnIndex = columnIndexById[currentSelection.focusColumnId];
      if (focusRowIndex !== undefined && focusColumnIndex !== undefined) {
        const goToCell = (
          nextRowIndex: number,
          nextColumnIndex: number,
          extend: boolean
        ) => {
          const row = rows[nextRowIndex];
          const column = columns[nextColumnIndex];
          if (!row || !column) {
            return;
          }

          if (extend && currentSelection.mode === "cell") {
            updateSelection({
              ...currentSelection,
              focusRowId: row.id,
              focusColumnId: column.id,
            });
          } else {
            updateSelection(ensureCellSelection(row.id, column.id));
          }
        };

        if (event.key === "ArrowUp") {
          event.preventDefault();
          goToCell(
            Math.max(0, focusRowIndex - 1),
            focusColumnIndex,
            event.shiftKey
          );
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          goToCell(
            Math.min(rows.length - 1, focusRowIndex + 1),
            focusColumnIndex,
            event.shiftKey
          );
          return;
        }
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          goToCell(
            focusRowIndex,
            Math.max(0, focusColumnIndex - 1),
            event.shiftKey
          );
          return;
        }
        if (event.key === "ArrowRight") {
          event.preventDefault();
          goToCell(
            focusRowIndex,
            Math.min(columns.length - 1, focusColumnIndex + 1),
            event.shiftKey
          );
          return;
        }
      }

      const isPrintableKey =
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey;

      if (isPrintableKey) {
        event.preventDefault();
        handleStartEdit(
          currentSelection.focusRowId,
          currentSelection.focusColumnId,
          event.key
        );
      }
    },
    [
      columnIndexById,
      clearCopiedSelection,
      columns,
      copiedSelection,
      copySelectionToClipboard,
      editingCellKey,
      ensureCellSelection,
      handleStartEdit,
      onClearSelection,
      readOnly,
      rowIndexById,
      rows,
      snapshot.cells,
      updateSelection,
    ]
  );

  useEffect(() => {
    onSelectionDragChange(isDraggingSelection);
  }, [isDraggingSelection, onSelectionDragChange]);

  useEffect(() => {
    if (!isDraggingSelection) {
      return;
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUpOrCancel);
    window.addEventListener("pointercancel", handlePointerUpOrCancel);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUpOrCancel);
      window.removeEventListener("pointercancel", handlePointerUpOrCancel);
    };
  }, [handlePointerMove, handlePointerUpOrCancel, isDraggingSelection]);

  useEffect(
    () => () => {
      endDragSelection(false);
      updateSelection(null);
      onSelectionDragChange(false);
    },
    [endDragSelection, onSelectionDragChange, updateSelection]
  );

  useEffect(
    () => () => {
      if (selectionEmitTimeoutRef.current) {
        clearTimeout(selectionEmitTimeoutRef.current);
        selectionEmitTimeoutRef.current = null;
      }
      pendingSelectionEmitRef.current = null;
      stopPointerSelectionFrame();
    },
    [stopPointerSelectionFrame]
  );

  const getSelectedRowIds = useCallback(() => {
    if (!selectionBounds) {
      return [];
    }

    return rows
      .slice(selectionBounds.startRowIndex, selectionBounds.endRowIndex + 1)
      .map((row) => row.id);
  }, [rows, selectionBounds]);

  const getSelectedColumnIds = useCallback(() => {
    if (!selectionBounds) {
      return [];
    }

    return columns
      .slice(
        selectionBounds.startColumnIndex,
        selectionBounds.endColumnIndex + 1
      )
      .map((column) => column.id);
  }, [columns, selectionBounds]);

  const contextMenuItems = useMemo(() => {
    if (!contextTarget) {
      return [];
    }

    if (contextTarget.kind === "row" && contextTarget.rowId) {
      const selected = getSelectedRowIds();
      const targets = selected.includes(contextTarget.rowId)
        ? selected
        : [contextTarget.rowId];

      return [
        {
          id: "insert-row-above",
          label: t("Insert row above"),
          onSelect: () => onInsertRow(contextTarget.rowId!, "before"),
          disabled: readOnly,
        },
        {
          id: "insert-row-below",
          label: t("Insert row below"),
          onSelect: () => onInsertRow(contextTarget.rowId!, "after"),
          disabled: readOnly,
        },
        {
          id: "delete-row",
          label: t("Delete row"),
          onSelect: () => onDeleteRows(targets),
          disabled: readOnly,
          dangerous: true,
          separatorBefore: true,
        },
      ];
    }

    if (contextTarget.kind === "column" && contextTarget.columnId) {
      const selected = getSelectedColumnIds();
      const targets = selected.includes(contextTarget.columnId)
        ? selected
        : [contextTarget.columnId];

      return [
        {
          id: "insert-column-left",
          label: t("Insert column left"),
          onSelect: () => onInsertColumn(contextTarget.columnId!, "before"),
          disabled: readOnly,
        },
        {
          id: "insert-column-right",
          label: t("Insert column right"),
          onSelect: () => onInsertColumn(contextTarget.columnId!, "after"),
          disabled: readOnly,
        },
        {
          id: "delete-column",
          label: t("Delete column"),
          onSelect: () => onDeleteColumns(targets),
          disabled: readOnly,
          dangerous: true,
          separatorBefore: true,
        },
      ];
    }

    if (
      contextTarget.kind === "cell" &&
      contextTarget.rowId &&
      contextTarget.columnId
    ) {
      const selectedRows = getSelectedRowIds();
      const selectedColumns = getSelectedColumnIds();
      const rowIndex = rowIndexById[contextTarget.rowId];
      const columnIndex = columnIndexById[contextTarget.columnId];
      const isInsideSelection =
        rowIndex !== undefined &&
        columnIndex !== undefined &&
        isCellInBounds(rowIndex, columnIndex, expandedSelectionBounds);
      const activeSelection =
        isInsideSelection && selection
          ? selection
          : ensureCellSelection(contextTarget.rowId, contextTarget.columnId);

      return [
        {
          id: "insert-row-above",
          label: t("Insert row above"),
          onSelect: () => onInsertRow(contextTarget.rowId!, "before"),
          disabled: readOnly,
        },
        {
          id: "insert-row-below",
          label: t("Insert row below"),
          onSelect: () => onInsertRow(contextTarget.rowId!, "after"),
          disabled: readOnly,
        },
        {
          id: "insert-column-left",
          label: t("Insert column left"),
          onSelect: () => onInsertColumn(contextTarget.columnId!, "before"),
          disabled: readOnly,
          separatorBefore: true,
        },
        {
          id: "insert-column-right",
          label: t("Insert column right"),
          onSelect: () => onInsertColumn(contextTarget.columnId!, "after"),
          disabled: readOnly,
        },
        {
          id: "delete-row",
          label: t("Delete row"),
          onSelect: () =>
            onDeleteRows(
              selectedRows.includes(contextTarget.rowId!)
                ? selectedRows
                : [contextTarget.rowId!]
            ),
          disabled: readOnly,
          dangerous: true,
          separatorBefore: true,
        },
        {
          id: "delete-column",
          label: t("Delete column"),
          onSelect: () =>
            onDeleteColumns(
              selectedColumns.includes(contextTarget.columnId!)
                ? selectedColumns
                : [contextTarget.columnId!]
            ),
          disabled: readOnly,
          dangerous: true,
        },
        {
          id: "clear-selection",
          label: t("Clear"),
          onSelect: () => onClearSelection(activeSelection),
          disabled: readOnly,
          separatorBefore: true,
        },
        {
          id: "copy-selection",
          label: t("Copy"),
          onSelect: () => {
            void copySelectionToClipboard(activeSelection);
          },
        },
        {
          id: "paste-selection",
          label: t("Paste"),
          onSelect: async () => {
            if (readOnly) {
              return;
            }
            try {
              const text = await navigator.clipboard.readText();
              if (handlePasteText(text, activeSelection)) {
                clearCopiedSelection();
              }
            } catch (error) {
              Logger.warn("Unable to read clipboard for paste", error);
            }
          },
          disabled: readOnly,
        },
      ];
    }

    return [];
  }, [
    clearCopiedSelection,
    columnIndexById,
    copySelectionToClipboard,
    ensureCellSelection,
    getSelectedColumnIds,
    getSelectedRowIds,
    handlePasteText,
    onClearSelection,
    onDeleteColumns,
    onDeleteRows,
    onInsertColumn,
    onInsertRow,
    readOnly,
    rowIndexById,
    expandedSelectionBounds,
    selection,
    t,
    contextTarget,
  ]);

  return (
    <TableContextMenu ariaLabel={t("Table options")} items={contextMenuItems}>
      <GridViewport
        ref={parentRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        onPaste={handleGridPaste}
        onContextMenu={(event) => {
          if (!isDraggingRef.current) {
            return;
          }

          event.preventDefault();
          endDragSelection(true);
        }}
      >
        <GridCanvas style={{ width: totalWidth, height: totalHeight }}>
          <Corner />
          {virtualColumns.map((virtualColumn) => {
            const column = columns[virtualColumn.index];
            if (!column) {
              return null;
            }

            return (
              <ColumnHeader
                key={column.id}
                $selected={
                  selection?.mode === "column" &&
                  selectionBounds !== null &&
                  virtualColumn.index >= selectionBounds.startColumnIndex &&
                  virtualColumn.index <= selectionBounds.endColumnIndex
                }
                style={{
                  left: ROW_LABEL_WIDTH + virtualColumn.start,
                  width: virtualColumn.size,
                  height: HEADER_HEIGHT,
                }}
                title={column.name}
                onClick={(event) => {
                  handleColumnHeaderClick(column.id, event.shiftKey);
                  focusGridViewport();
                }}
                onContextMenu={() => {
                  if (isDraggingRef.current) {
                    endDragSelection(true);
                    return;
                  }
                  handleColumnHeaderClick(column.id, false);
                  setContextTarget({
                    kind: "column",
                    columnId: column.id,
                  });
                }}
              >
                {column.name}
              </ColumnHeader>
            );
          })}

          {virtualRows.map((virtualRow) => {
            const row = rows[virtualRow.index];
            if (!row) {
              return null;
            }

            return (
              <RowHeader
                key={row.id}
                $selected={
                  selection?.mode === "row" &&
                  selectionBounds !== null &&
                  virtualRow.index >= selectionBounds.startRowIndex &&
                  virtualRow.index <= selectionBounds.endRowIndex
                }
                style={{
                  top: HEADER_HEIGHT + virtualRow.start,
                  width: ROW_LABEL_WIDTH,
                  height: virtualRow.size,
                }}
                onClick={(event) => {
                  handleRowHeaderClick(row.id, event.shiftKey);
                  focusGridViewport();
                }}
                onContextMenu={() => {
                  if (isDraggingRef.current) {
                    endDragSelection(true);
                    return;
                  }
                  handleRowHeaderClick(row.id, false);
                  setContextTarget({
                    kind: "row",
                    rowId: row.id,
                  });
                }}
              >
                {virtualRow.index + 1}
              </RowHeader>
            );
          })}

          {virtualRows.map((virtualRow) => {
            const row = rows[virtualRow.index];
            if (!row) {
              return null;
            }

            return virtualColumns.map((virtualColumn) => {
              const column = columns[virtualColumn.index];
              if (!column) {
                return null;
              }

              const cellKey = createTableCellKey(row.id, column.id);
              const anchorCellKey = snapshot.mergeRefs[cellKey] ?? cellKey;

              if (snapshot.mergeRefs[cellKey]) {
                return null;
              }

              const [anchorRowId, anchorColumnId] = anchorCellKey.split(":");
              if (!anchorRowId || !anchorColumnId) {
                return null;
              }

              const cell = snapshot.cells[anchorCellKey];
              const isEditing = editingCellKey === anchorCellKey;
              const merge = snapshot.merges[anchorCellKey];
              const rowSpan = merge?.rowSpan ?? 1;
              const colSpan = merge?.colSpan ?? 1;
              const endRowIndex = Math.min(rows.length, virtualRow.index + rowSpan);
              const endColumnIndex = Math.min(
                columns.length,
                virtualColumn.index + colSpan
              );
              const cellStyle = getEffectiveCellStyle(snapshot, anchorCellKey);

              return (
                <TableCellElement
                  key={anchorCellKey}
                  style={{
                    top: HEADER_HEIGHT + virtualRow.start,
                    left: ROW_LABEL_WIDTH + virtualColumn.start,
                    width:
                      columnOffsets[endColumnIndex] - columnOffsets[virtualColumn.index],
                    height: rowOffsets[endRowIndex] - rowOffsets[virtualRow.index],
                    textAlign: cellStyle.hAlign,
                    fontWeight: cellStyle.bold ? 600 : 400,
                    fontStyle: cellStyle.italic ? "italic" : "normal",
                    color: cellStyle.textColor ?? undefined,
                    background: cellStyle.backgroundColor ?? undefined,
                    zIndex: merge ? 2 : 1,
                  }}
                  role="gridcell"
                  onClick={(event) => {
                    handleCellClick(anchorRowId, anchorColumnId, event.shiftKey);
                    focusGridViewport();
                  }}
                  onPointerDown={(event) =>
                    handleCellPointerDown(event, anchorRowId, anchorColumnId)
                  }
                  onContextMenu={() => {
                    if (isDraggingRef.current) {
                      endDragSelection(true);
                      return;
                    }
                    if (
                      !isCellInBounds(
                        virtualRow.index,
                        virtualColumn.index,
                        expandedSelectionBounds
                      )
                    ) {
                      updateSelection(
                        ensureCellSelection(anchorRowId, anchorColumnId)
                      );
                    }
                    setContextTarget({
                      kind: "cell",
                      rowId: anchorRowId,
                      columnId: anchorColumnId,
                    });
                    focusGridViewport();
                  }}
                  onDoubleClick={() => {
                    if (readOnly) {
                      return;
                    }
                    handleStartEdit(anchorRowId, anchorColumnId, cell?.value ?? "");
                  }}
                >
                  {isEditing ? (
                    <CellInput
                      autoFocus
                      value={draftValue}
                      onClick={(event) => event.stopPropagation()}
                      onMouseDown={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        setDraftValue(event.target.value);
                        draftValueRef.current = event.target.value;
                      }}
                      onBlur={(event) =>
                        handleCommit(
                          anchorRowId,
                          anchorColumnId,
                          event.currentTarget.value
                        )
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          handleCommit(
                            anchorRowId,
                            anchorColumnId,
                            event.currentTarget.value
                          );
                        }

                        if (event.key === "Escape") {
                          event.preventDefault();
                          handleCancelEdit();
                        }
                      }}
                    />
                  ) : (
                    <CellValue>{cell?.value ?? ""}</CellValue>
                  )}
                </TableCellElement>
              );
            });
          })}
          {!!localSelectionOverlay && !hideLocalSelectionOverlay && (
            <LocalSelectionOverlay
              style={{
                top: localSelectionOverlay.top,
                left: localSelectionOverlay.left,
                width: localSelectionOverlay.width,
                height: localSelectionOverlay.height,
              }}
            />
          )}
          {!!copiedSelectionOverlay && (
            <CopiedSelectionOverlay
              style={{
                top: copiedSelectionOverlay.top,
                left: copiedSelectionOverlay.left,
                width: copiedSelectionOverlay.width,
                height: copiedSelectionOverlay.height,
              }}
            />
          )}
          {remoteSelectionOverlays.map((overlay) => (
            <RemoteSelectionOverlay
              key={overlay.key}
              $color={overlay.color}
              style={{
                top: overlay.top,
                left: overlay.left,
                width: overlay.width,
                height: overlay.height,
              }}
            >
              <PresenceLabel $color={overlay.color}>{overlay.label}</PresenceLabel>
            </RemoteSelectionOverlay>
          ))}
        </GridCanvas>
      </GridViewport>
    </TableContextMenu>
  );
}

/**
 * Dedicated table scene for table-kind documents.
 *
 * @param props Route props.
 * @returns React element.
 */
function TableScene(props: Props) {
  const { t } = useTranslation();
  const params = useParams<Params>();
  const documentSlug = props.match?.params.documentSlug ?? params.documentSlug;
  const { documents, auth, policies, shares, ui, views } = useStores();
  const currentUser = useCurrentUser({ rejectOnEmpty: false });
  const [loading, setLoading] = useState(true);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [resolvedDocumentKind, setResolvedDocumentKind] =
    useState<DocumentKind | null>(props.document?.kind ?? null);
  const [snapshot, setSnapshot] = useState<TableSnapshot>(
    createEmptySnapshot()
  );
  const snapshotRef = useRef(snapshot);
  const collaborationProviderRef = useRef<HocuspocusProvider | null>(null);
  const localSelectionRef = useRef<TableRangeSelection | null>(null);
  const selectionSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const selectionSyncLastAtRef = useRef(0);
  const pendingSelectionSyncRef = useRef<TableRangeSelection | null>(null);
  const retryCount = useRef(0);
  const [documentId, setDocumentId] = useState<string | null>(
    props.document?.id ?? null
  );
  const [localSelection, setLocalSelection] =
    useState<TableRangeSelection | null>(null);
  const [isSelectionDragging, setIsSelectionDragging] = useState(false);
  const [formatPainterSource, setFormatPainterSource] = useState<{
    cellKey: string;
    armedSelection: TableRangeSelection;
  } | null>(null);
  const [remoteSelections, setRemoteSelections] = useState<
    TablePresenceSelection[]
  >([]);
  const [ydoc] = useState(() => new Y.Doc());

  const document =
    props.document ?? (documentId ? documents.get(documentId) : undefined);
  const canUpdate =
    !props.forceReadOnly && document
      ? policies.abilities(document.id).update
      : false;
  const currentUserId = currentUser?.id;
  const currentUserName = currentUser?.name;
  const currentUserColor = currentUser?.color;
  const collaborationToken = auth.collaborationToken;
  const canStartCollaboration = useMemo(
    () =>
      !loading &&
      !props.forceReadOnly &&
      !!documentId &&
      resolvedDocumentKind === DocumentKind.Table,
    [documentId, loading, props.forceReadOnly, resolvedDocumentKind]
  );
  const activeDocumentId = document?.id;
  const activeDocumentKind = document?.kind;
  const canListViews = activeDocumentId
    ? policies.abilities(activeDocumentId).listViews
    : false;

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    setFormatPainterSource(null);
  }, [documentId]);

  useEffect(() => {
    localSelectionRef.current = localSelection;
  }, [localSelection]);

  useEffect(() => {
    if (!document) {
      return;
    }

    ui.setActiveDocument(document);

    return () => {
      ui.clearActiveDocument();
    };
  }, [document?.id, document, ui]);

  useEffect(() => {
    if (
      props.forceReadOnly ||
      !activeDocumentId ||
      activeDocumentKind !== DocumentKind.Table
    ) {
      return;
    }

    shares.fetchOne({ documentId: activeDocumentId }).catch((err) => {
      if (err instanceof NotFoundError) {
        return;
      }

      Logger.error("Failed to fetch table share state", err, {
        documentId: activeDocumentId,
      });
    });
  }, [activeDocumentId, activeDocumentKind, props.forceReadOnly, shares]);

  useEffect(() => {
    if (
      !activeDocumentId ||
      activeDocumentKind !== DocumentKind.Table ||
      document?.isDeleted ||
      !canListViews
    ) {
      return;
    }

    views
      .fetchPage({
        documentId: activeDocumentId,
      })
      .catch((err) => {
        Logger.error("Failed to fetch table views", err, {
          documentId: activeDocumentId,
        });
      });
  }, [
    activeDocumentId,
    activeDocumentKind,
    canListViews,
    document?.isDeleted,
    views,
  ]);

  useEffect(() => {
    if (props.document) {
      setDocumentId(props.document.id);
      setSnapshot(normalizeTableSnapshot(props.document.tableData));
      setResolvedDocumentKind(props.document.kind);
      setHasLoadError(false);
      setLoading(false);
      return;
    }

    if (!documentSlug) {
      setHasLoadError(true);
      setLoading(false);
      return;
    }

    let isMounted = true;

    async function load() {
      setLoading(true);
      setHasLoadError(false);
      setDocumentId(null);
      setResolvedDocumentKind(null);

      try {
        const loadedDocument = await documents.fetch(documentSlug, {
          prefetch: true,
          force: true,
        });

        if (!isMounted) {
          return;
        }

        setDocumentId(loadedDocument.id);
        setResolvedDocumentKind(loadedDocument.kind);
        setSnapshot(normalizeTableSnapshot(loadedDocument.tableData));

        try {
          const response = await client.post("/tables.info", {
            documentId: loadedDocument.id,
          });
          if (!isMounted) {
            return;
          }

          const nextSnapshot = normalizeTableSnapshot(
            response?.data?.snapshot ?? loadedDocument.tableData
          );
          setResolvedDocumentKind(DocumentKind.Table);
          setSnapshot(nextSnapshot);
        } catch (_error) {
          if (!isMounted) {
            return;
          }

          if (loadedDocument.kind !== DocumentKind.Table) {
            setResolvedDocumentKind(loadedDocument.kind);
          }
        }
      } catch (_error) {
        if (!isMounted) {
          return;
        }

        setDocumentId(null);
        setResolvedDocumentKind(null);
        setHasLoadError(true);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      isMounted = false;
    };
  }, [documentSlug, documents, props.document]);

  useLayoutEffect(() => {
    if (!canStartCollaboration) {
      return;
    }

    if (!collaborationToken) {
      return;
    }

    const name = `document.${documentId}`;
    const tableMap = ydoc.getMap(TABLE_YJS_ROOT_KEY);

    // Reset in-memory collaborative state before attaching providers to avoid
    // leaking cells between different table documents when routes switch.
    ydoc.transact(() => {
      tableMap.clear();
      writeTableSnapshotToYDoc(ydoc, snapshotRef.current);
    });

    const localProvider = new IndexeddbPersistence(name, ydoc);
    const collaborationProvider = new HocuspocusProvider({
      parameters: {
        editorVersion: EDITOR_VERSION,
      },
      url: `${env.COLLABORATION_URL}/collaboration`,
      name,
      document: ydoc,
      token: collaborationToken,
      delay: 1000,
      factor: 1.5,
      maxAttempts: 20,
      minDelay: 500,
      maxDelay: 10000,
      jitter: true,
    });
    collaborationProviderRef.current = collaborationProvider;

    const updateSnapshot = () => {
      setSnapshot(readTableSnapshotFromYDoc(ydoc));
    };

    const updateRemoteSelections = () => {
      const nextSelections: TablePresenceSelection[] = [];
      const clientId = collaborationProvider.awareness.clientID;

      collaborationProvider.awareness.getStates().forEach((state, stateId) => {
        if (
          stateId === clientId ||
          typeof state !== "object" ||
          state === null
        ) {
          return;
        }

        const awarenessState = state as { user?: unknown; selection?: unknown };
        if (!isTablePresenceUser(awarenessState.user)) {
          return;
        }

        let parsedSelection: TableRangeSelection | null = null;
        if (isTableRangeSelection(awarenessState.selection)) {
          parsedSelection = awarenessState.selection;
        } else if (isTableLegacyCellSelection(awarenessState.selection)) {
          parsedSelection = {
            anchorRowId: awarenessState.selection.rowId,
            anchorColumnId: awarenessState.selection.columnId,
            focusRowId: awarenessState.selection.rowId,
            focusColumnId: awarenessState.selection.columnId,
            mode: "cell",
          };
        }

        if (!parsedSelection) {
          return;
        }

        nextSelections.push({
          userId: awarenessState.user.id,
          name: awarenessState.user.name,
          color: awarenessState.user.color,
          selection: parsedSelection,
        });
      });

      setRemoteSelections(nextSelections);
    };

    tableMap.observeDeep(updateSnapshot);
    localProvider.on("synced", updateSnapshot);
    collaborationProvider.on("synced", () => {
      if (tableMap.size === 0) {
        ydoc.transact(() => {
          writeTableSnapshotToYDoc(ydoc, snapshotRef.current);
        });
      } else {
        updateSnapshot();
      }

      retryCount.current = 0;

      if (currentUserId && currentUserName && currentUserColor) {
        collaborationProvider.setAwarenessField("user", {
          id: currentUserId,
          name: currentUserName,
          color: currentUserColor,
        });
      }

      collaborationProvider.setAwarenessField(
        "selection",
        localSelectionRef.current
      );
      updateRemoteSelections();
    });
    collaborationProvider.on("awarenessChange", updateRemoteSelections);

    collaborationProvider.on("authenticationFailed", () => {
      collaborationProvider.shouldConnect = false;
      retryCount.current += 1;

      void sleep(Math.max(retryCount.current * 1000 - 1000, 0))
        .then(() => auth.fetchAuth())
        .then(() => {
          const refreshedToken = auth.collaborationToken;
          if (!refreshedToken) {
            return;
          }

          collaborationProvider.setConfiguration({
            token: refreshedToken,
          });
          collaborationProvider.connect();
          collaborationProvider.shouldConnect = true;
        })
        .catch(() => {
          // Keep disconnected until a future mount with a valid session.
        });
    });

    collaborationProvider.on("close", (ev: CollaborationCloseEvent) => {
      if ("code" in ev.event && ev.event.code === EditorUpdateError.code) {
        collaborationProvider.shouldConnect = false;
      }
    });

    return () => {
      tableMap.unobserveDeep(updateSnapshot);
      collaborationProvider.off("awarenessChange", updateRemoteSelections);
      collaborationProvider.destroy();
      collaborationProviderRef.current = null;
      void localProvider.destroy();
      ydoc.transact(() => {
        tableMap.clear();
      });
      setRemoteSelections([]);
    };
  }, [
    auth,
    canStartCollaboration,
    collaborationToken,
    currentUserColor,
    currentUserId,
    currentUserName,
    documentId,
    ydoc,
  ]);

  useEffect(() => {
    const provider = collaborationProviderRef.current;
    if (!provider) {
      return;
    }

    if (currentUserId && currentUserName && currentUserColor) {
      provider.setAwarenessField("user", {
        id: currentUserId,
        name: currentUserName,
        color: currentUserColor,
      });
    }

    if (!isSelectionDragging) {
      if (selectionSyncTimeoutRef.current) {
        clearTimeout(selectionSyncTimeoutRef.current);
        selectionSyncTimeoutRef.current = null;
      }

      pendingSelectionSyncRef.current = null;
      provider.setAwarenessField("selection", localSelection);
      selectionSyncLastAtRef.current = Date.now();
      return;
    }

    pendingSelectionSyncRef.current = localSelection;
    const now = Date.now();
    const elapsed = now - selectionSyncLastAtRef.current;
    if (elapsed >= AWARENESS_THROTTLE_MS) {
      provider.setAwarenessField("selection", localSelection);
      selectionSyncLastAtRef.current = now;
      pendingSelectionSyncRef.current = null;
      return;
    }

    if (selectionSyncTimeoutRef.current) {
      return;
    }

    const delay = AWARENESS_THROTTLE_MS - elapsed;
    selectionSyncTimeoutRef.current = setTimeout(() => {
      const latestProvider = collaborationProviderRef.current;
      if (!latestProvider) {
        selectionSyncTimeoutRef.current = null;
        return;
      }

      latestProvider.setAwarenessField(
        "selection",
        pendingSelectionSyncRef.current
      );
      selectionSyncLastAtRef.current = Date.now();
      pendingSelectionSyncRef.current = null;
      selectionSyncTimeoutRef.current = null;
    }, delay);
  }, [
    currentUserColor,
    currentUserId,
    currentUserName,
    isSelectionDragging,
    localSelection,
  ]);

  useEffect(
    () => () => {
      if (selectionSyncTimeoutRef.current) {
        clearTimeout(selectionSyncTimeoutRef.current);
        selectionSyncTimeoutRef.current = null;
      }
    },
    []
  );

  const ensureYDocTableInitialized = useCallback(() => {
    const tableMap = ydoc.getMap(TABLE_YJS_ROOT_KEY);
    if (tableMap.size === 0) {
      writeTableSnapshotToYDoc(ydoc, snapshotRef.current);
    }
  }, [ydoc]);

  const applySnapshotMutation = useCallback(
    (mutate: (nextSnapshot: TableSnapshot) => void) => {
      if (!canUpdate) {
        return;
      }

      ydoc.transact(() => {
        ensureYDocTableInitialized();
        applyTableSnapshotOperationInYDoc(ydoc, mutate);
      });
    },
    [canUpdate, ensureYDocTableInitialized, ydoc]
  );

  const ensureSnapshotCapacity = useCallback(
    (
      nextSnapshot: TableSnapshot,
      targetRowIndex: number,
      targetColumnIndex: number
    ) => {
      if (targetRowIndex >= nextSnapshot.rows.length) {
        nextSnapshot.rows.push(
          ...createAdditionalRows(
            nextSnapshot.rows,
            targetRowIndex - nextSnapshot.rows.length + 1
          )
        );
      }

      if (targetColumnIndex >= nextSnapshot.columns.length) {
        nextSnapshot.columns.push(
          ...createAdditionalColumns(
            nextSnapshot.columns,
            targetColumnIndex - nextSnapshot.columns.length + 1
          )
        );
      }
    },
    []
  );

  const handleChangeCell = useCallback(
    (rowId: string, columnId: string, value: string) => {
      if (!canUpdate) {
        return;
      }

      const currentSnapshot = snapshotRef.current;
      const rowIndex = currentSnapshot.rows.findIndex((row) => row.id === rowId);
      const columnIndex = currentSnapshot.columns.findIndex(
        (column) => column.id === columnId
      );

      if (rowIndex === -1 || columnIndex === -1) {
        return;
      }

      const shouldExtendRows = rowIndex >= currentSnapshot.rows.length - 2;
      const shouldExtendColumns = columnIndex >= currentSnapshot.columns.length - 2;
      const cellType = Number.isFinite(Number(value)) ? "number" : "text";

      ydoc.transact(() => {
        ensureYDocTableInitialized();

        if (!shouldExtendRows && !shouldExtendColumns) {
          setTableCellInYDoc(ydoc, rowId, columnId, value, cellType);
          return;
        }

        applyTableSnapshotOperationInYDoc(ydoc, (nextSnapshot) => {
          const cellKey = createTableCellKey(rowId, columnId);
          if (!value.trim()) {
            delete nextSnapshot.cells[cellKey];
          } else {
            nextSnapshot.cells[cellKey] = {
              value,
              type: cellType,
            };
          }

          if (shouldExtendRows) {
            nextSnapshot.rows.push(
              ...createAdditionalRows(nextSnapshot.rows, ROW_EXTENSION_SIZE)
            );
          }

          if (shouldExtendColumns) {
            nextSnapshot.columns.push(
              ...createAdditionalColumns(
                nextSnapshot.columns,
                COLUMN_EXTENSION_SIZE
              )
            );
          }
        });
      });
    },
    [canUpdate, ensureYDocTableInitialized, ydoc]
  );

  const handleInsertRow = useCallback(
    (rowId: string, position: "before" | "after") => {
      applySnapshotMutation((nextSnapshot) => {
        splitMergesTouchingRowsOrColumns(nextSnapshot, new Set([rowId]));
        const index = nextSnapshot.rows.findIndex((row) => row.id === rowId);
        if (index === -1) {
          return;
        }

        const insertAt = position === "before" ? index : index + 1;
        nextSnapshot.rows.splice(insertAt, 0, {
          id: createNextRowId(nextSnapshot.rows),
          height: 36,
        });
      });
    },
    [applySnapshotMutation]
  );

  const handleDeleteRows = useCallback(
    (rowIds: string[]) => {
      applySnapshotMutation((nextSnapshot) => {
        const rowIdSet = new Set(rowIds);
        splitMergesTouchingRowsOrColumns(nextSnapshot, rowIdSet);
        const remainingRows = nextSnapshot.rows.filter(
          (row) => !rowIdSet.has(row.id)
        );

        if (remainingRows.length === 0) {
          return;
        }

        nextSnapshot.rows = remainingRows;
        Object.keys(nextSnapshot.cells).forEach((cellKey) => {
          const rowId = cellKey.split(":")[0];
          if (rowIdSet.has(rowId)) {
            delete nextSnapshot.cells[cellKey];
          }
        });
        Object.keys(nextSnapshot.cellStyles).forEach((cellKey) => {
          const rowId = cellKey.split(":")[0];
          if (rowIdSet.has(rowId)) {
            delete nextSnapshot.cellStyles[cellKey];
          }
        });
        pruneUnusedStyles(nextSnapshot);
      });
    },
    [applySnapshotMutation]
  );

  const handleInsertColumn = useCallback(
    (columnId: string, position: "before" | "after") => {
      applySnapshotMutation((nextSnapshot) => {
        splitMergesTouchingRowsOrColumns(nextSnapshot, undefined, new Set([columnId]));
        const index = nextSnapshot.columns.findIndex(
          (column) => column.id === columnId
        );
        if (index === -1) {
          return;
        }

        const insertAt = position === "before" ? index : index + 1;
        nextSnapshot.columns.splice(
          insertAt,
          0,
          createNextColumn(nextSnapshot.columns)
        );
      });
    },
    [applySnapshotMutation]
  );

  const handleDeleteColumns = useCallback(
    (columnIds: string[]) => {
      applySnapshotMutation((nextSnapshot) => {
        const columnIdSet = new Set(columnIds);
        splitMergesTouchingRowsOrColumns(nextSnapshot, undefined, columnIdSet);
        const remainingColumns = nextSnapshot.columns.filter(
          (column) => !columnIdSet.has(column.id)
        );
        if (remainingColumns.length === 0) {
          return;
        }

        nextSnapshot.columns = remainingColumns;
        Object.keys(nextSnapshot.cells).forEach((cellKey) => {
          const columnId = cellKey.split(":")[1];
          if (columnIdSet.has(columnId)) {
            delete nextSnapshot.cells[cellKey];
          }
        });
        Object.keys(nextSnapshot.cellStyles).forEach((cellKey) => {
          const columnId = cellKey.split(":")[1];
          if (columnIdSet.has(columnId)) {
            delete nextSnapshot.cellStyles[cellKey];
          }
        });
        pruneUnusedStyles(nextSnapshot);
      });
    },
    [applySnapshotMutation]
  );

  const handleClearSelection = useCallback(
    (selection: TableRangeSelection) => {
      if (!canUpdate) {
        return;
      }

      const currentSnapshot = snapshotRef.current;
      const rowIndexById = currentSnapshot.rows.reduce(
        (memo, row, index) => {
          memo[row.id] = index;
          return memo;
        },
        {} as Record<string, number>
      );
      const columnIndexById = currentSnapshot.columns.reduce(
        (memo, column, index) => {
          memo[column.id] = index;
          return memo;
        },
        {} as Record<string, number>
      );
      const bounds = getSelectionBounds(
        selection,
        rowIndexById,
        columnIndexById,
        currentSnapshot.rows.length,
        currentSnapshot.columns.length
      );
      if (!bounds) {
        return;
      }

      const anchorCellKeys = getAnchorCellKeysInBounds(currentSnapshot, bounds);
      if (anchorCellKeys.length === 0) {
        return;
      }

      ydoc.transact(() => {
        ensureYDocTableInitialized();
        anchorCellKeys.forEach((cellKey) => {
          const [rowId, columnId] = cellKey.split(":");
          if (!rowId || !columnId) {
            return;
          }
          const type = currentSnapshot.cells[cellKey]?.type ?? "text";
          setTableCellInYDoc(ydoc, rowId, columnId, "", type);
        });
      });
    },
    [canUpdate, ensureYDocTableInitialized, ydoc]
  );

  const handlePasteSelection = useCallback(
    (selection: TableRangeSelection, values: string[][]) => {
      applySnapshotMutation((nextSnapshot) => {
        const startRowIndex = nextSnapshot.rows.findIndex(
          (row) => row.id === selection.focusRowId
        );
        const startColumnIndex = nextSnapshot.columns.findIndex(
          (column) => column.id === selection.focusColumnId
        );
        if (startRowIndex === -1 || startColumnIndex === -1) {
          return;
        }

        ensureSnapshotCapacity(
          nextSnapshot,
          startRowIndex + values.length - 1,
          startColumnIndex + Math.max(...values.map((row) => row.length), 1) - 1
        );

        values.forEach((valueRow, rowOffset) => {
          valueRow.forEach((cellValue, columnOffset) => {
            const row = nextSnapshot.rows[startRowIndex + rowOffset];
            const column =
              nextSnapshot.columns[startColumnIndex + columnOffset];
            if (!row || !column) {
              return;
            }

            const key = resolveCellAnchorKey(nextSnapshot, row.id, column.id);

            const trimmed = cellValue ?? "";
            if (!trimmed.trim()) {
              delete nextSnapshot.cells[key];
              return;
            }

            nextSnapshot.cells[key] = {
              value: trimmed,
              type: Number.isFinite(Number(trimmed)) ? "number" : "text",
            };
          });
        });
      });
    },
    [applySnapshotMutation, ensureSnapshotCapacity]
  );

  const tableRowIndexById = useMemo(
    () =>
      snapshot.rows.reduce(
        (memo, row, index) => {
          memo[row.id] = index;
          return memo;
        },
        {} as Record<string, number>
      ),
    [snapshot.rows]
  );
  const tableColumnIndexById = useMemo(
    () =>
      snapshot.columns.reduce(
        (memo, column, index) => {
          memo[column.id] = index;
          return memo;
        },
        {} as Record<string, number>
      ),
    [snapshot.columns]
  );
  const toolbarSelectionBounds = useMemo(
    () =>
      localSelection
        ? getSelectionBounds(
            localSelection,
            tableRowIndexById,
            tableColumnIndexById,
            snapshot.rows.length,
            snapshot.columns.length
          )
        : null,
    [
      localSelection,
      snapshot.columns.length,
      snapshot.rows.length,
      tableColumnIndexById,
      tableRowIndexById,
    ]
  );
  const selectedAnchorCellKeys = useMemo(
    () =>
      toolbarSelectionBounds
        ? getAnchorCellKeysInBounds(snapshot, toolbarSelectionBounds)
        : [],
    [snapshot, toolbarSelectionBounds]
  );
  const selectedStyles = useMemo(
    () =>
      selectedAnchorCellKeys.map((cellKey) =>
        getEffectiveCellStyle(snapshot, cellKey)
      ),
    [selectedAnchorCellKeys, snapshot]
  );
  const selectedAlign = useMemo(() => {
    if (!selectedStyles.length) {
      return null;
    }

    const align = selectedStyles[0].hAlign;
    return selectedStyles.every((style) => style.hAlign === align)
      ? align
      : null;
  }, [selectedStyles]);
  const boldActive = useMemo(
    () =>
      selectedStyles.length > 0 &&
      selectedStyles.every((style) => !!style.bold),
    [selectedStyles]
  );
  const italicActive = useMemo(
    () =>
      selectedStyles.length > 0 &&
      selectedStyles.every((style) => !!style.italic),
    [selectedStyles]
  );
  const selectedTextColor = useMemo(() => {
    if (!selectedStyles.length) {
      return undefined;
    }
    const value = selectedStyles[0].textColor ?? "";
    return selectedStyles.every((style) => (style.textColor ?? "") === value)
      ? value || undefined
      : undefined;
  }, [selectedStyles]);
  const selectedBackgroundColor = useMemo(() => {
    if (!selectedStyles.length) {
      return undefined;
    }
    const value = selectedStyles[0].backgroundColor ?? "";
    return selectedStyles.every(
      (style) => (style.backgroundColor ?? "") === value
    )
      ? value || undefined
      : undefined;
  }, [selectedStyles]);
  const focusAnchorCellKey = useMemo(() => {
    if (!localSelection) {
      return null;
    }

    return resolveCellAnchorKey(
      snapshot,
      localSelection.focusRowId,
      localSelection.focusColumnId
    );
  }, [localSelection, snapshot]);
  const canMergeSelection = useMemo(
    () =>
      !!toolbarSelectionBounds &&
      (toolbarSelectionBounds.endRowIndex > toolbarSelectionBounds.startRowIndex ||
        toolbarSelectionBounds.endColumnIndex >
          toolbarSelectionBounds.startColumnIndex),
    [toolbarSelectionBounds]
  );
  const canSplitSelection = useMemo(
    () =>
      selectedAnchorCellKeys.some(
        (cellKey) => !!snapshot.merges[cellKey] || !!snapshot.mergeRefs[cellKey]
      ),
    [selectedAnchorCellKeys, snapshot.mergeRefs, snapshot.merges]
  );

  const handleApplyStylePatch = useCallback(
    (patch: TableStylePatch) => {
      if (!selectedAnchorCellKeys.length) {
        return;
      }

      applySnapshotMutation((nextSnapshot) => {
        applyStylePatchToCells(nextSnapshot, selectedAnchorCellKeys, patch);
      });
    },
    [applySnapshotMutation, selectedAnchorCellKeys]
  );

  const handleSetAlign = useCallback(
    (hAlign: TableHorizontalAlign) => {
      handleApplyStylePatch({ hAlign });
    },
    [handleApplyStylePatch]
  );

  const handleToggleBoldStyle = useCallback(() => {
    handleApplyStylePatch({
      bold: !boldActive,
    });
  }, [boldActive, handleApplyStylePatch]);

  const handleToggleItalicStyle = useCallback(() => {
    handleApplyStylePatch({
      italic: !italicActive,
    });
  }, [handleApplyStylePatch, italicActive]);

  const handleSetTextColor = useCallback(
    (color: string) => {
      handleApplyStylePatch({
        textColor: color,
      });
    },
    [handleApplyStylePatch]
  );

  const handleSetBackgroundColor = useCallback(
    (color: string) => {
      handleApplyStylePatch({
        backgroundColor: color,
      });
    },
    [handleApplyStylePatch]
  );

  const handleMergeSelection = useCallback(() => {
    if (!toolbarSelectionBounds) {
      return;
    }

    let merged = false;
    applySnapshotMutation((nextSnapshot) => {
      merged = mergeCellsInBounds(nextSnapshot, toolbarSelectionBounds);
    });
    if (!merged) {
      toast.error(
        t([
          "Unable to merge cells due to conflicting merged ranges",
          "Sorry, an error occurred.",
        ])
      );
    }
  }, [applySnapshotMutation, t, toolbarSelectionBounds]);

  const handleSplitSelection = useCallback(() => {
    if (!selectedAnchorCellKeys.length) {
      return;
    }

    applySnapshotMutation((nextSnapshot) => {
      splitMergesForCells(nextSnapshot, selectedAnchorCellKeys);
    });
  }, [applySnapshotMutation, selectedAnchorCellKeys]);

  const handleToggleFormatPainter = useCallback(() => {
    if (formatPainterSource) {
      setFormatPainterSource(null);
      return;
    }

    if (!localSelection || !focusAnchorCellKey) {
      return;
    }

    setFormatPainterSource({
      cellKey: focusAnchorCellKey,
      armedSelection: localSelection,
    });
  }, [focusAnchorCellKey, formatPainterSource, localSelection]);

  useEffect(() => {
    if (!formatPainterSource || !localSelection) {
      return;
    }
    if (isSelectionDragging) {
      return;
    }

    if (isSelectionEqual(localSelection, formatPainterSource.armedSelection)) {
      return;
    }

    if (!selectedAnchorCellKeys.length) {
      return;
    }

    applySnapshotMutation((nextSnapshot) => {
      copyStyleToCells(
        nextSnapshot,
        formatPainterSource.cellKey,
        selectedAnchorCellKeys
      );
    });
    setFormatPainterSource(null);
  }, [
    applySnapshotMutation,
    formatPainterSource,
    isSelectionDragging,
    localSelection,
    selectedAnchorCellKeys,
  ]);

  useEffect(() => {
    if (!formatPainterSource) {
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setFormatPainterSource(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [formatPainterSource]);

  if (loading) {
    return (
      <Flex column auto>
        <CenteredContent>
          <PlaceholderDocument />
        </CenteredContent>
      </Flex>
    );
  }

  if (hasLoadError || !document) {
    return <Error404 />;
  }

  if (
    resolvedDocumentKind !== null &&
    resolvedDocumentKind !== DocumentKind.Table
  ) {
    return <Error404 />;
  }

  return (
    <Container column auto>
      {!props.forceReadOnly && (
        <TableHeader document={document} forceReadOnly={props.forceReadOnly} />
      )}
      {!props.forceReadOnly && !document.isDeleted && (
        <MarkAsViewed document={document} />
      )}
      {!props.forceReadOnly && (
        <TableToolbar
          readOnly={!canUpdate}
          hasSelection={!!toolbarSelectionBounds}
          align={selectedAlign}
          boldActive={boldActive}
          italicActive={italicActive}
          textColor={selectedTextColor}
          backgroundColor={selectedBackgroundColor}
          canMerge={canMergeSelection}
          canSplit={canSplitSelection}
          formatPainterActive={!!formatPainterSource}
          onSetAlign={handleSetAlign}
          onToggleBold={handleToggleBoldStyle}
          onToggleItalic={handleToggleItalicStyle}
          onSetTextColor={handleSetTextColor}
          onSetBackgroundColor={handleSetBackgroundColor}
          onMerge={handleMergeSelection}
          onSplit={handleSplitSelection}
          onToggleFormatPainter={handleToggleFormatPainter}
        />
      )}
      <TableGrid
        key={document.id}
        snapshot={snapshot}
        readOnly={!canUpdate}
        onChangeCell={handleChangeCell}
        onSelectionChange={setLocalSelection}
        onSelectionDragChange={setIsSelectionDragging}
        onInsertRow={handleInsertRow}
        onDeleteRows={handleDeleteRows}
        onInsertColumn={handleInsertColumn}
        onDeleteColumns={handleDeleteColumns}
        onClearSelection={handleClearSelection}
        onPasteSelection={handlePasteSelection}
        remoteSelections={remoteSelections}
      />
    </Container>
  );
}

const Container = styled(Flex)`
  height: 100%;
  min-height: 0;
  padding: 0;
  gap: 0;
`;

const GridViewport = styled.div`
  position: relative;
  flex: 1;
  min-height: 0;
  height: auto;
  overflow: auto;
  user-select: none;
  touch-action: none;
  background: ${(props) => props.theme.background};
`;

const GridCanvas = styled.div`
  position: relative;
`;

const Corner = styled.div`
  position: sticky;
  left: 0;
  top: 0;
  width: ${ROW_LABEL_WIDTH}px;
  height: ${HEADER_HEIGHT}px;
  border-bottom: 1px solid ${(props) => props.theme.divider};
  border-right: 1px solid ${(props) => props.theme.divider};
  background: ${(props) => props.theme.backgroundSecondary};
  z-index: 4;
`;

const ColumnHeader = styled.div<{ $selected: boolean }>`
  position: absolute;
  top: 0;
  border-bottom: 1px solid ${(props) => props.theme.divider};
  border-right: 1px solid ${(props) => props.theme.divider};
  padding: 10px 12px;
  background: ${(props) =>
    props.$selected
      ? props.theme.backgroundTertiary
      : props.theme.backgroundSecondary};
  font-size: 13px;
  font-weight: 600;
  z-index: 3;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const RowHeader = styled.div<{ $selected: boolean }>`
  position: absolute;
  left: 0;
  border-bottom: 1px solid ${(props) => props.theme.divider};
  border-right: 1px solid ${(props) => props.theme.divider};
  background: ${(props) =>
    props.$selected
      ? props.theme.backgroundTertiary
      : props.theme.backgroundSecondary};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  z-index: 2;
`;

const TableCellElement = styled.div`
  position: absolute;
  border-bottom: 1px solid ${(props) => props.theme.divider};
  border-right: 1px solid ${(props) => props.theme.divider};
  padding: 8px 10px;
  overflow: visible;
  background: ${(props) => props.theme.background};
  z-index: 1;
`;

const LocalSelectionOverlay = styled.div`
  position: absolute;
  border: 2px solid ${(props) => props.theme.accent};
  box-sizing: border-box;
  pointer-events: none;
  z-index: 6;
`;

const marchingAnts = keyframes`
  to {
    background-position: 16px 0, -16px 100%, 0 -16px, 100% 16px;
  }
`;

const CopiedSelectionOverlay = styled.div`
  position: absolute;
  box-sizing: border-box;
  pointer-events: none;
  z-index: 7;
  background-image:
    repeating-linear-gradient(
      90deg,
      ${(props) => props.theme.accent} 0 6px,
      transparent 6px 12px
    ),
    repeating-linear-gradient(
      90deg,
      ${(props) => props.theme.accent} 0 6px,
      transparent 6px 12px
    ),
    repeating-linear-gradient(
      0deg,
      ${(props) => props.theme.accent} 0 6px,
      transparent 6px 12px
    ),
    repeating-linear-gradient(
      0deg,
      ${(props) => props.theme.accent} 0 6px,
      transparent 6px 12px
    );
  background-size: 100% 2px, 100% 2px, 2px 100%, 2px 100%;
  background-position: 0 0, 0 100%, 0 0, 100% 0;
  background-repeat: repeat-x, repeat-x, repeat-y, repeat-y;
  animation: ${marchingAnts} 900ms linear infinite;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

const RemoteSelectionOverlay = styled.div<{ $color: string }>`
  position: absolute;
  border: 1px solid ${(props) => props.$color};
  box-sizing: border-box;
  pointer-events: none;
  z-index: 5;
`;

const CellValue = styled.div`
  width: 100%;
  height: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const CellInput = styled.input`
  width: 100%;
  height: 100%;
  border: 0;
  border-radius: 0;
  padding: 0;
  background: transparent;
  color: ${(props) => props.theme.text};
  outline: none;
  box-shadow: none;
  font: inherit;
`;

const PresenceLabel = styled.div<{ $color: string }>`
  position: absolute;
  top: 0;
  left: 0;
  transform: translateY(calc(-100% - 2px));
  max-width: 140px;
  padding: 2px 8px;
  border-radius: 6px;
  background: ${(props) => props.$color};
  color: #fff;
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  z-index: 7;
`;

export default observer(TableScene);
