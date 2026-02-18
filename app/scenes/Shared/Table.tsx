import { observer } from "mobx-react";
import type DocumentModel from "~/models/Document";
import TableScene from "~/scenes/Table";

type Props = {
  document: DocumentModel;
};

/**
 * Shared read-only wrapper for table documents.
 *
 * @param props The component props.
 * @returns React element.
 */
function SharedTable({ document }: Props) {
  return <TableScene document={document} forceReadOnly />;
}

export const Table = observer(SharedTable);
