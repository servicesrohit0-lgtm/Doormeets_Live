const mongoose = require('mongoose');

/**
 * TranslationCache — persists Google Cloud Translation API results so the same English UI
 * string (e.g. "Manage Address", "Settings") is only ever billed and looked up once per target
 * language, no matter how many users/pages request it. Keyed by an MD5 hash of the source text
 * rather than the text itself, since Mongo's default index has a 1024-byte key size limit that a
 * raw long string could exceed.
 */
const translationCacheSchema = new mongoose.Schema({
  lang: {
    type: String,
    required: true
  },
  textHash: {
    type: String,
    required: true
  },
  sourceText: {
    type: String,
    required: true
  },
  translatedText: {
    type: String,
    required: true
  }
}, {
  timestamps: true
});

translationCacheSchema.index({ lang: 1, textHash: 1 }, { unique: true });

module.exports = mongoose.model('TranslationCache', translationCacheSchema);
