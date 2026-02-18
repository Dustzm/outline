import type { InferAttributes, InferCreationAttributes } from "sequelize";
import {
  BelongsTo,
  Column,
  CreatedAt,
  DataType,
  Default,
  ForeignKey,
  IsNumeric,
  IsUUID,
  PrimaryKey,
  Table,
  UpdatedAt,
} from "sequelize-typescript";
import type { TableSnapshot } from "@shared/types";
import Document from "./Document";
import Model from "./base/Model";
import Fix from "./decorators/Fix";

@Table({ tableName: "table_documents", modelName: "table_document" })
@Fix
/**
 * Stores independent collaborative table state for table-kind documents.
 */
class TableDocument extends Model<
  InferAttributes<TableDocument>,
  Partial<InferCreationAttributes<TableDocument>>
> {
  @IsUUID(4)
  @PrimaryKey
  @ForeignKey(() => Document)
  @Column(DataType.UUID)
  documentId: string;

  @IsNumeric
  @Default(1)
  @Column(DataType.INTEGER)
  schemaVersion: number;

  @Default({})
  @Column(DataType.JSONB)
  snapshot: TableSnapshot;

  @Column(DataType.BLOB)
  state: Uint8Array | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @BelongsTo(() => Document, "documentId")
  document: Document;
}

export default TableDocument;
