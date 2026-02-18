import type { TableDocument } from "@server/models";

/**
 * Present a table payload over API.
 *
 * @param tableDocument The table model.
 * @returns The serialized table payload.
 */
export default function presentTableDocument(tableDocument: TableDocument) {
  return {
    documentId: tableDocument.documentId,
    schemaVersion: tableDocument.schemaVersion,
    snapshot: tableDocument.snapshot,
    updatedAt: tableDocument.updatedAt,
    createdAt: tableDocument.createdAt,
  };
}
