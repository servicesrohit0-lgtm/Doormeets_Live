const Booking = require('../models/Booking');
const Settings = require('../models/Settings');
const Transaction = require('../models/Transaction');
const Vendor = require('../models/Vendor');

/**
 * Split a platform margin into its GST component and net-of-GST profit.
 * gstIncluded=true: the margin figure is treated as already inclusive of GST (matches how
 * customer-facing prices are configured across this system — see PricingConfig.gstIncluded),
 * so GST is subtracted out to find the real net profit admin actually keeps.
 * gstIncluded=false: the margin is a pure pre-tax figure and GST is collected on top from the
 * customer separately, so the margin itself isn't reduced.
 */
const splitMarginGst = (grossMargin, gstPct, gstIncluded) => {
  const gst = parseFloat((grossMargin * (gstPct / 100)).toFixed(2));
  const net = gstIncluded ? parseFloat((grossMargin - gst).toFixed(2)) : grossMargin;
  return { gst, net };
};

/**
 * Centrally processes booking completion, computes commission & records transaction ledger entries.
 * @param {string} bookingId - Mongoose Booking ID.
 */
async function processBookingCompletion(bookingId) {
  try {
    console.log(`[CommissionService] Processing booking completion for: ${bookingId}`);
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      console.error(`[CommissionService] Booking not found: ${bookingId}`);
      return { success: false, message: 'Booking not found' };
    }

    if (booking.status !== 'completed') {
      console.log(`[CommissionService] Booking #${bookingId} is not completed (current status: ${booking.status}). Skipping commission processing.`);
      return { success: false, message: 'Booking is not completed' };
    }

    if (booking.commissionStatus && booking.commissionStatus !== 'none') {
      console.log(`[CommissionService] Booking #${bookingId} commission already processed.`);
      return { success: true, booking };
    }

    // 1. Load System Commission Rate from settings
    const settings = await Settings.findOne({ type: 'global' });
    const commissionPct = settings && settings.commissionPercentage !== undefined ? settings.commissionPercentage : 20;

    // 2. Determine base amount to calculate commission on. Prefer originalAmount (the pre-promo
    // total) so a promo discount can never bleed into vendor-share percentage math in the
    // fallback branches below — it must only ever reduce the platform's own margin, computed
    // separately at the end of this function. Bookings created before this field existed have no
    // originalAmount, so this falls through to finalAmount exactly as before — fully backward
    // compatible.
    const amount = Number(booking.originalAmount || booking.finalAmount || booking.basePrice || 0);

    // 3. Compute Splits (Use custom Price Matrix if configured, otherwise fallback to percentage split)
    let adminCommission = 0;
    let vendorShare = 0;
    // Admin's raw margin (before the platform's own GST on that margin), and what's left of
    // it after remitting that GST — kept distinct from adminCommission, which also folds in
    // the SGST/CGST/commission siphoned from the vendor's share.
    let adminMarginGross = 0;
    let adminMarginGst = 0;
    let adminMarginNet = 0;

    const VendorBill = require('../models/VendorBill');
    const bill = await VendorBill.findOne({ bookingId: booking._id });

    if (bill && bill.vendorTotalEarning !== undefined && bill.vendorTotalEarning !== null) {
      vendorShare = bill.vendorTotalEarning;
      adminCommission = bill.companyRevenue ?? parseFloat((amount - vendorShare).toFixed(2));
      console.log(`[CommissionService] Using VendorBill single source of truth: vendorShare=${vendorShare}, adminCommission=${adminCommission}`);
      // The bill already computed its own admin-margin GST split per service line (original +
      // every add-on, each through its own gst%/sgst%/cgst%/commission) — use that directly
      // instead of re-deriving it here with a blind 18% guess.
      if (bill.adminMarginGross !== undefined && bill.adminMarginGross !== null && bill.adminMarginGross > 0) {
        adminMarginGross = bill.adminMarginGross;
        adminMarginGst = bill.adminMarginGst || 0;
        adminMarginNet = bill.adminMarginNet || 0;
      } else {
        // Older bills generated before this breakdown existed — fall back to treating the
        // whole companyRevenue as the margin at the standard 18%.
        adminMarginGross = Math.max(0, adminCommission);
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, 18, true));
      }
    } else {
      let basePayout = 0;
      let acceptanceFee = 0;

      // Check Combo Package Payout / Options Group Payout in Service Model for ALL booked items!
      try {
        const Service = require('../models/Service');
        const serviceDoc = await Service.findById(booking.serviceId).select('serviceType packages serviceGroups').lean();
        if (serviceDoc && Array.isArray(booking.bookedItems)) {
          for (const bookedItem of booking.bookedItems) {
            const bookedTitle = bookedItem.card?.title;
            const qty = Number(bookedItem.quantity) || 1;
            if (bookedTitle) {
              let itemPayout = 0;
              let itemAcceptance = 0;
              
              // A. Check Option Groups first
              if (Array.isArray(serviceDoc.serviceGroups)) {
                for (const grp of serviceDoc.serviceGroups) {
                  if (Array.isArray(grp.items)) {
                    const matchedItem = grp.items.find(item => 
                      item.title === bookedTitle || 
                      bookedTitle.endsWith(` - ${item.title}`) || 
                      bookedTitle.includes(item.title) ||
                      item.title.includes(bookedTitle)
                    );
                    if (matchedItem) {
                      itemPayout = Number(matchedItem.vendorPayout) || 0;
                      itemAcceptance = Number(matchedItem.vendorAcceptanceFee) || 0;
                      break;
                    }
                  }
                }
              }
              
              // B. Check Combo Packages
              if (itemPayout === 0 && Array.isArray(serviceDoc.packages)) {
                const matchedPkg = serviceDoc.packages.find(pkg => 
                  pkg.title === bookedTitle || 
                  bookedTitle.endsWith(` - ${pkg.title}`) || 
                  bookedTitle.includes(pkg.title) ||
                  pkg.title.includes(bookedTitle)
                );
                if (matchedPkg) {
                  itemPayout = Number(matchedPkg.vendorPayout) || 0;
                  itemAcceptance = Number(matchedPkg.vendorAcceptanceFee) || 0;
                }
              }

              basePayout += itemPayout * qty;
              acceptanceFee += itemAcceptance * qty;
            }
          }
        }
      } catch (err) {
        console.error('[CommissionService] Error finding package vendor payout:', err);
      }

      const PricingConfig = require('../models/PricingConfig');
      let pricing = null;

      if (basePayout === 0 && booking.serviceId) {
        const pricings = await PricingConfig.find({ serviceId: booking.serviceId });
        if (pricings.length > 0) {
          if (booking.cityId) {
            pricing = pricings.find(p => p.cityId && String(p.cityId) === String(booking.cityId));
          }
          if (!pricing && booking.brandId) {
            pricing = pricings.find(p => p.brandId && String(p.brandId) === String(booking.brandId));
          }
          if (!pricing) {
            pricing = pricings.find(p => !p.cityId && !p.brandId) || pricings[0];
          }
        }
        if (pricing) {
          basePayout = pricing.vendorPayoutBase !== undefined && pricing.vendorPayoutBase !== null ? pricing.vendorPayoutBase : 0;
          acceptanceFee = pricing.vendorAcceptanceFee !== undefined && pricing.vendorAcceptanceFee !== null ? pricing.vendorAcceptanceFee : 0;
        }
      }

      // Fallback for acceptanceFee from Category if still 0
      if (acceptanceFee === 0 && booking.categoryId) {
        try {
          const Category = require('../models/Category');
          const cat = await Category.findById(booking.categoryId).select('minWalletBalance').lean();
          if (cat && cat.minWalletBalance > 0) {
            acceptanceFee = cat.minWalletBalance;
          }
        } catch (err) {
          // Leave acceptanceFee at 0 and continue; a lookup failure here must not
          // abort commission calculation, but it must not pass silently either.
          console.error('Category acceptanceFee lookup failed:', err);
        }
      }

      // If we have a basePayout resolved, calculate the exact matrix requested by user
      if (basePayout > 0) {
        let instantShare = 0;
        if (booking.bookingType === 'instant' && settings) {
          instantShare = settings.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
        }

        let partsPayout = 0;

        // Check if there is a generated VendorBill for this booking to aggregate addon prices
        try {
          const VendorServiceCatalog = require('../models/VendorServiceCatalog');
          const VendorPartsCatalog = require('../models/VendorPartsCatalog');

          if (bill) {
            // Add vendorPayoutBase for selected services
            if (bill.services && bill.services.length > 0) {
              const svcCatalogIds = bill.services.map(s => s.catalogId).filter(Boolean);
              const svcCatalogItems = await VendorServiceCatalog.find({ _id: { $in: svcCatalogIds } });
              const svcCatalogMap = {};
              svcCatalogItems.forEach(item => { svcCatalogMap[item._id.toString()] = item; });

              bill.services.forEach(s => {
                if (s.catalogId) {
                  const catalogItem = svcCatalogMap[s.catalogId.toString()];
                  if (catalogItem && catalogItem.vendorPayoutBase > 0) {
                    basePayout += catalogItem.vendorPayoutBase * (s.quantity || 1);
                  }
                }
              });
            }

            // Calculate vendorPayoutBase for selected parts (credited directly to partsPayout)
            if (bill.parts && bill.parts.length > 0) {
              const partCatalogIds = bill.parts.map(p => p.catalogId).filter(Boolean);
              const partCatalogItems = await VendorPartsCatalog.find({ _id: { $in: partCatalogIds } });
              const partCatalogMap = {};
              partCatalogItems.forEach(item => { partCatalogMap[item._id.toString()] = item; });

              bill.parts.forEach(p => {
                if (p.catalogId) {
                  const catalogItem = partCatalogMap[p.catalogId.toString()];
                  if (catalogItem && catalogItem.vendorPayoutBase > 0) {
                    partsPayout += catalogItem.vendorPayoutBase * (p.quantity || 1);
                  }
                }
              });
            }
          }
        } catch (err) {
          console.error('[CommissionService] Error aggregating addon prices:', err);
        }

        // Retrieve vendor level
        const vendorDoc = await Vendor.findById(booking.vendorId);
        const currentLevel = vendorDoc ? String(vendorDoc.currentLevel || '').toUpperCase() : 'L3';

        // Payout configuration
        const platformCommPct = pricing ? (pricing.platformCommission ?? 0) : 0;
        let levelCommPct = 20; // default L3
        if (currentLevel === 'L1') levelCommPct = pricing ? (pricing.l1Commission ?? 10) : 10;
        else if (currentLevel === 'L2') levelCommPct = pricing ? (pricing.l2Commission ?? 15) : 15;
        else if (currentLevel === 'L3') levelCommPct = pricing ? (pricing.l3Commission ?? 20) : 20;

        const sgstPct = pricing ? (pricing.vendorSgstPercentage ?? 2.5) : 2.5;
        const cgstPct = pricing ? (pricing.vendorCgstPercentage ?? 2.5) : 2.5;

        // Calculations on basePayout
        const platformCommissionAmount = basePayout * (platformCommPct / 100);
        const sgstAmount = basePayout * (sgstPct / 100);
        const cgstAmount = basePayout * (cgstPct / 100);

        // Level commission basis (after-tax base)
        const levelCommissionBasis = Math.max(0, basePayout - sgstAmount - cgstAmount - platformCommissionAmount);
        const levelCommissionAmount = levelCommissionBasis * (levelCommPct / 100);

        const baseVendorShare = Math.max(0, levelCommissionBasis - levelCommissionAmount);
        vendorShare = parseFloat((baseVendorShare + instantShare + partsPayout).toFixed(2));
        adminCommission = parseFloat((amount - vendorShare).toFixed(2));

        // Admin's own margin is customerPrice-equivalent minus the vendor's gross base payout
        // — BEFORE any of the vendor-side sgst/cgst/commission deductions above, which are the
        // vendor's own tax/commission obligations, not platform revenue subject to this GST.
        // Also subtract `instantShare` — `amount` already includes the full instant markup, and
        // vendorShare above already paid the vendor their `instantShare` cut of it; without this
        // subtraction here too, that same money was being counted as admin's margin AND handed
        // to the vendor at the same time (adminMarginGross + vendorShare exceeded `amount`).
        const gstPctForMargin = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const gstIncludedForMargin = pricing ? (pricing.gstIncluded !== false) : true;
        adminMarginGross = Math.max(0, parseFloat((amount - basePayout - instantShare).toFixed(2)));
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, gstPctForMargin, gstIncludedForMargin));
      } else if (booking.bookingType === 'instant' && settings) {
        const markupFee = settings.instantBookingMarkup !== undefined ? settings.instantBookingMarkup : 99;
        const vendorMarkupShare = settings.instantBookingVendorShare !== undefined ? settings.instantBookingVendorShare : 50;
        const adminMarkupShare = Math.max(0, markupFee - vendorMarkupShare);

        const baseForCommission = Math.max(0, amount - markupFee);
        const baseAdminCommission = parseFloat(((baseForCommission * commissionPct) / 100).toFixed(2));
        const baseVendorShare = parseFloat((baseForCommission - baseAdminCommission).toFixed(2));

        adminCommission = parseFloat((baseAdminCommission + adminMarkupShare).toFixed(2));
        vendorShare = parseFloat((baseVendorShare + vendorMarkupShare).toFixed(2));

        // No explicit vendorPayoutBase in this fallback — admin's whole commission is the margin.
        const instantGstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const instantGstIncluded = pricing ? (pricing.gstIncluded !== false) : true;
        adminMarginGross = Math.max(0, adminCommission);
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, instantGstPct, instantGstIncluded));
      } else {
        adminCommission = parseFloat(((amount * commissionPct) / 100).toFixed(2));
        vendorShare = parseFloat((amount - adminCommission).toFixed(2));

        const fallbackGstPct = pricing ? Number(pricing.gstPercentage ?? 18) : 18;
        const fallbackGstIncluded = pricing ? (pricing.gstIncluded !== false) : true;
        adminMarginGross = Math.max(0, adminCommission);
        ({ gst: adminMarginGst, net: adminMarginNet } = splitMarginGst(adminMarginGross, fallbackGstPct, fallbackGstIncluded));
      }
    }

    booking.totalAmount = amount;
    booking.adminCommission = adminCommission;
    booking.adminMarginGross = adminMarginGross;
    booking.adminMarginGst = adminMarginGst;
    booking.adminMarginNet = adminMarginNet;
    booking.vendorShare = vendorShare;

    // Promo Discount and Loyalty Points Redemption are both Platform Marketing Expense. Applied
    // HERE, once, centrally — after vendorShare/adminMarginNet have already been computed above
    // (against `amount`, which prefers booking.originalAmount — a total that already excludes
    // both discount types, see userBookingController.js) without any awareness of either
    // discount — so they can only ever reduce the platform's own profit, never vendor earnings,
    // never GST, never the commission calculation itself.
    const promoDiscountAmount = Number(booking.promoDiscountAmount) || 0;
    const loyaltyDiscountAmount = Number(booking.loyaltyDiscountAmount) || 0;
    booking.platformCommission = adminMarginNet;
    booking.platformProfit = parseFloat((adminMarginNet - promoDiscountAmount - loyaltyDiscountAmount).toFixed(2));

    // 4. Map paymentMethod and set status values
    const originalMethod = (booking.paymentMethod || '').toLowerCase();
    const isCash = ['cash', 'pay_at_home', 'cash collected', 'hand_to_hand'].includes(originalMethod);

    if (isCash) {
      booking.paymentMethod = 'cash';
      booking.paymentStatus = 'completed';
      booking.commissionStatus = 'pending';
    } else {
      booking.paymentMethod = 'online';
      booking.paymentStatus = 'completed';
      booking.commissionStatus = 'received';
    }

    await booking.save();

    // 5. Create Ledger Transaction entry
    const vendorId = booking.vendorId || null;
    const type = isCash ? 'cash_collection' : 'online_collection';

    await Transaction.create({
      userId: booking.userId || null,
      vendorId: vendorId,
      bookingId: booking._id,
      zoneId: booking.zoneId || null,
      amount: amount,
      type: type,
      status: 'completed',
      paymentMethod: isCash ? 'cash' : 'online',
      description: `${isCash ? 'Cash' : 'Online'} payment collection of ₹${amount} recorded for booking #${booking.bookingNumber}`,
      metadata: {
        adminCommission,
        adminMarginGross,
        adminMarginGst,
        adminMarginNet,
        vendorShare,
        commissionPercentage: commissionPct
      }
    });

    // 6. Update Vendor's wallet balance (Sole source of wallet updates now!)
    if (vendorId) {
      const vendor = await Vendor.findById(vendorId);
      if (vendor) {
        if (!vendor.wallet) {
          vendor.wallet = { dues: 0, earnings: 0, totalCashCollected: 0, totalWithdrawn: 0, totalSettled: 0, cashLimit: 10000, credits: 0 };
        }
        
        if (isCash) {
          // Cash booking: dues increase by total amount, credits increase by vendorShare / 10
          vendor.wallet.dues = parseFloat(((vendor.wallet.dues || 0) + amount).toFixed(2));
          vendor.wallet.credits = parseFloat(((vendor.wallet.credits || 0) + (vendorShare / 10)).toFixed(2));
          vendor.wallet.totalCashCollected = parseFloat(((vendor.wallet.totalCashCollected || 0) + amount).toFixed(2));
        } else {
          // Online booking: only credits increase by vendorShare / 10 (no dues change)
          vendor.wallet.credits = parseFloat(((vendor.wallet.credits || 0) + (vendorShare / 10)).toFixed(2));
        }
        // Sync earnings value as well (credits * 10)
        vendor.wallet.earnings = parseFloat((vendor.wallet.credits * 10).toFixed(2));

        // Block checks
        const netOwed = (vendor.wallet.dues || 0) - (vendor.wallet.earnings || 0);
        const cashLimit = vendor.wallet.cashLimit || 10000;
        if (netOwed > cashLimit) {
          vendor.wallet.isBlocked = true;
          vendor.wallet.blockedAt = new Date();
          vendor.wallet.blockReason = `Cash limit exceeded. Net owed: ₹${netOwed.toFixed(2)}, Limit: ₹${cashLimit}`;
          
          // Notify admins
          try {
            const { createNotification } = require('../notificationControllers/notificationController');
            const Admin = require('../models/Admin');
            const admins = await Admin.find({ isActive: true }).select('_id');
            for (const admin of admins) {
              await createNotification({
                adminId: admin._id,
                type: 'vendor_cash_limit_exceeded',
                title: '⚠️ Cash Limit Exceeded',
                message: `${vendor.businessName || vendor.name} exceeded cash limit! Net owed: ₹${netOwed.toFixed(2)}, Limit: ₹${cashLimit}`,
                relatedId: vendor._id,
                relatedType: 'vendor',
                data: {
                  vendorId: vendor._id,
                  vendorName: vendor.businessName || vendor.name,
                  netOwed,
                  cashLimit
                },
                pushData: {
                  type: 'admin_alert',
                  link: '/admin/settlements'
                }
              });
            }
          } catch (notifyErr) {
            console.error('[CommissionService] Failed to notify admins about cash limit block:', notifyErr);
          }
        }

        await vendor.save();
        console.log(`[CommissionService] Updated wallet for Vendor ${vendorId}. Dues: ${vendor.wallet.dues}, Credits: ${vendor.wallet.credits}`);
      }
    }

    // 7. Create earnings credit transaction for ledger visibility
    if (vendorId && vendorShare > 0) {
      await Transaction.create({
        vendorId: vendorId,
        bookingId: booking._id,
        zoneId: booking.zoneId || null,
        amount: vendorShare,
        type: 'earnings_credit',
        status: 'completed',
        paymentMethod: 'system',
        description: `Earnings ₹${vendorShare} credited for booking #${booking.bookingNumber}`,
        metadata: {
          type: 'earnings_increase',
          vendorShare
        }
      });
    }

    console.log(`[CommissionService] Booking #${booking.bookingNumber} completed successfully. Cash=${isCash}, Commission=${adminCommission}, VendorShare=${vendorShare}`);
    return { success: true, booking };
  } catch (error) {
    console.error('[CommissionService] Completion processing failed:', error);
    return { success: false, error: error.message };
  }
}

module.exports = {
  processBookingCompletion
};
