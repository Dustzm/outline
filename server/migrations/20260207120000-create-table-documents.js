"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "table_documents",
        {
          documentId: {
            type: Sequelize.UUID,
            primaryKey: true,
            allowNull: false,
            references: {
              model: "documents",
              key: "id",
            },
            onDelete: "CASCADE",
          },
          schemaVersion: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 1,
          },
          snapshot: {
            type: Sequelize.JSONB,
            allowNull: false,
            defaultValue: {},
          },
          state: {
            type: Sequelize.BLOB,
            allowNull: true,
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          updatedAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
        },
        { transaction }
      );

      await queryInterface.addIndex("table_documents", ["documentId"], {
        unique: true,
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("table_documents");
  },
};
