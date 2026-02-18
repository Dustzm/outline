import { DocumentKind } from "@shared/types";
import { createTableCellKey } from "@shared/collaboration/table";
import { TableDocument } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("#tables.initialize", () => {
  it("should initialize table payload for a table document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      kind: DocumentKind.Table,
    });

    const res = await server.post("/api/tables.initialize", {
      body: {
        token: user.getJwtToken(),
        documentId: document.id,
      },
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.documentId).toBe(document.id);
    expect(body.data.snapshot.rows.length).toBeGreaterThan(0);
    expect(body.data.snapshot.columns.length).toBeGreaterThan(0);
  });

  it("should reject non-table documents", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      kind: DocumentKind.Doc,
    });

    const res = await server.post("/api/tables.initialize", {
      body: {
        token: user.getJwtToken(),
        documentId: document.id,
      },
    });

    expect(res.status).toBe(400);
  });
});

describe("#tables.info", () => {
  it("should return table payload for a table document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      kind: DocumentKind.Table,
    });

    await server.post("/api/tables.initialize", {
      body: {
        token: user.getJwtToken(),
        documentId: document.id,
      },
    });

    const res = await server.post("/api/tables.info", {
      body: {
        token: user.getJwtToken(),
        documentId: document.id,
      },
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.documentId).toBe(document.id);
    expect(body.data.snapshot).toBeDefined();
  });
});

describe("#tables.export_csv", () => {
  it("should export CSV data for a table document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      kind: DocumentKind.Table,
    });

    await server.post("/api/tables.initialize", {
      body: {
        token: user.getJwtToken(),
        documentId: document.id,
      },
    });

    const tableDocument = await TableDocument.findByPk(document.id, {
      rejectOnEmpty: true,
    });
    const row = tableDocument.snapshot.rows[0];
    const column = tableDocument.snapshot.columns[0];
    const key = createTableCellKey(row.id, column.id);

    await tableDocument.update({
      snapshot: {
        ...tableDocument.snapshot,
        cells: {
          ...tableDocument.snapshot.cells,
          [key]: {
            value: "hello,world",
            type: "text",
          },
        },
      },
    });

    const res = await server.post("/api/tables.export_csv", {
      body: {
        token: user.getJwtToken(),
        documentId: document.id,
      },
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.documentId).toBe(document.id);
    expect(body.data.csv).toContain('"hello,world"');
  });
});
