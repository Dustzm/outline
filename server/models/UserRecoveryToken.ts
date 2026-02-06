import type { InferAttributes, InferCreationAttributes } from "sequelize";
import {
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  IsDate,
  IsIn,
  Table,
} from "sequelize-typescript";
import Team from "./Team";
import User from "./User";
import IdModel from "./base/IdModel";
import Fix from "./decorators/Fix";

export enum UserRecoveryTokenType {
  PasswordSetup = "password_setup",
  PasswordReset = "password_reset",
  PasswordAdminReset = "password_admin_reset",
}

@Table({
  tableName: "user_recovery_tokens",
  modelName: "user_recovery_token",
})
@Fix
class UserRecoveryToken extends IdModel<
  InferAttributes<UserRecoveryToken>,
  Partial<InferCreationAttributes<UserRecoveryToken>>
> {
  @IsIn([Object.values(UserRecoveryTokenType)])
  @Column(DataType.STRING)
  type: UserRecoveryTokenType;

  @Column(DataType.STRING)
  tokenHash: string;

  @IsDate
  @Column(DataType.DATE)
  expiresAt: Date;

  @IsDate
  @Column(DataType.DATE)
  usedAt: Date | null;

  @BelongsTo(() => User, "userId")
  user: User;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  userId: string;

  @BelongsTo(() => Team, "teamId")
  team: Team;

  @ForeignKey(() => Team)
  @Column(DataType.UUID)
  teamId: string;

  @BelongsTo(() => User, "createdById")
  createdBy: User | null;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  createdById: string | null;
}

export default UserRecoveryToken;
