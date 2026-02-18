import Router from "koa-router";
import { DocumentKind, TeamPreference } from "@shared/types";
import { createTableCellKey } from "@shared/collaboration/table";
import { ValidationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import tableCreator from "@server/commands/tableCreator";
import { Document } from "@server/models";
import { authorize } from "@server/policies";
import { presentTableDocument } from "@server/presenters";
import type { APIContext } from "@server/types";
import * as T from "./schema";

const router = new Router();

function escapeCsvValue(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }

  return value;
}

router.post(
  "tables.info",
  auth(),
  validate(T.TablesInfoSchema),
  async (ctx: APIContext<T.TablesInfoReq>) => {
    const { documentId } = ctx.input.body;
    const { user } = ctx.state.auth;

    const document = await Document.findByPk(documentId, {
      userId: user.id,
      rejectOnEmpty: true,
    });
    authorize(user, "read", document);

    if (document.kind !== DocumentKind.Table) {
      throw ValidationError("Document is not a table");
    }

    const tableDocument = await tableCreator({ documentId: document.id });

    ctx.body = {
      data: presentTableDocument(tableDocument),
    };
  }
);

router.post(
  "tables.initialize",
  auth(),
  validate(T.TablesInitializeSchema),
  transaction(),
  async (ctx: APIContext<T.TablesInitializeReq>) => {
    const { documentId, rows, columns } = ctx.input.body;
    const { transaction } = ctx.state;
    const { user } = ctx.state.auth;

    if (!user.team?.getPreference(TeamPreference.TableBeta)) {
      throw ValidationError("Tables feature is disabled for this workspace");
    }

    const document = await Document.findByPk(documentId, {
      userId: user.id,
      rejectOnEmpty: true,
      transaction,
    });
    authorize(user, "update", document);

    if (document.kind !== DocumentKind.Table) {
      throw ValidationError("Document is not a table");
    }

    const tableDocument = await tableCreator({
      documentId,
      rows,
      columns,
      transaction,
    });

    ctx.body = {
      data: presentTableDocument(tableDocument),
    };
  }
);

router.post(
  "tables.export_csv",
  auth(),
  validate(T.TablesExportCsvSchema),
  async (ctx: APIContext<T.TablesExportCsvReq>) => {
    const { documentId } = ctx.input.body;
    const { user } = ctx.state.auth;

    const document = await Document.findByPk(documentId, {
      userId: user.id,
      rejectOnEmpty: true,
    });
    authorize(user, "read", document);

    if (document.kind !== DocumentKind.Table) {
      throw ValidationError("Document is not a table");
    }

    const tableDocument = await tableCreator({ documentId });
    const snapshot = tableDocument.snapshot;
    const header = snapshot.columns
      .map((column) => escapeCsvValue(column.name))
      .join(",");
    const lines = [header];

    snapshot.rows.forEach((row) => {
      const values = snapshot.columns.map((column) => {
        const key = createTableCellKey(row.id, column.id);
        const cell = snapshot.cells[key];
        return escapeCsvValue(cell?.value ?? "");
      });
      lines.push(values.join(","));
    });

    ctx.body = {
      data: {
        documentId,
        csv: lines.join("\n"),
      },
    };
  }
);

export default router;
