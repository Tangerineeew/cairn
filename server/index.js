'use strict';

const { definePlugin } = require('trek-plugin-sdk');
const { routes } = require('./service.cjs');
const { initialize, deleteTripData, deleteUserData, exportUserData } = require('./store.cjs');

module.exports = definePlugin({
  onLoad: initialize,
  routes,
  events: [{ on: 'trip:deleted', handler: deleteTripData }],
  deleteUserData,
  exportUserData,
});
