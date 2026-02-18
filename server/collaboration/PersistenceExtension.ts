import type {
  onStoreDocumentPayload,
  onLoadDocumentPayload,
  onChangePayload,
  Extension,
} from "@hocuspocus/server";
import * as Y from "yjs";
import {
  normalizeTableSnapshot,
  TABLE_YJS_ROOT_KEY,
  writeTableSnapshotToYDoc,
} from "@shared/collaboration/table";
import { DocumentKind } from "@shared/types";
import Logger from "@server/logging/Logger";
import { trace } from "@server/logging/tracing";
import Document from "@server/models/Document";
import TableDocument from "@server/models/TableDocument";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { sequelize } from "@server/storage/database";
import Redis from "@server/storage/redis";
import documentCollaborativeUpdater from "../commands/documentCollaborativeUpdater";
import tableCollaborativeUpdater from "../commands/tableCollaborativeUpdater";
import tableCreator from "../commands/tableCreator";
import type { withContext } from "./types";

@trace()
export default class PersistenceExtension implements Extension {
  async onLoadDocument({
    documentName,
    ...data
  }: withContext<onLoadDocumentPayload>) {
    const [, documentId] = documentName.split(".");
    const documentWithoutLock = await Document.unscoped().findOne({
      attributes: ["kind", "state"],
      rejectOnEmpty: true,
      where: {
        id: documentId,
      },
    });
    const fieldName =
      documentWithoutLock.kind === DocumentKind.Table
        ? TABLE_YJS_ROOT_KEY
        : "default";

    // Check if the given field already exists in the given y-doc. This is import
    // so we don't import a document fresh if it exists already.
    if (!data.document.isEmpty(fieldName)) {
      return;
    }

    if (documentWithoutLock.kind === DocumentKind.Table) {
      const tableDocumentWithoutLock = await TableDocument.findByPk(documentId, {
        attributes: ["state"],
        rejectOnEmpty: false,
      });

      if (tableDocumentWithoutLock?.state) {
        const ydoc = new Y.Doc();
        Logger.info(
          "database",
          `Table ${documentId} is in database collaborative state`
        );
        Y.applyUpdate(ydoc, tableDocumentWithoutLock.state);
        return ydoc;
      }

      return await sequelize.transaction(async (transaction) => {
        const tableDocument = await TableDocument.findOne({
          attributes: ["documentId", "schemaVersion", "snapshot", "state"],
          transaction,
          lock: transaction.LOCK.UPDATE,
          where: {
            documentId,
          },
        });

        if (tableDocument?.state) {
          const ydoc = new Y.Doc();
          Logger.info(
            "database",
            `Table ${documentId} is in database collaborative state`
          );
          Y.applyUpdate(ydoc, tableDocument.state);
          return ydoc;
        }

        const initializedTableDocument =
          tableDocument ??
          (await tableCreator({
            documentId,
            transaction,
          }));
        const snapshot = normalizeTableSnapshot(
          initializedTableDocument.snapshot
        );
        const ydoc = new Y.Doc();

        writeTableSnapshotToYDoc(ydoc, snapshot);
        await initializedTableDocument.update(
          {
            schemaVersion: snapshot.schemaVersion,
            snapshot,
            state: Buffer.from(Y.encodeStateAsUpdate(ydoc)),
          },
          {
            silent: true,
            hooks: false,
            transaction,
          }
        );

        return ydoc;
      });
    }

    // If the document already has state, we can return it without needing a transaction
    if (documentWithoutLock.state) {
      const ydoc = new Y.Doc();
      Logger.info("database", `Document ${documentId} is in database state`);
      Y.applyUpdate(ydoc, documentWithoutLock.state);
      return ydoc;
    }

    // If the document doesn't have state yet, we need to acquire a lock and create it
    return await sequelize.transaction(async (transaction) => {
      const document = await Document.unscoped().findOne({
        attributes: ["id", "state", "content", "text"],
        transaction,
        lock: transaction.LOCK.UPDATE,
        rejectOnEmpty: true,
        where: {
          id: documentId,
        },
      });
      let ydoc;

      // Double-check the state in case another process created it
      if (document.state) {
        ydoc = new Y.Doc();
        Logger.info("database", `Document ${documentId} is in database state`);
        Y.applyUpdate(ydoc, document.state);
        return ydoc;
      }

      if (document.content) {
        Logger.info(
          "database",
          `Document ${documentId} is not in state, creating from content`
        );
        ydoc = ProsemirrorHelper.toYDoc(document.content, fieldName);
      } else {
        Logger.info(
          "database",
          `Document ${documentId} is not in state, creating from text`
        );
        ydoc = ProsemirrorHelper.toYDoc(document.text, fieldName);
      }
      const state = ProsemirrorHelper.toState(ydoc);
      await document.update(
        {
          state,
        },
        {
          silent: true,
          hooks: false,
          transaction,
        }
      );
      return ydoc;
    });
  }

  async onChange({ context, documentName }: withContext<onChangePayload>) {
    const [, documentId] = documentName.split(".");

    if (context.user) {
      Logger.debug(
        "multiplayer",
        `${context.user.name} changed ${documentName}`
      );

      const key = Document.getCollaboratorKey(documentId);
      await Redis.defaultClient.sadd(key, context.user.id);
    }
  }

  async onStoreDocument({
    document,
    context,
    documentName,
    clientsCount,
    requestParameters,
  }: onStoreDocumentPayload) {
    const [, documentId] = documentName.split(".");
    const clientVersion = requestParameters.get("editorVersion");

    const key = Document.getCollaboratorKey(documentId);
    const sessionCollaboratorIds = await Redis.defaultClient.smembers(key);
    if (!sessionCollaboratorIds || sessionCollaboratorIds.length === 0) {
      Logger.debug("multiplayer", `No changes for ${documentName}`);
      return;
    }

    try {
      const targetDocument = await Document.unscoped().findByPk(documentId, {
        attributes: ["id", "kind"],
      });

      if (targetDocument?.kind === DocumentKind.Table) {
        await tableCollaborativeUpdater({
          documentId,
          ydoc: document,
          sessionCollaboratorIds,
          isLastConnection: clientsCount === 0,
          clientVersion,
        });
      } else {
        await documentCollaborativeUpdater({
          documentId,
          ydoc: document,
          sessionCollaboratorIds,
          isLastConnection: clientsCount === 0,
          clientVersion,
        });
      }
    } catch (err) {
      Logger.error("Unable to persist document", err, {
        documentId,
        userId: context.user?.id,
      });
    }
  }
}
