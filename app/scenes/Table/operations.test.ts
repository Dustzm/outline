import { createTableCellKey, createTableSnapshot } from "@shared/collaboration/table";
import type { TableSelectionBounds } from "./operations";
import {
  applyStylePatchToCells,
  copyStyleToCells,
  getAnchorCellKeysInBounds,
  getEffectiveCellStyle,
  mergeCellsInBounds,
  splitMergesForCells,
  splitMergesTouchingRowsOrColumns,
} from "./operations";

describe("table operations", () => {
  it("applies style patch to cells with style dedupe", () => {
    const snapshot = createTableSnapshot({ rows: 1, columns: 2 });
    const row = snapshot.rows[0];
    const firstColumn = snapshot.columns[0];
    const secondColumn = snapshot.columns[1];
    const firstKey = createTableCellKey(row.id, firstColumn.id);
    const secondKey = createTableCellKey(row.id, secondColumn.id);

    applyStylePatchToCells(snapshot, [firstKey, secondKey], {
      hAlign: "center",
      bold: true,
    });

    expect(Object.keys(snapshot.styles)).toHaveLength(1);
    expect(snapshot.cellStyles[firstKey]).toBe(snapshot.cellStyles[secondKey]);
    expect(getEffectiveCellStyle(snapshot, firstKey)).toEqual({
      hAlign: "center",
      bold: true,
    });
  });

  it("copies style to target cells", () => {
    const snapshot = createTableSnapshot({ rows: 1, columns: 2 });
    const row = snapshot.rows[0];
    const firstKey = createTableCellKey(row.id, snapshot.columns[0].id);
    const secondKey = createTableCellKey(row.id, snapshot.columns[1].id);

    applyStylePatchToCells(snapshot, [firstKey], {
      hAlign: "right",
      italic: true,
      textColor: "#00ff00",
    });
    copyStyleToCells(snapshot, firstKey, [secondKey]);

    expect(getEffectiveCellStyle(snapshot, secondKey)).toEqual({
      hAlign: "right",
      italic: true,
      textColor: "#00ff00",
    });
  });

  it("merges and splits cell ranges", () => {
    const snapshot = createTableSnapshot({ rows: 2, columns: 2 });
    const bounds: TableSelectionBounds = {
      startRowIndex: 0,
      endRowIndex: 1,
      startColumnIndex: 0,
      endColumnIndex: 1,
    };
    const anchorKey = createTableCellKey(snapshot.rows[0].id, snapshot.columns[0].id);
    const coveredKey = createTableCellKey(snapshot.rows[1].id, snapshot.columns[1].id);

    snapshot.cells[coveredKey] = {
      value: "to-clear",
      type: "text",
    };

    const merged = mergeCellsInBounds(snapshot, bounds);
    expect(merged).toBe(true);
    expect(snapshot.merges[anchorKey]).toEqual({ rowSpan: 2, colSpan: 2 });
    expect(snapshot.mergeRefs[coveredKey]).toBe(anchorKey);
    expect(snapshot.cells[coveredKey]).toBeUndefined();

    const splitCount = splitMergesForCells(snapshot, [coveredKey]);
    expect(splitCount).toBe(1);
    expect(snapshot.merges[anchorKey]).toBeUndefined();
    expect(snapshot.mergeRefs[coveredKey]).toBeUndefined();
  });

  it("splits merges that touch affected rows", () => {
    const snapshot = createTableSnapshot({ rows: 3, columns: 2 });
    const bounds: TableSelectionBounds = {
      startRowIndex: 0,
      endRowIndex: 1,
      startColumnIndex: 0,
      endColumnIndex: 1,
    };
    const anchorKey = createTableCellKey(snapshot.rows[0].id, snapshot.columns[0].id);

    expect(mergeCellsInBounds(snapshot, bounds)).toBe(true);
    splitMergesTouchingRowsOrColumns(snapshot, new Set([snapshot.rows[1].id]));

    expect(snapshot.merges[anchorKey]).toBeUndefined();
  });

  it("builds anchor keys in bounds", () => {
    const snapshot = createTableSnapshot({ rows: 2, columns: 2 });
    const bounds: TableSelectionBounds = {
      startRowIndex: 0,
      endRowIndex: 1,
      startColumnIndex: 0,
      endColumnIndex: 1,
    };
    const anchorKey = createTableCellKey(snapshot.rows[0].id, snapshot.columns[0].id);
    mergeCellsInBounds(snapshot, bounds);

    const keys = getAnchorCellKeysInBounds(snapshot, bounds);
    expect(keys).toEqual([anchorKey]);
  });
});
