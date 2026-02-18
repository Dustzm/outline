import { createTableCellKey } from "@shared/collaboration/table";
import type {
  TableCellStyle,
  TableHorizontalAlign,
  TableSnapshot,
} from "@shared/types";

export interface TableSelectionBounds {
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
}

export interface TableStylePatch {
  hAlign?: TableHorizontalAlign;
  bold?: boolean;
  italic?: boolean;
  textColor?: string | null;
  backgroundColor?: string | null;
}

const DEFAULT_STYLE: TableCellStyle = {
  hAlign: "left",
};

function getStyleSignature(style: TableCellStyle): string {
  return [
    style.hAlign,
    style.bold ? "1" : "0",
    style.italic ? "1" : "0",
    style.textColor ?? "",
    style.backgroundColor ?? "",
  ].join("|");
}

function parseCellKey(cellKey: string): { rowId: string; columnId: string } | null {
  const separatorIndex = cellKey.indexOf(":");
  if (separatorIndex <= 0 || separatorIndex >= cellKey.length - 1) {
    return null;
  }

  return {
    rowId: cellKey.slice(0, separatorIndex),
    columnId: cellKey.slice(separatorIndex + 1),
  };
}

function isDefaultStyle(style: TableCellStyle): boolean {
  return (
    style.hAlign === "left" &&
    !style.bold &&
    !style.italic &&
    !style.textColor &&
    !style.backgroundColor
  );
}

/**
 * Resolve the effective style for a cell.
 *
 * @param snapshot The table snapshot.
 * @param cellKey The cell key.
 * @returns The effective cell style.
 */
export function getEffectiveCellStyle(
  snapshot: TableSnapshot,
  cellKey: string
): TableCellStyle {
  const styleId = snapshot.cellStyles[cellKey];
  const style = styleId ? snapshot.styles[styleId] : undefined;

  if (!style) {
    return DEFAULT_STYLE;
  }

  return {
    hAlign: style.hAlign,
    ...(style.bold ? { bold: true } : {}),
    ...(style.italic ? { italic: true } : {}),
    ...(style.textColor ? { textColor: style.textColor } : {}),
    ...(style.backgroundColor ? { backgroundColor: style.backgroundColor } : {}),
  };
}

/**
 * Resolve a cell key to its merge anchor key.
 *
 * @param snapshot The table snapshot.
 * @param rowId The row id.
 * @param columnId The column id.
 * @returns The anchor cell key or original key.
 */
export function resolveCellAnchorKey(
  snapshot: TableSnapshot,
  rowId: string,
  columnId: string
): string {
  const cellKey = createTableCellKey(rowId, columnId);
  return snapshot.mergeRefs[cellKey] ?? cellKey;
}

/**
 * Build anchor cell keys from bounds.
 *
 * @param snapshot The table snapshot.
 * @param bounds The normalized selection bounds.
 * @returns The unique anchor cell keys.
 */
export function getAnchorCellKeysInBounds(
  snapshot: TableSnapshot,
  bounds: TableSelectionBounds
): string[] {
  const keys = new Set<string>();

  for (let rowIndex = bounds.startRowIndex; rowIndex <= bounds.endRowIndex; rowIndex += 1) {
    const row = snapshot.rows[rowIndex];
    if (!row) {
      continue;
    }

    for (
      let columnIndex = bounds.startColumnIndex;
      columnIndex <= bounds.endColumnIndex;
      columnIndex += 1
    ) {
      const column = snapshot.columns[columnIndex];
      if (!column) {
        continue;
      }

      keys.add(resolveCellAnchorKey(snapshot, row.id, column.id));
    }
  }

  return [...keys];
}

/**
 * Prunes style dictionary entries that are no longer referenced.
 *
 * @param snapshot The table snapshot.
 */
export function pruneUnusedStyles(snapshot: TableSnapshot): void {
  const usedStyleIds = new Set(Object.values(snapshot.cellStyles));
  Object.keys(snapshot.styles).forEach((styleId) => {
    if (!usedStyleIds.has(styleId)) {
      delete snapshot.styles[styleId];
    }
  });
}

function getOrCreateStyleId(
  snapshot: TableSnapshot,
  style: TableCellStyle,
  cache: Map<string, string>
): string {
  const signature = getStyleSignature(style);
  const cachedStyleId = cache.get(signature);
  if (cachedStyleId) {
    return cachedStyleId;
  }

  const foundStyleId = Object.entries(snapshot.styles).find(
    ([, existingStyle]) => getStyleSignature(existingStyle) === signature
  )?.[0];
  if (foundStyleId) {
    cache.set(signature, foundStyleId);
    return foundStyleId;
  }

  const maxStyleIndex = Object.keys(snapshot.styles).reduce((memo, styleId) => {
    const numeric = Number(styleId.replace(/^s_/, ""));
    if (!Number.isInteger(numeric)) {
      return memo;
    }

    return numeric > memo ? numeric : memo;
  }, 0);
  const styleId = `s_${maxStyleIndex + 1}`;
  snapshot.styles[styleId] = style;
  cache.set(signature, styleId);
  return styleId;
}

function applyStylePatch(baseStyle: TableCellStyle, patch: TableStylePatch): TableCellStyle {
  return {
    hAlign: patch.hAlign ?? baseStyle.hAlign,
    ...(patch.bold === undefined ? (baseStyle.bold ? { bold: true } : {}) : patch.bold ? { bold: true } : {}),
    ...(patch.italic === undefined
      ? baseStyle.italic
        ? { italic: true }
        : {}
      : patch.italic
        ? { italic: true }
        : {}),
    ...(patch.textColor === undefined
      ? baseStyle.textColor
        ? { textColor: baseStyle.textColor }
        : {}
      : patch.textColor
        ? { textColor: patch.textColor }
        : {}),
    ...(patch.backgroundColor === undefined
      ? baseStyle.backgroundColor
        ? { backgroundColor: baseStyle.backgroundColor }
        : {}
      : patch.backgroundColor
        ? { backgroundColor: patch.backgroundColor }
        : {}),
  };
}

/**
 * Applies style patch to a set of cells.
 *
 * @param snapshot The table snapshot.
 * @param cellKeys The target cell keys.
 * @param patch The patch to apply.
 */
export function applyStylePatchToCells(
  snapshot: TableSnapshot,
  cellKeys: string[],
  patch: TableStylePatch
): void {
  if (cellKeys.length === 0) {
    return;
  }

  const styleCache = new Map<string, string>();
  for (const cellKey of cellKeys) {
    const baseStyle = getEffectiveCellStyle(snapshot, cellKey);
    const nextStyle = applyStylePatch(baseStyle, patch);

    if (isDefaultStyle(nextStyle)) {
      delete snapshot.cellStyles[cellKey];
      continue;
    }

    const styleId = getOrCreateStyleId(snapshot, nextStyle, styleCache);
    snapshot.cellStyles[cellKey] = styleId;
  }

  pruneUnusedStyles(snapshot);
}

/**
 * Copies style from source cell to target cells.
 *
 * @param snapshot The table snapshot.
 * @param sourceCellKey The source cell key.
 * @param targetCellKeys The target cell keys.
 */
export function copyStyleToCells(
  snapshot: TableSnapshot,
  sourceCellKey: string,
  targetCellKeys: string[]
): void {
  const sourceStyle = getEffectiveCellStyle(snapshot, sourceCellKey);
  applyStylePatchToCells(snapshot, targetCellKeys, {
    hAlign: sourceStyle.hAlign,
    bold: !!sourceStyle.bold,
    italic: !!sourceStyle.italic,
    textColor: sourceStyle.textColor ?? null,
    backgroundColor: sourceStyle.backgroundColor ?? null,
  });
}

/**
 * Splits one merged anchor cell.
 *
 * @param snapshot The table snapshot.
 * @param anchorCellKey The merge anchor key.
 */
export function splitMergedAnchor(snapshot: TableSnapshot, anchorCellKey: string): void {
  delete snapshot.merges[anchorCellKey];

  Object.entries(snapshot.mergeRefs).forEach(([cellKey, anchorKey]) => {
    if (anchorKey === anchorCellKey) {
      delete snapshot.mergeRefs[cellKey];
    }
  });
}

/**
 * Splits all merged cells touched by target cell keys.
 *
 * @param snapshot The table snapshot.
 * @param cellKeys The selected cell keys.
 * @returns The number of split anchors.
 */
export function splitMergesForCells(
  snapshot: TableSnapshot,
  cellKeys: string[]
): number {
  const anchorKeys = new Set<string>();

  for (const cellKey of cellKeys) {
    if (snapshot.merges[cellKey]) {
      anchorKeys.add(cellKey);
      continue;
    }

    const anchorKey = snapshot.mergeRefs[cellKey];
    if (anchorKey) {
      anchorKeys.add(anchorKey);
    }
  }

  anchorKeys.forEach((anchorCellKey) => {
    splitMergedAnchor(snapshot, anchorCellKey);
  });

  return anchorKeys.size;
}

/**
 * Merges a rectangle range and keeps value only in top-left anchor.
 *
 * @param snapshot The table snapshot.
 * @param bounds The normalized selection bounds.
 * @returns Whether merge operation succeeded.
 */
export function mergeCellsInBounds(
  snapshot: TableSnapshot,
  bounds: TableSelectionBounds
): boolean {
  const rowSpan = bounds.endRowIndex - bounds.startRowIndex + 1;
  const colSpan = bounds.endColumnIndex - bounds.startColumnIndex + 1;

  if (rowSpan <= 1 && colSpan <= 1) {
    return false;
  }

  const anchorRow = snapshot.rows[bounds.startRowIndex];
  const anchorColumn = snapshot.columns[bounds.startColumnIndex];
  if (!anchorRow || !anchorColumn) {
    return false;
  }

  const anchorCellKey = createTableCellKey(anchorRow.id, anchorColumn.id);
  splitMergedAnchor(snapshot, anchorCellKey);

  for (let rowIndex = bounds.startRowIndex; rowIndex <= bounds.endRowIndex; rowIndex += 1) {
    const row = snapshot.rows[rowIndex];
    if (!row) {
      continue;
    }

    for (
      let columnIndex = bounds.startColumnIndex;
      columnIndex <= bounds.endColumnIndex;
      columnIndex += 1
    ) {
      const column = snapshot.columns[columnIndex];
      if (!column) {
        continue;
      }

      const cellKey = createTableCellKey(row.id, column.id);
      const existingAnchor = snapshot.mergeRefs[cellKey];
      if (existingAnchor && existingAnchor !== anchorCellKey) {
        return false;
      }
      if (snapshot.merges[cellKey] && cellKey !== anchorCellKey) {
        return false;
      }
    }
  }

  for (let rowIndex = bounds.startRowIndex; rowIndex <= bounds.endRowIndex; rowIndex += 1) {
    const row = snapshot.rows[rowIndex];
    if (!row) {
      continue;
    }

    for (
      let columnIndex = bounds.startColumnIndex;
      columnIndex <= bounds.endColumnIndex;
      columnIndex += 1
    ) {
      const column = snapshot.columns[columnIndex];
      if (!column) {
        continue;
      }

      const cellKey = createTableCellKey(row.id, column.id);
      if (cellKey === anchorCellKey) {
        continue;
      }

      delete snapshot.cells[cellKey];
      delete snapshot.cellStyles[cellKey];
      snapshot.mergeRefs[cellKey] = anchorCellKey;
    }
  }

  snapshot.merges[anchorCellKey] = {
    rowSpan,
    colSpan,
  };

  pruneUnusedStyles(snapshot);
  return true;
}

/**
 * Removes merges that touch specified rows or columns.
 *
 * @param snapshot The table snapshot.
 * @param rowIds Optional touched rows.
 * @param columnIds Optional touched columns.
 */
export function splitMergesTouchingRowsOrColumns(
  snapshot: TableSnapshot,
  rowIds?: Set<string>,
  columnIds?: Set<string>
): void {
  if (!rowIds && !columnIds) {
    return;
  }

  const rowIndexById = snapshot.rows.reduce(
    (memo, row, index) => {
      memo[row.id] = index;
      return memo;
    },
    {} as Record<string, number>
  );
  const columnIndexById = snapshot.columns.reduce(
    (memo, column, index) => {
      memo[column.id] = index;
      return memo;
    },
    {} as Record<string, number>
  );
  const anchorsToSplit: string[] = [];

  Object.entries(snapshot.merges).forEach(([anchorCellKey, merge]) => {
    const parsed = parseCellKey(anchorCellKey);
    if (!parsed) {
      return;
    }

    const startRowIndex = rowIndexById[parsed.rowId];
    const startColumnIndex = columnIndexById[parsed.columnId];
    if (startRowIndex === undefined || startColumnIndex === undefined) {
      anchorsToSplit.push(anchorCellKey);
      return;
    }

    for (let rowOffset = 0; rowOffset < merge.rowSpan; rowOffset += 1) {
      const row = snapshot.rows[startRowIndex + rowOffset];
      if (!row) {
        continue;
      }
      if (rowIds?.has(row.id)) {
        anchorsToSplit.push(anchorCellKey);
        return;
      }
    }

    for (let columnOffset = 0; columnOffset < merge.colSpan; columnOffset += 1) {
      const column = snapshot.columns[startColumnIndex + columnOffset];
      if (!column) {
        continue;
      }
      if (columnIds?.has(column.id)) {
        anchorsToSplit.push(anchorCellKey);
        return;
      }
    }
  });

  anchorsToSplit.forEach((anchorCellKey) => {
    splitMergedAnchor(snapshot, anchorCellKey);
  });
}
