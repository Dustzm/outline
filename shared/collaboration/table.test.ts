import * as Y from "yjs";
import {
  applyTableSnapshotOperationInYDoc,
  createTableCellKey,
  createTableSnapshot,
  readTableSnapshotFromYDoc,
  setTableCellInYDoc,
  setTableCellStyleRefInYDoc,
  setTableMergeInYDoc,
  setTableMergeRefInYDoc,
  setTableStyleInYDoc,
  writeTableSnapshotToYDoc,
} from "./table";

describe("table collaboration helpers", () => {
  it("should create a default snapshot", () => {
    const snapshot = createTableSnapshot();

    expect(snapshot.rows.length).toBeGreaterThan(0);
    expect(snapshot.columns.length).toBeGreaterThan(0);
    expect(snapshot.cells).toEqual({});
    expect(snapshot.styles).toEqual({});
    expect(snapshot.cellStyles).toEqual({});
    expect(snapshot.merges).toEqual({});
    expect(snapshot.mergeRefs).toEqual({});
  });

  it("should persist snapshot to ydoc and restore it", () => {
    const ydoc = new Y.Doc();
    const snapshot = createTableSnapshot({
      rows: 2,
      columns: 2,
    });
    const firstRow = snapshot.rows[0];
    const firstColumn = snapshot.columns[0];

    snapshot.cells[createTableCellKey(firstRow.id, firstColumn.id)] = {
      value: "42",
      type: "number",
    };

    writeTableSnapshotToYDoc(ydoc, snapshot);
    const restored = readTableSnapshotFromYDoc(ydoc);

    expect(restored.rows).toEqual(snapshot.rows);
    expect(restored.columns).toEqual(snapshot.columns);
    expect(restored.cells).toEqual(snapshot.cells);
    expect(restored.styles).toEqual(snapshot.styles);
    expect(restored.cellStyles).toEqual(snapshot.cellStyles);
    expect(restored.merges).toEqual(snapshot.merges);
    expect(restored.mergeRefs).toEqual(snapshot.mergeRefs);
  });

  it("should update and clear a cell in ydoc", () => {
    const ydoc = new Y.Doc();
    const snapshot = createTableSnapshot({
      rows: 1,
      columns: 1,
    });
    const row = snapshot.rows[0];
    const column = snapshot.columns[0];
    const key = createTableCellKey(row.id, column.id);

    writeTableSnapshotToYDoc(ydoc, snapshot);

    setTableCellInYDoc(ydoc, row.id, column.id, "hello", "text");
    expect(readTableSnapshotFromYDoc(ydoc).cells[key]?.value).toBe("hello");

    setTableCellInYDoc(ydoc, row.id, column.id, "", "text");
    expect(readTableSnapshotFromYDoc(ydoc).cells[key]).toBeUndefined();
  });

  it("should persist style and merge maps in ydoc", () => {
    const ydoc = new Y.Doc();
    const snapshot = createTableSnapshot({
      rows: 2,
      columns: 2,
    });
    const firstRow = snapshot.rows[0];
    const secondRow = snapshot.rows[1];
    const firstColumn = snapshot.columns[0];
    const secondColumn = snapshot.columns[1];

    writeTableSnapshotToYDoc(ydoc, snapshot);
    setTableStyleInYDoc(ydoc, "s1", {
      hAlign: "center",
      bold: true,
      textColor: "#ffffff",
    });
    setTableCellStyleRefInYDoc(ydoc, firstRow.id, firstColumn.id, "s1");
    setTableMergeInYDoc(ydoc, firstRow.id, firstColumn.id, {
      rowSpan: 2,
      colSpan: 2,
    });
    setTableMergeRefInYDoc(
      ydoc,
      secondRow.id,
      secondColumn.id,
      createTableCellKey(firstRow.id, firstColumn.id)
    );

    const restored = readTableSnapshotFromYDoc(ydoc);
    expect(restored.styles.s1).toEqual({
      hAlign: "center",
      bold: true,
      textColor: "#ffffff",
    });
    expect(
      restored.cellStyles[createTableCellKey(firstRow.id, firstColumn.id)]
    ).toBe("s1");
    expect(restored.merges[createTableCellKey(firstRow.id, firstColumn.id)]).toEqual(
      {
        rowSpan: 2,
        colSpan: 2,
      }
    );
    expect(
      restored.mergeRefs[createTableCellKey(secondRow.id, secondColumn.id)]
    ).toBe(createTableCellKey(firstRow.id, firstColumn.id));
  });

  it("should apply snapshot operation in ydoc without losing table data", () => {
    const ydoc = new Y.Doc();
    const snapshot = createTableSnapshot({
      rows: 1,
      columns: 1,
    });
    const row = snapshot.rows[0];
    const column = snapshot.columns[0];
    const key = createTableCellKey(row.id, column.id);

    writeTableSnapshotToYDoc(ydoc, snapshot);
    applyTableSnapshotOperationInYDoc(ydoc, (nextSnapshot) => {
      nextSnapshot.cells[key] = {
        value: "123",
        type: "number",
      };
      nextSnapshot.styles.s1 = {
        hAlign: "right",
      };
      nextSnapshot.cellStyles[key] = "s1";
    });

    const restored = readTableSnapshotFromYDoc(ydoc);
    expect(restored.cells[key]).toEqual({
      value: "123",
      type: "number",
    });
    expect(restored.styles.s1).toEqual({
      hAlign: "right",
    });
    expect(restored.cellStyles[key]).toBe("s1");
  });
});
