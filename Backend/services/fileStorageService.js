// Same API as before (used by the seed/upload scripts); now backed by the storage service.
const { uploadFile, deleteFile } = require('./storageService');

module.exports = { uploadFile, deleteFile };
