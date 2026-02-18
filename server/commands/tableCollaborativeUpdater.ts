import isEqual from "fast-deep-equal";
import semver from "semver";
import { uniq } from "lodash";
import * as Y from "yjs";
import {
  readTableSnapshotFromYDoc,
  TABLE_SCHEMA_VERSION,
} from "@shared/collaboration/table";
import Logger from "@server/logging/Logger";
import { Document, Event, TableDocument } from "@server/models";
import { sequelize } from "@server/storage/database";
import { AuthenticationType } from "@server/types";

type Props = {
  /** The document ID to update. */
  documentId: string;
  /** Current collaborative state. */
  ydoc: Y.Doc;
  /** The user IDs that have modified the table since it was last persisted. */
  sessionCollaboratorIds: string[];
  /** Whether the last connection to the document left. */
  isLastConnection: boolean;
  /** The client version, if available. */
  clientVersion: string | null;
};

/**
 * Persists collaborative table updates from Yjs into table storage.
 *
 * @param props Update payload.
 */
export default async function tableCollaborativeUpdater(props: Props) {
  const {
    documentId,
    ydoc,
    sessionCollaboratorIds,
    isLastConnection,
    clientVersion,
  } = props;

  return sequelize.transaction(async (transaction) => {
    await sequelize.query(`SET LOCAL lock_timeout = '15s';`, {
      transaction,
    });

    const document = await Document.unscoped()
      .scope("withoutState")
      .findOne({
        where: {
          id: documentId,
        },
        transaction,
        lock: {
          of: Document,
          level: transaction.LOCK.UPDATE,
        },
        rejectOnEmpty: true,
        paranoid: false,
      });

    const tableDocument = await TableDocument.findOne({
      where: {
        documentId,
      },
      transaction,
      lock: {
        of: TableDocument,
        level: transaction.LOCK.UPDATE,
      },
    });

    const state = Buffer.from(Y.encodeStateAsUpdate(ydoc));
    const snapshot = readTableSnapshotFromYDoc(ydoc);
    const previousState = tableDocument?.state
      ? Buffer.from(tableDocument.state)
      : undefined;
    const isUnchanged =
      !!tableDocument &&
      isEqual(tableDocument.snapshot, snapshot) &&
      !!previousState &&
      Buffer.compare(previousState, state) === 0;
    const isDeleted = !!document.deletedAt;
    const lastModifiedById = isDeleted
      ? document.lastModifiedById
      : (sessionCollaboratorIds[sessionCollaboratorIds.length - 1] ??
        document.lastModifiedById);

    if (isUnchanged) {
      return;
    }

    Logger.info(
      "multiplayer",
      `Persisting table ${documentId}, attributed to ${lastModifiedById}`
    );

    if (tableDocument) {
      await tableDocument.update(
        {
          schemaVersion: snapshot.schemaVersion || TABLE_SCHEMA_VERSION,
          snapshot,
          state,
        },
        {
          transaction,
          hooks: false,
        }
      );
    } else {
      await TableDocument.create(
        {
          documentId,
          schemaVersion: snapshot.schemaVersion || TABLE_SCHEMA_VERSION,
          snapshot,
          state,
        },
        {
          transaction,
          hooks: false,
        }
      );
    }

    // extract collaborators from doc user data
    const pud = new Y.PermanentUserData(ydoc);
    const pudIds = Array.from(pud.clients.values());
    const collaboratorIds = uniq([
      ...document.collaboratorIds,
      ...sessionCollaboratorIds,
      ...pudIds,
    ]);

    const editorVersion =
      document.editorVersion && clientVersion
        ? semver.gt(clientVersion, document.editorVersion)
          ? clientVersion
          : document.editorVersion
        : clientVersion
          ? clientVersion
          : document.editorVersion;

    await document.update(
      {
        lastModifiedById,
        collaboratorIds,
        editorVersion,
      },
      {
        transaction,
        hooks: false,
      }
    );

    await Event.schedule({
      name: "documents.update",
      documentId: document.id,
      collectionId: document.collectionId,
      teamId: document.teamId,
      actorId: lastModifiedById,
      authType: AuthenticationType.APP,
      data: {
        multiplayer: true,
        title: document.title,
        done: isLastConnection,
      },
    });
  });
}
