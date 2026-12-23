/**
 * What electron-builder is started with (`--config`): electron-builder.json
 * plus the checksums of the Electron archives.
 *
 * On its own, electron-builder compares the Electron archive with a list from
 * the same GitHub release the archive comes from. The npm package `electron`
 * brings the list along, and package-lock.json pins that package by hash.
 */
const checksums = require("electron/checksums.json");
const config = require("./electron-builder.json");

module.exports = { ...config, electronDownload: { checksums } };
