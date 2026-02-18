import * as Y from "yjs";
import {
  createTableCellKey,
  createTableSnapshot,
  writeTableSnapshotToYDoc,
} from "@shared/collaboration/table";
import { DocumentKind } from "@shared/types";
import { Event, TableDocument } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import tableCollaborativeUpdater from "./tableCollaborativeUpdater";

describe("tableCollaborativeUpdater", () => {
  it("should not persist when table state is unchanged", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      kind: DocumentKind.Table,
    });

    const snapshot = createTableSnapshot({
      rows: 1,
      columns: 1,
    });
    const row = snapshot.rows[0];
    const column = snapshot.columns[0];
    snapshot.cells[createTableCellKey(row.id, column.id)] = {
      value: "unchanged",
      type: "text",
    };

    const ydoc = new Y.Doc();
    writeTableSnapshotToYDoc(ydoc, snapshot);
    const encodedState = Buffer.from(Y.encodeStateAsUpdate(ydoc));

    const tableDocument = await TableDocument.create({
      documentId: document.id,
      schemaVersion: snapshot.schemaVersion,
      snapshot,
      state: encodedState,
    });
    const eventSpy = jest.spyOn(Event, "schedule");

    await tableCollaborativeUpdater({
      documentId: document.id,
      ydoc,
      sessionCollaboratorIds: [user.id],
      isLastConnection: false,
      clientVersion: null,
    });

    const reloaded = await TableDocument.findByPk(document.id, {
      rejectOnEmpty: true,
    });

    expect(eventSpy).not.toHaveBeenCalled();
    expect(reloaded.updatedAt.getTime()).toEqual(
      tableDocument.updatedAt.getTime()
    );

    eventSpy.mockRestore();
  });
});
