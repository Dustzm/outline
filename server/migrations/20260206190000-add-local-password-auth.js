"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "users",
        "passwordDigest",
        {
          type: Sequelize.STRING,
          allowNull: true,
        },
        { transaction }
      );

      await queryInterface.addColumn(
        "users",
        "passwordUpdatedAt",
        {
          type: Sequelize.DATE,
          allowNull: true,
        },
        { transaction }
      );

      await queryInterface.addColumn(
        "teams",
        "passwordSigninEnabled",
        {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        { transaction }
      );

      await queryInterface.createTable(
        "user_recovery_tokens",
        {
          id: {
            type: Sequelize.UUID,
            defaultValue: Sequelize.UUIDV4,
            allowNull: false,
            primaryKey: true,
          },
          userId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "users",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          teamId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: {
              model: "teams",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          createdById: {
            type: Sequelize.UUID,
            allowNull: true,
            references: {
              model: "users",
              key: "id",
            },
            onDelete: "SET NULL",
          },
          type: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          tokenHash: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          expiresAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          usedAt: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          createdAt: {
            allowNull: false,
            type: Sequelize.DATE,
          },
          updatedAt: {
            allowNull: false,
            type: Sequelize.DATE,
          },
        },
        { transaction }
      );

      await queryInterface.addIndex(
        "user_recovery_tokens",
        ["tokenHash"],
        {
          unique: true,
          name: "user_recovery_tokens_token_hash",
          transaction,
        }
      );
      await queryInterface.addIndex(
        "user_recovery_tokens",
        ["userId", "type", "usedAt"],
        {
          name: "user_recovery_tokens_user_id_type_used_at",
          transaction,
        }
      );
      await queryInterface.addIndex(
        "user_recovery_tokens",
        ["expiresAt"],
        {
          name: "user_recovery_tokens_expires_at",
          transaction,
        }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeIndex(
        "user_recovery_tokens",
        "user_recovery_tokens_expires_at",
        { transaction }
      );
      await queryInterface.removeIndex(
        "user_recovery_tokens",
        "user_recovery_tokens_user_id_type_used_at",
        { transaction }
      );
      await queryInterface.removeIndex(
        "user_recovery_tokens",
        "user_recovery_tokens_token_hash",
        { transaction }
      );
      await queryInterface.dropTable("user_recovery_tokens", { transaction });
      await queryInterface.removeColumn("teams", "passwordSigninEnabled", {
        transaction,
      });
      await queryInterface.removeColumn("users", "passwordUpdatedAt", {
        transaction,
      });
      await queryInterface.removeColumn("users", "passwordDigest", {
        transaction,
      });
    });
  },
};
