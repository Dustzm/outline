import type { Transaction } from "sequelize";
import * as Y from "yjs";
import {
  createTableSnapshot,
  TABLE_SCHEMA_VERSION,
  writeTableSnapshotToYDoc,
  normalizeTableSnapshot,
} from "@shared/collaboration/table";
import { TableDocument } from "@server/models";

type Props = {
  documentId: string;
  rows?: number;
  columns?: number;
  transaction?: Transaction;
};

/**
 * Creates a table payload for a table-kind document if it doesn't already exist.
 *
 * @param props The creation options.
 * @returns The existing or newly created table document payload.
 */
export default async function tableCreator(props: Props) {
  const { documentId, rows, columns, transaction } = props;

  const [tableDocument] = await TableDocument.findOrCreate({
    where: {
      documentId,
    },
    defaults: {
      documentId,
      schemaVersion: TABLE_SCHEMA_VERSION,
      snapshot: createTableSnapshot({ rows, columns }),
    },
    transaction,
  });

  if (tableDocument.state) {
    return tableDocument;
  }

  const normalizedSnapshot = normalizeTableSnapshot(tableDocument.snapshot);
  const ydoc = new Y.Doc();
  writeTableSnapshotToYDoc(ydoc, normalizedSnapshot);

  await tableDocument.update(
    {
      schemaVersion: normalizedSnapshot.schemaVersion,
      snapshot: normalizedSnapshot,
      state: Buffer.from(Y.encodeStateAsUpdate(ydoc)),
    },
    {
      hooks: false,
      silent: true,
      transaction,
    }
  );

  return tableDocument;
}
