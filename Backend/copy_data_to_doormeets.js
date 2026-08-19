/**
 * Copy all data from First URI (default DB) → Second URI (Doormeets DB)
 * 
 * - No data is removed from the source (first URI).
 * - Existing data in the destination is preserved; duplicates are skipped.
 * - Uses Google DNS (8.8.8.8) to resolve SRV records since local DNS fails.
 */

const dns = require('dns');

// Force Node.js to use Google Public DNS for all lookups
// (The system's default DNS refuses SRV queries)
const resolver = new dns.Resolver();
resolver.setServers(['8.8.8.8', '8.8.4.4']);

// Patch callback API
dns.resolveSrv = resolver.resolveSrv.bind(resolver);
dns.resolveTxt = resolver.resolveTxt.bind(resolver);
dns.resolve4   = resolver.resolve4.bind(resolver);
dns.resolve     = resolver.resolve.bind(resolver);

// Patch promises API (MongoDB driver uses dns.promises internally)
const { promisify } = require('util');
dns.promises.resolveSrv = promisify(resolver.resolveSrv.bind(resolver));
dns.promises.resolveTxt = promisify(resolver.resolveTxt.bind(resolver));
dns.promises.resolve4   = promisify(resolver.resolve4.bind(resolver));
dns.promises.resolve    = promisify(resolver.resolve.bind(resolver));

const { MongoClient } = require('mongodb');

// ── URIs ────────────────────────────────────────────────────────────────
const SOURCE_URI = 'mongodb+srv://servicesrohit0_db_user:7FVii88EOy3OeSLj@doormeets.y9whpis.mongodb.net/?appName=Doormeets';
const DEST_URI   = 'mongodb+srv://servicesrohit0_db_user:7FVii88EOy3OeSLj@doormeets.y9whpis.mongodb.net/Doormeets?appName=Doormeets';

async function main() {
  let sourceClient, destClient;

  try {
    // ── Connect to both ────────────────────────────────────────────────
    console.log('🔗 Connecting to SOURCE database...');
    sourceClient = new MongoClient(SOURCE_URI);
    await sourceClient.connect();
    console.log('✅ SOURCE connected!');

    console.log('🔗 Connecting to DESTINATION database...');
    destClient = new MongoClient(DEST_URI);
    await destClient.connect();
    console.log('✅ DESTINATION connected!');

    // When no DB name is in the URI, the default database is "test"
    const sourceDb = sourceClient.db();          // default db (usually "test")
    const destDb   = destClient.db('Doormeets'); // explicitly "Doormeets"

    const sourceDbName = sourceDb.databaseName;
    const destDbName   = destDb.databaseName;
    console.log(`\n📂 SOURCE database: "${sourceDbName}"`);
    console.log(`📂 DESTINATION database: "${destDbName}"`);

    // Safety check – don't copy a database onto itself
    if (sourceDbName === destDbName) {
      console.log('\n⚠️  Source and destination are the SAME database. Nothing to copy.');
      return;
    }

    // ── List all collections in source ─────────────────────────────────
    const collections = await sourceDb.listCollections().toArray();

    if (collections.length === 0) {
      console.log('\n⚠️  No collections found in the source database. Nothing to copy.');
      return;
    }

    console.log(`\n📋 Found ${collections.length} collection(s) in source database:\n`);
    collections.forEach((c, i) => console.log(`   ${i + 1}. ${c.name}`));

    // ── Copy each collection ───────────────────────────────────────────
    let totalDocsCopied = 0;
    let totalDocsSkipped = 0;

    for (const collInfo of collections) {
      const collName = collInfo.name;

      // Skip system collections
      if (collName.startsWith('system.')) {
        console.log(`\n⏭️  Skipping system collection: ${collName}`);
        continue;
      }

      const sourceColl = sourceDb.collection(collName);
      const destColl   = destDb.collection(collName);

      const docCount = await sourceColl.countDocuments();
      console.log(`\n📦 Collection: "${collName}" — ${docCount} document(s) in source`);

      if (docCount === 0) {
        console.log(`   ⏭️  No documents to copy.`);
        continue;
      }

      // Copy indexes first (skip _id index which is auto-created)
      try {
        const indexes = await sourceColl.indexes();
        for (const idx of indexes) {
          if (idx.name === '_id_') continue;
          try {
            const { key, ...options } = idx;
            delete options.v;
            delete options.ns;
            await destColl.createIndex(key, options);
            console.log(`   📎 Index "${idx.name}" created/ensured.`);
          } catch (idxErr) {
            if (idxErr.code === 85 || idxErr.code === 86) {
              console.log(`   📎 Index "${idx.name}" already exists (compatible).`);
            } else {
              console.log(`   ⚠️  Index "${idx.name}" error: ${idxErr.message}`);
            }
          }
        }
      } catch (indexErr) {
        console.log(`   ⚠️  Could not copy indexes: ${indexErr.message}`);
      }

      // Batch copy documents (1000 at a time)
      const BATCH_SIZE = 1000;
      const cursor = sourceColl.find({});
      let batch = [];
      let copied = 0;
      let skipped = 0;

      while (await cursor.hasNext()) {
        const doc = await cursor.next();
        batch.push(doc);

        if (batch.length >= BATCH_SIZE) {
          const result = await insertBatch(destColl, batch);
          copied += result.inserted;
          skipped += result.skipped;
          batch = [];
        }
      }

      // Insert remaining docs
      if (batch.length > 0) {
        const result = await insertBatch(destColl, batch);
        copied += result.inserted;
        skipped += result.skipped;
      }

      console.log(`   ✅ Copied: ${copied} | Skipped (already exist): ${skipped}`);
      totalDocsCopied += copied;
      totalDocsSkipped += skipped;
    }

    // ── Summary ────────────────────────────────────────────────────────
    console.log('\n' + '═'.repeat(60));
    console.log('📊 MIGRATION SUMMARY');
    console.log('═'.repeat(60));
    console.log(`   Source DB:        "${sourceDbName}"`);
    console.log(`   Destination DB:   "${destDbName}"`);
    console.log(`   Collections:      ${collections.length}`);
    console.log(`   Documents copied: ${totalDocsCopied}`);
    console.log(`   Documents skipped (duplicates): ${totalDocsSkipped}`);
    console.log(`   Source data:      ✅ UNTOUCHED (nothing removed)`);
    console.log('═'.repeat(60));
    console.log('\n✅ Done! All data has been copied successfully.');

  } catch (err) {
    console.error('\n❌ Error:', err.message);
    console.error(err.stack);
    process.exit(1);
  } finally {
    if (sourceClient) await sourceClient.close();
    if (destClient) await destClient.close();
  }
}

/**
 * Insert a batch of documents into the destination collection.
 * Uses ordered:false so that duplicate _id errors don't stop the batch.
 */
async function insertBatch(destColl, docs) {
  let inserted = 0;
  let skipped = 0;

  try {
    const result = await destColl.insertMany(docs, { ordered: false });
    inserted = result.insertedCount;
  } catch (err) {
    if (err.code === 11000) {
      inserted = err.result?.nInserted ?? err.insertedCount ?? 0;
      skipped = docs.length - inserted;
    } else {
      throw err;
    }
  }

  return { inserted, skipped };
}

main();
