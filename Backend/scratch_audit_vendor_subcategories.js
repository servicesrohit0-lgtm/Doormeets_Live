/**
 * Reports which vendors would stop receiving bookings now that an empty
 * vendor.subCategories no longer means "all sub-categories".
 *
 *   node scratch_audit_vendor_subcategories.js         report only
 *   node scratch_audit_vendor_subcategories.js --fix   grant every sub-category under each
 *                                                      vendor's assigned categories, which is
 *                                                      what signup does and what the old
 *                                                      "empty = all" query effectively meant
 */
require('dotenv').config();
const mongoose = require('mongoose');

/**
 * SRV lookups (mongodb+srv://) are blocked in some shells, so fall back to the resolved shard
 * hosts the running server already reports connecting to.
 */
const directUri = (srvUri) => {
  const m = srvUri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@([^/]+)\/([^?]*)/);
  if (!m) return null;
  const [, user, pass, host, db] = m;
  const sub = host.split('.').slice(1).join('.');
  const hosts = [0, 1, 2].map((i) => `ac-pavizhw-shard-00-0${i}.${sub}:27017`).join(',');
  return `mongodb://${user}:${pass}@${hosts}/${db}?ssl=true&authSource=admin&retryWrites=true&w=majority`;
};

const connect = async () => {
  const uri = process.env.MONGODB_URI;
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  } catch (err) {
    if (err.code !== 'ECONNREFUSED' && !/querySrv/.test(err.message)) throw err;
    console.log('SRV lookup blocked, retrying against shard hosts directly...');
    await mongoose.connect(directUri(uri), { serverSelectionTimeoutMS: 15000 });
  }
};

const run = async () => {
  await connect();

  const Vendor = require('./models/Vendor');
  const SubCategory = require('./models/SubCategory');

  const notDeleted = { isDeleted: { $ne: true } };
  const hasCategory = {
    $or: [
      { service: { $exists: true, $not: { $size: 0 } } },
      { categories: { $exists: true, $not: { $size: 0 } } }
    ]
  };
  const emptySubs = {
    $or: [
      { subCategories: { $exists: false } },
      { subCategories: { $size: 0 } }
    ]
  };

  const [total, withCategory, affected, affectedLive] = await Promise.all([
    Vendor.countDocuments(notDeleted),
    Vendor.countDocuments({ ...notDeleted, ...hasCategory }),
    Vendor.countDocuments({ $and: [notDeleted, hasCategory, emptySubs] }),
    Vendor.countDocuments({
      $and: [notDeleted, hasCategory, emptySubs],
      approvalStatus: 'approved',
      isActive: true
    })
  ]);

  // `categories` is a legacy duplicate of `service` and vendor matching reads BOTH, so a
  // category left behind on one of them keeps sending the vendor work an admin thought they
  // had removed. updateVendor only ever wrote `service` until now.
  const allVendors = await Vendor.find(notDeleted).select('name businessName service categories').lean();
  const drifted = allVendors.filter((v) => {
    const a = new Set((v.service || []).map(String));
    const b = new Set((v.categories || []).map(String));
    return a.size !== b.size || [...a].some((x) => !b.has(x));
  });

  console.log('\n=== service vs categories drift ===');
  console.log(`Vendors where the two lists disagree: ${drifted.length}`);
  drifted.forEach((v) => {
    console.log(`  ${v._id}  ${(v.businessName || v.name || 'unnamed').padEnd(28)}`);
    console.log(`     service:    [${(v.service || []).join(', ')}]`);
    console.log(`     categories: [${(v.categories || []).join(', ')}]`);
  });

  console.log('\n=== Vendor sub-category coverage ===');
  console.log(`Total vendors (not deleted):        ${total}`);
  console.log(`  ...with at least one category:    ${withCategory}`);
  console.log(`  ...of those, EMPTY subCategories:  ${affected}   <-- would stop receiving bookings`);
  console.log(`  ...of those, approved AND active:  ${affectedLive}   <-- live impact`);

  if (affected === 0) {
    console.log('\nNo vendors affected. Safe to deploy.\n');
    await mongoose.disconnect();
    return;
  }

  const rows = await Vendor.find({ $and: [notDeleted, hasCategory, emptySubs] })
    .select('name businessName phone approvalStatus isActive service categories')
    .lean();

  console.log('\nAffected vendors:');
  rows.forEach((v) => {
    const cats = [...new Set([...(v.service || []), ...(v.categories || [])])];
    console.log(
      `  ${v._id}  ${(v.businessName || v.name || 'unnamed').padEnd(28)} ` +
      `${(v.approvalStatus || '?').padEnd(10)} active=${v.isActive !== false}  categories=${cats.length}`
    );
  });

  // What a backfill would assign: every sub-category under each vendor's categories, which is
  // exactly what signup does. Reported so the fix can be judged before it is applied.
  const catIds = new Set();
  rows.forEach((v) => {
    [...(v.service || []), ...(v.categories || [])].forEach((c) => {
      if (/^[0-9a-fA-F]{24}$/.test(String(c))) catIds.add(String(c));
    });
  });

  const subs = await SubCategory.find({ categoryId: { $in: [...catIds] } })
    .select('categoryId title')
    .lean();

  const byCat = subs.reduce((acc, s) => {
    const k = s.categoryId.toString();
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});

  console.log('\nSub-categories available per assigned category (what a backfill would grant):');
  Object.entries(byCat).forEach(([cat, n]) => console.log(`  ${cat}: ${n}`));

  const titleOnly = rows.filter((v) =>
    [...(v.service || []), ...(v.categories || [])].some((c) => !/^[0-9a-fA-F]{24}$/.test(String(c)))
  );
  if (titleOnly.length > 0) {
    console.log(`\nNOTE: ${titleOnly.length} affected vendor(s) store categories as TITLES, not ids —`);
    console.log('      resolved by title below.');
  }

  if (!process.argv.includes('--fix')) {
    console.log('\nRun with --fix to grant these vendors their categories\' sub-categories.\n');
    await mongoose.disconnect();
    return;
  }

  const Category = require('./models/Category');
  const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  console.log('\nApplying fix...');
  for (const v of rows) {
    const raw = [...new Set([...(v.service || []), ...(v.categories || [])].map(String))];
    const catIdList = raw.filter((c) => /^[0-9a-fA-F]{24}$/.test(c));
    const catTitles = raw.filter((c) => !/^[0-9a-fA-F]{24}$/.test(c));

    const or = [];
    if (catIdList.length) or.push({ _id: { $in: catIdList } });
    if (catTitles.length) {
      or.push({ title: { $in: catTitles.map((t) => new RegExp(`^${escapeRegex(t.trim())}$`, 'i')) } });
    }
    if (!or.length) continue;

    const cats = await Category.find({ $or: or }).select('_id').lean();
    const granted = await SubCategory.find({ categoryId: { $in: cats.map((c) => c._id) } })
      .select('_id')
      .lean();

    if (granted.length === 0) {
      console.log(`  ${v.businessName || v.name}: no sub-categories exist under their categories — skipped`);
      continue;
    }

    await Vendor.updateOne(
      { _id: v._id },
      { $set: { subCategories: granted.map((s) => s._id.toString()) } }
    );
    console.log(`  ${v.businessName || v.name}: granted ${granted.length} sub-categories`);
  }

  console.log('Done.\n');
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error('Audit failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
