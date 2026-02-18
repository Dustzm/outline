import * as Y from "yjs";
import type {
  TableCell,
  TableCellMerge,
  TableCellStyle,
  TableColumn,
  TableRow,
  TableSnapshot,
} from "../types";

export const TABLE_SCHEMA_VERSION = 2;
export const TABLE_DEFAULT_ROWS = 100;
export const TABLE_DEFAULT_COLUMNS = 26;
export const TABLE_YJS_ROOT_KEY = "table";
const TABLE_YJS_ROWS_KEY = "rows";
const TABLE_YJS_COLUMNS_KEY = "columns";
const TABLE_YJS_CELLS_KEY = "cells";
const TABLE_YJS_STYLES_KEY = "styles";
const TABLE_YJS_CELL_STYLES_KEY = "cellStyles";
const TABLE_YJS_MERGES_KEY = "merges";
const TABLE_YJS_MERGE_REFS_KEY = "mergeRefs";
const TABLE_CELL_KEY_SEPARATOR = ":";

function getColumnName(index: number): string {
  let value = index;
  let columnName = "";

  while (value >= 0) {
    columnName = String.fromCharCode((value % 26) + 65) + columnName;
    value = Math.floor(value / 26) - 1;
  }

  return columnName;
}

function isTableCell(value: unknown): value is TableCell {
  return (
    typeof value === "object" &&
    value !== null &&
    "value" in value &&
    typeof value.value === "string" &&
    "type" in value &&
    (value.type === "text" || value.type === "number")
  );
}

function isTableCellStyle(value: unknown): value is TableCellStyle {
  return (
    typeof value === "object" &&
    value !== null &&
    "hAlign" in value &&
    (value.hAlign === "left" ||
      value.hAlign === "center" ||
      value.hAlign === "right") &&
    (!("bold" in value) || typeof value.bold === "boolean") &&
    (!("italic" in value) || typeof value.italic === "boolean") &&
    (!("textColor" in value) || typeof value.textColor === "string") &&
    (!("backgroundColor" in value) ||
      typeof value.backgroundColor === "string")
  );
}

function isTableCellMerge(value: unknown): value is TableCellMerge {
  return (
    typeof value === "object" &&
    value !== null &&
    "rowSpan" in value &&
    typeof value.rowSpan === "number" &&
    Number.isInteger(value.rowSpan) &&
    value.rowSpan >= 1 &&
    "colSpan" in value &&
    typeof value.colSpan === "number" &&
    Number.isInteger(value.colSpan) &&
    value.colSpan >= 1
  );
}

function isTableRow(value: unknown): value is TableRow {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "height" in value &&
    typeof value.height === "number"
  );
}

function isTableColumn(value: unknown): value is TableColumn {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "width" in value &&
    typeof value.width === "number"
  );
}

function parseJsonArray<T>(
  value: unknown,
  isItem: (item: unknown) => item is T
): T[] | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return undefined;
    }

    return parsed.filter(isItem);
  } catch (_err) {
    return undefined;
  }
}

function parseJsonValue<T>(
  value: unknown,
  isItem: (item: unknown) => item is T
): T | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  try {
    const parsed = JSON.parse(value);
    return isItem(parsed) ? parsed : undefined;
  } catch (_err) {
    return undefined;
  }
}

function getTableRootMap(ydoc: Y.Doc): Y.Map<unknown> {
  return ydoc.getMap(TABLE_YJS_ROOT_KEY);
}

function getTableStringMap(tableRootMap: Y.Map<unknown>, key: string): Y.Map<string> {
  const existingValue = tableRootMap.get(key);
  if (existingValue instanceof Y.Map) {
    return existingValue as Y.Map<string>;
  }

  const map = new Y.Map<string>();
  tableRootMap.set(key, map);
  return map;
}

function getTableCellsMap(tableRootMap: Y.Map<unknown>): Y.Map<string> {
  return getTableStringMap(tableRootMap, TABLE_YJS_CELLS_KEY);
}

function getTableStylesMap(tableRootMap: Y.Map<unknown>): Y.Map<string> {
  return getTableStringMap(tableRootMap, TABLE_YJS_STYLES_KEY);
}

function getTableCellStylesMap(tableRootMap: Y.Map<unknown>): Y.Map<string> {
  return getTableStringMap(tableRootMap, TABLE_YJS_CELL_STYLES_KEY);
}

function getTableMergesMap(tableRootMap: Y.Map<unknown>): Y.Map<string> {
  return getTableStringMap(tableRootMap, TABLE_YJS_MERGES_KEY);
}

function getTableMergeRefsMap(tableRootMap: Y.Map<unknown>): Y.Map<string> {
  return getTableStringMap(tableRootMap, TABLE_YJS_MERGE_REFS_KEY);
}

function normalizeTableCellStyle(style: TableCellStyle): TableCellStyle {
  return {
    hAlign: style.hAlign,
    ...(style.bold ? { bold: true } : {}),
    ...(style.italic ? { italic: true } : {}),
    ...(style.textColor ? { textColor: style.textColor } : {}),
    ...(style.backgroundColor ? { backgroundColor: style.backgroundColor } : {}),
  };
}

function toJsonRecord<T>(
  map: Y.Map<string>,
  parse: (value: unknown) => T | undefined
): Record<string, T> {
  const record: Record<string, T> = {};

  map.forEach((value, key) => {
    const parsed = parse(value);
    if (parsed) {
      record[key] = parsed;
    }
  });

  return record;
}

function syncStringMap(map: Y.Map<string>, record: Record<string, string>) {
  const nextKeys = new Set(Object.keys(record));

  map.forEach((_value, key) => {
    if (!nextKeys.has(key)) {
      map.delete(key);
    }
  });

  Object.entries(record).forEach(([key, value]) => {
    if (map.get(key) !== value) {
      map.set(key, value);
    }
  });
}

function syncSerializedMap<T>(
  map: Y.Map<string>,
  record: Record<string, T>,
  serialize: (value: T) => string
) {
  const serializedRecord: Record<string, string> = {};

  Object.entries(record).forEach(([key, value]) => {
    serializedRecord[key] = serialize(value);
  });

  syncStringMap(map, serializedRecord);
}

/**
 * Create a deterministic key for a single table cell.
 *
 * @param rowId The row identifier.
 * @param columnId The column identifier.
 * @returns The unique table cell key.
 */
export function createTableCellKey(rowId: string, columnId: string): string {
  return `${rowId}${TABLE_CELL_KEY_SEPARATOR}${columnId}`;
}

/**
 * Builds a default table snapshot.
 *
 * @param options Optional row and column counts for initial generation.
 * @returns A normalized table snapshot.
 */
export function createTableSnapshot(options?: {
  rows?: number;
  columns?: number;
}): TableSnapshot {
  const rowCount = Math.max(1, options?.rows ?? TABLE_DEFAULT_ROWS);
  const columnCount = Math.max(1, options?.columns ?? TABLE_DEFAULT_COLUMNS);
  const rows: TableRow[] = [];
  const columns: TableColumn[] = [];

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    rows.push({
      id: `r${rowIndex + 1}`,
      height: 36,
    });
  }

  for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
    columns.push({
      id: `c${columnIndex + 1}`,
      name: getColumnName(columnIndex),
      width: 160,
    });
  }

  return {
    schemaVersion: TABLE_SCHEMA_VERSION,
    rows,
    columns,
    cells: {},
    styles: {},
    cellStyles: {},
    merges: {},
    mergeRefs: {},
  };
}

/**
 * Ensures the snapshot is valid and always has rows, columns and cells.
 *
 * @param snapshot Raw snapshot payload.
 * @returns A normalized table snapshot.
 */
export function normalizeTableSnapshot(snapshot?: unknown): TableSnapshot {
  if (
    typeof snapshot !== "object" ||
    snapshot === null ||
    !("rows" in snapshot) ||
    !("columns" in snapshot) ||
    !("cells" in snapshot)
  ) {
    return createTableSnapshot();
  }

  const rows = Array.isArray(snapshot.rows)
    ? snapshot.rows.filter(isTableRow)
    : [];
  const columns = Array.isArray(snapshot.columns)
    ? snapshot.columns.filter(isTableColumn)
    : [];
  const cells: Record<string, TableCell> = {};

  if (typeof snapshot.cells === "object" && snapshot.cells !== null) {
    Object.entries(snapshot.cells).forEach(([key, value]) => {
      if (isTableCell(value)) {
        cells[key] = value;
      }
    });
  }

  const styles: Record<string, TableCellStyle> = {};
  if ("styles" in snapshot && typeof snapshot.styles === "object" && snapshot.styles) {
    Object.entries(snapshot.styles).forEach(([key, value]) => {
      if (isTableCellStyle(value)) {
        styles[key] = normalizeTableCellStyle(value);
      }
    });
  }

  const cellStyles: Record<string, string> = {};
  if (
    "cellStyles" in snapshot &&
    typeof snapshot.cellStyles === "object" &&
    snapshot.cellStyles
  ) {
    Object.entries(snapshot.cellStyles).forEach(([key, value]) => {
      if (typeof value === "string" && styles[value]) {
        cellStyles[key] = value;
      }
    });
  }

  const merges: Record<string, TableCellMerge> = {};
  if ("merges" in snapshot && typeof snapshot.merges === "object" && snapshot.merges) {
    Object.entries(snapshot.merges).forEach(([key, value]) => {
      if (isTableCellMerge(value) && (value.rowSpan > 1 || value.colSpan > 1)) {
        merges[key] = {
          rowSpan: value.rowSpan,
          colSpan: value.colSpan,
        };
      }
    });
  }

  const mergeRefs: Record<string, string> = {};
  if (
    "mergeRefs" in snapshot &&
    typeof snapshot.mergeRefs === "object" &&
    snapshot.mergeRefs
  ) {
    Object.entries(snapshot.mergeRefs).forEach(([key, value]) => {
      if (typeof value === "string" && merges[value] && key !== value) {
        mergeRefs[key] = value;
      }
    });
  }

  const normalized = createTableSnapshot({
    rows: rows.length || undefined,
    columns: columns.length || undefined,
  });

  return {
    schemaVersion: TABLE_SCHEMA_VERSION,
    rows: rows.length ? rows : normalized.rows,
    columns: columns.length ? columns : normalized.columns,
    cells,
    styles,
    cellStyles,
    merges,
    mergeRefs,
  };
}

/**
 * Reads a table snapshot from a Y.Doc structure.
 *
 * @param ydoc The collaborative document.
 * @returns The normalized snapshot.
 */
export function readTableSnapshotFromYDoc(ydoc: Y.Doc): TableSnapshot {
  const tableRootMap = getTableRootMap(ydoc);
  const rows = parseJsonArray(tableRootMap.get(TABLE_YJS_ROWS_KEY), isTableRow);
  const columns = parseJsonArray(
    tableRootMap.get(TABLE_YJS_COLUMNS_KEY),
    isTableColumn
  );
  const cells = toJsonRecord(getTableCellsMap(tableRootMap), (value) =>
    parseJsonValue(value, isTableCell)
  );
  const styles = toJsonRecord(getTableStylesMap(tableRootMap), (value) =>
    parseJsonValue(value, isTableCellStyle)
  );
  const cellStyles: Record<string, string> = {};
  getTableCellStylesMap(tableRootMap).forEach((value, key) => {
    if (typeof value === "string") {
      cellStyles[key] = value;
    }
  });
  const merges = toJsonRecord(getTableMergesMap(tableRootMap), (value) =>
    parseJsonValue(value, isTableCellMerge)
  );
  const mergeRefs: Record<string, string> = {};
  getTableMergeRefsMap(tableRootMap).forEach((value, key) => {
    if (typeof value === "string") {
      mergeRefs[key] = value;
    }
  });

  return normalizeTableSnapshot({
    schemaVersion: TABLE_SCHEMA_VERSION,
    rows,
    columns,
    cells,
    styles,
    cellStyles,
    merges,
    mergeRefs,
  });
}

/**
 * Writes a table snapshot into a Y.Doc structure.
 *
 * @param ydoc The collaborative document.
 * @param snapshot The source snapshot.
 */
export function writeTableSnapshotToYDoc(
  ydoc: Y.Doc,
  snapshot: TableSnapshot
): void {
  const normalizedSnapshot = normalizeTableSnapshot(snapshot);
  const tableRootMap = getTableRootMap(ydoc);
  tableRootMap.set(TABLE_YJS_ROWS_KEY, JSON.stringify(normalizedSnapshot.rows));
  tableRootMap.set(
    TABLE_YJS_COLUMNS_KEY,
    JSON.stringify(normalizedSnapshot.columns)
  );

  syncSerializedMap(
    getTableCellsMap(tableRootMap),
    normalizedSnapshot.cells,
    (value) => JSON.stringify(value)
  );
  syncSerializedMap(
    getTableStylesMap(tableRootMap),
    normalizedSnapshot.styles,
    (value) => JSON.stringify(value)
  );
  syncStringMap(getTableCellStylesMap(tableRootMap), normalizedSnapshot.cellStyles);
  syncSerializedMap(
    getTableMergesMap(tableRootMap),
    normalizedSnapshot.merges,
    (value) => JSON.stringify(value)
  );
  syncStringMap(getTableMergeRefsMap(tableRootMap), normalizedSnapshot.mergeRefs);
}

/**
 * Applies a snapshot mutation and persists only changed keys to Yjs maps.
 *
 * @param ydoc The collaborative document.
 * @param mutate The mutation function.
 */
export function applyTableSnapshotOperationInYDoc(
  ydoc: Y.Doc,
  mutate: (nextSnapshot: TableSnapshot) => void
): void {
  const current = readTableSnapshotFromYDoc(ydoc);
  const nextSnapshot = normalizeTableSnapshot(
    JSON.parse(JSON.stringify(current)) as unknown
  );

  mutate(nextSnapshot);
  writeTableSnapshotToYDoc(ydoc, nextSnapshot);
}

/**
 * Upserts one cell value inside the shared Y.Doc.
 *
 * @param ydoc The collaborative document.
 * @param rowId The target row identifier.
 * @param columnId The target column identifier.
 * @param value The updated cell value.
 * @param type The semantic value type.
 */
export function setTableCellInYDoc(
  ydoc: Y.Doc,
  rowId: string,
  columnId: string,
  value: string,
  type: TableCell["type"]
): void {
  const tableRootMap = getTableRootMap(ydoc);
  const cellsMap = getTableCellsMap(tableRootMap);
  const key = createTableCellKey(rowId, columnId);

  if (!value.trim()) {
    cellsMap.delete(key);
    return;
  }

  cellsMap.set(
    key,
    JSON.stringify({
      value,
      type,
    } satisfies TableCell)
  );
}

/**
 * Sets or clears a cell style reference for a specific cell.
 *
 * @param ydoc The collaborative document.
 * @param rowId The target row identifier.
 * @param columnId The target column identifier.
 * @param styleId The style identifier or null to clear style.
 */
export function setTableCellStyleRefInYDoc(
  ydoc: Y.Doc,
  rowId: string,
  columnId: string,
  styleId: string | null
): void {
  const tableRootMap = getTableRootMap(ydoc);
  const cellStylesMap = getTableCellStylesMap(tableRootMap);
  const key = createTableCellKey(rowId, columnId);

  if (!styleId) {
    cellStylesMap.delete(key);
    return;
  }

  cellStylesMap.set(key, styleId);
}

/**
 * Sets or clears a style dictionary item.
 *
 * @param ydoc The collaborative document.
 * @param styleId The style identifier.
 * @param style The style value, or null to remove.
 */
export function setTableStyleInYDoc(
  ydoc: Y.Doc,
  styleId: string,
  style: TableCellStyle | null
): void {
  const tableRootMap = getTableRootMap(ydoc);
  const stylesMap = getTableStylesMap(tableRootMap);

  if (!style) {
    stylesMap.delete(styleId);
    return;
  }

  stylesMap.set(styleId, JSON.stringify(normalizeTableCellStyle(style)));
}

/**
 * Sets or clears a merged anchor definition.
 *
 * @param ydoc The collaborative document.
 * @param rowId The anchor row identifier.
 * @param columnId The anchor column identifier.
 * @param merge The merge value, or null to clear.
 */
export function setTableMergeInYDoc(
  ydoc: Y.Doc,
  rowId: string,
  columnId: string,
  merge: TableCellMerge | null
): void {
  const tableRootMap = getTableRootMap(ydoc);
  const mergesMap = getTableMergesMap(tableRootMap);
  const key = createTableCellKey(rowId, columnId);

  if (!merge || (merge.rowSpan <= 1 && merge.colSpan <= 1)) {
    mergesMap.delete(key);
    return;
  }

  mergesMap.set(
    key,
    JSON.stringify({
      rowSpan: Math.max(1, Math.floor(merge.rowSpan)),
      colSpan: Math.max(1, Math.floor(merge.colSpan)),
    } satisfies TableCellMerge)
  );
}

/**
 * Sets or clears a merged reference pointer.
 *
 * @param ydoc The collaborative document.
 * @param rowId The target row identifier.
 * @param columnId The target column identifier.
 * @param anchorCellKey The anchor cell key, or null to clear.
 */
export function setTableMergeRefInYDoc(
  ydoc: Y.Doc,
  rowId: string,
  columnId: string,
  anchorCellKey: string | null
): void {
  const tableRootMap = getTableRootMap(ydoc);
  const mergeRefsMap = getTableMergeRefsMap(tableRootMap);
  const key = createTableCellKey(rowId, columnId);

  if (!anchorCellKey || anchorCellKey === key) {
    mergeRefsMap.delete(key);
    return;
  }

  mergeRefsMap.set(key, anchorCellKey);
}
