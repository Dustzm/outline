"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("documents", "kind", {
      type: Sequelize.STRING,
      allowNull: false,
      defaultValue: "doc",
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("documents", "kind");
  },
};
