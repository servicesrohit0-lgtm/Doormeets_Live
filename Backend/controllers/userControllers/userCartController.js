const Cart = require('../../models/Cart');
const Service = require('../../models/Service');
const { validationResult } = require('express-validator');

/**
 * Get user's cart
 */
const getUserCart = async (req, res) => {
  try {
    const userId = req.user.id;

    let cart = await Cart.findOne({ userId }).populate('items.serviceId', 'title iconUrl slug codAdvanceAmount codEnabled packages').populate('items.categoryId', 'title slug minCartAmount minCartServiceCharge');

    if (!cart) {
      // Create empty cart if doesn't exist
      cart = await Cart.create({ userId, items: [] });
    }

    res.status(200).json({
      success: true,
      data: cart.items || []
    });
  } catch (error) {
    console.error('Get user cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch cart. Please try again.'
    });
  }
};

/**
 * Add item to cart
 */
const addToCart = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const {
      serviceId,
      categoryId,
      title,
      description,
      icon,
      category,
      price,
      originalPrice,
      unitPrice,
      serviceCount,
      rating,
      reviews,
      vendorId,
      sectionTitle, // Brand name
      sectionIcon,  // Brand logo URL
      card,          // Card details snapshot
      isPriceDisclosed,
      dynamicFields,
      // Which Service.variants[] the customer picked, and their per-variant quantity (e.g. "2x
      // Power switch"). This was accepted by the frontend for years but never read here, so a
      // customized-items selection always saved as an empty array — losing the detail that
      // should show on the cart line, and losing the variant identity commissionService needs
      // to match the correct Pricing Matrix row for vendor payout.
      selectedVariants,
      // Same story: the Cart schema has had a field for these since the multi-visit cart timeline
      // was built, but this handler never saved them, so `item.serviceType === 'multi_visit'`
      // could never be true on a stored cart item and that timeline never had a chance to render.
      serviceType,
      isConsultation,
      workflow,
      // See Cart.js — recorded so a later add for the SAME service can tell this line apart from
      // a whole-package selection without re-matching titles against the service's current data.
      isGroupSubItem,
      // IMAGE_CONSULTANT (serviceType 'image_base') only — see Cart.js for the schema.
      selectedConsultantProducts,
      customerUploadedImages
    } = req.body;

    console.log(`[AddToCart] Request details - Title: ${title}, Section: ${sectionTitle}`);

    // Verify service exists (only if serviceId is provided)
    let service = null;
    if (serviceId) {
      service = await Service.findById(serviceId);
      
      if (!service) {
        try {
          const PaintProduct = require('../../models/PaintProduct');
          service = await PaintProduct.findById(serviceId);
        } catch (e) {
          console.error("PaintProduct fallback error:", e);
        }
      }

      if (!service) {
        return res.status(404).json({
          success: false,
          message: 'Service not found'
        });
      }
    }

    // Read -> modify items[] -> save() is a classic lost-update race: two adds fired close
    // together (add an item, then immediately navigate to a different service and add that one
    // too) can both read the cart before either has saved, and the second save then overwrites
    // the first item with no idea it ever existed. optimisticConcurrency (see Cart.js) makes a
    // stale save() throw a VersionError instead of silently clobbering; retry re-reads the
    // now-current cart and reapplies the same change on top of it.
    const MAX_RETRIES = 5;
    let cart = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      cart = await Cart.findOne({ userId });

      if (!cart) {
        try {
          cart = await Cart.create({ userId, items: [] });
        } catch (createErr) {
          // Two concurrent first-ever adds can both find no cart and both try to create one —
          // the userId unique index makes the loser's create() throw a duplicate-key error, not
          // silently corrupt anything. Just re-read the winner's cart and carry on.
          if (createErr.code === 11000) {
            cart = await Cart.findOne({ userId });
          } else {
            throw createErr;
          }
        }
      }

      console.log(`[AddToCart] User: ${userId}, Cart Found: ${!!cart}, Attempt: ${attempt}`);

      // Check if item already exists in cart
      const existingItemIndex = cart.items.findIndex(
        item => item.title === title && (!serviceId || item.serviceId?.toString() === serviceId)
      );

      if (existingItemIndex !== -1) {
        // Update quantity and price details if item exists
        const existingItem = cart.items[existingItemIndex];
        // MINUTE_BASED: one line per service, and a different duration REPLACES it (a booking is for
        // one duration) instead of merging — merging added the quantities and re-priced the old
        // duration at the new one's price. Adding the SAME duration again still just adds quantity.
        const isMinuteBased = (serviceType || existingItem.serviceType) === 'minute_base';
        const sameDuration = !isMinuteBased || String(existingItem.card?.duration || '') === String(card?.duration || '');
        const newCount = sameDuration
          ? (existingItem.serviceCount || 1) + (serviceCount || 1)
          : (serviceCount || 1);
        const newUnitPrice = unitPrice || price || existingItem.unitPrice;
        const newPrice = newUnitPrice * newCount;

        cart.items[existingItemIndex].serviceCount = newCount;
        cart.items[existingItemIndex].unitPrice = newUnitPrice;
        cart.items[existingItemIndex].price = newPrice;

        if (originalPrice) {
          cart.items[existingItemIndex].originalPrice = originalPrice;
        }
        if (card) {
          cart.items[existingItemIndex].card = {
            ...cart.items[existingItemIndex].card,
            ...card,
            price: newUnitPrice,
            originalPrice: originalPrice || card.originalPrice
          };
        }
        if (dynamicFields) {
          cart.items[existingItemIndex].dynamicFields = dynamicFields;
        }
        // A resubmit always carries the customer's WHOLE current selection (every variant picked
        // on the page right now, not a delta) — see handleAdd/handleAddSubItem in
        // PremiumServiceDetailPage. So this always overwrites rather than merges: keeping the OLD
        // selectedVariants here is what let a re-picked variant/quantity silently stay invisible
        // after the first add.
        if (Array.isArray(selectedVariants)) {
          cart.items[existingItemIndex].selectedVariants = selectedVariants;
        }
        // Same resubmit-carries-the-whole-selection logic as selectedVariants above.
        if (Array.isArray(selectedConsultantProducts)) {
          cart.items[existingItemIndex].selectedConsultantProducts = selectedConsultantProducts;
        }
        if (Array.isArray(customerUploadedImages)) {
          cart.items[existingItemIndex].customerUploadedImages = customerUploadedImages;
        }
        cart.items[existingItemIndex].isConsultation = isConsultation === true || serviceType === 'image_base';
      } else {
        // Add new item
        const newItem = {
          title,
          description: description || '',
          icon: icon || '',
          category: category || 'Service',
          price: price || unitPrice || 0,
          originalPrice: originalPrice || null,
          unitPrice: unitPrice || price || 0,
          serviceCount: serviceCount || 1,
          // Real admin-set values only — never fabricate a placeholder rating/review count that
          // makes every service look identically "4.8 (10k+)" regardless of whether anyone
          // actually rated it.
          rating: rating || null,
          reviews: reviews || null,
          vendorId: vendorId || null,
          sectionTitle: sectionTitle || '',
          sectionIcon: sectionIcon || null,
          card: card || null,
          isPriceDisclosed: isPriceDisclosed !== undefined ? isPriceDisclosed : true,
          dynamicFields: dynamicFields || [],
          selectedVariants: Array.isArray(selectedVariants) ? selectedVariants : [],
          serviceType: serviceType || 'package_base',
          isConsultation: isConsultation === true || serviceType === 'image_base',
          workflow: workflow || null,
          isGroupSubItem: isGroupSubItem === true,
          selectedConsultantProducts: Array.isArray(selectedConsultantProducts) ? selectedConsultantProducts : [],
          customerUploadedImages: Array.isArray(customerUploadedImages) ? customerUploadedImages : []
        };

        // Only add serviceId and categoryId if they are provided
        if (serviceId) newItem.serviceId = serviceId;
        if (categoryId) newItem.categoryId = categoryId;

        console.log(`[AddToCart] Adding new item: ${title}`);
        cart.items.push(newItem);
      }

      try {
        await cart.save();
        console.log(`[AddToCart] Cart saved. Total items: ${cart.items.length}`);
        break;
      } catch (saveErr) {
        const isVersionConflict = saveErr.name === 'VersionError' || saveErr.name === 'MongoServerError' && saveErr.code === 11000;
        if (isVersionConflict && attempt < MAX_RETRIES) {
          console.warn(`[AddToCart] Version conflict on attempt ${attempt}, retrying...`);
          continue;
        }
        throw saveErr;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Item added to cart',
      data: cart.items
    });
  } catch (error) {
    console.error('Add to cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add item to cart. Please try again.'
    });
  }
};

/**
 * Update cart item quantity
 */
const updateCartItem = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { itemId } = req.params;
    const { serviceCount } = req.body;

    if (serviceCount < 1) {
      return res.status(400).json({
        success: false,
        message: 'Quantity must be at least 1'
      });
    }

    // See addToCart for why this retries on VersionError (Cart.js has optimisticConcurrency on):
    // a rapid double-tap on the quantity stepper can fire two updateCartItem calls that both
    // read the cart before either saves.
    const MAX_RETRIES = 5;
    let cart = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      cart = await Cart.findOne({ userId });
      if (!cart) {
        return res.status(404).json({
          success: false,
          message: 'Cart not found'
        });
      }

      const item = cart.items.id(itemId);
      if (!item) {
        return res.status(404).json({
          success: false,
          message: 'Item not found in cart'
        });
      }

      item.serviceCount = serviceCount;
      item.price = item.unitPrice * serviceCount;

      try {
        await cart.save();
        break;
      } catch (saveErr) {
        if (saveErr.name === 'VersionError' && attempt < MAX_RETRIES) {
          continue;
        }
        throw saveErr;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Cart item updated',
      data: cart.items
    });
  } catch (error) {
    console.error('Update cart item error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update cart item. Please try again.'
    });
  }
};

/**
 * Remove item from cart
 */
const removeFromCart = async (req, res) => {
  try {
    const userId = req.user.id;
    const { itemId } = req.params;

    const MAX_RETRIES = 5;
    let cart = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      cart = await Cart.findOne({ userId });
      if (!cart) {
        return res.status(404).json({
          success: false,
          message: 'Cart not found'
        });
      }

      cart.items = cart.items.filter(item => item._id.toString() !== itemId);

      try {
        await cart.save();
        break;
      } catch (saveErr) {
        if (saveErr.name === 'VersionError' && attempt < MAX_RETRIES) {
          continue;
        }
        throw saveErr;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Item removed from cart',
      data: cart.items
    });
  } catch (error) {
    console.error('Remove from cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove item from cart. Please try again.'
    });
  }
};

/**
 * Clear cart (remove all items)
 */
const clearCart = async (req, res) => {
  try {
    const userId = req.user.id;

    const MAX_RETRIES = 5;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const cart = await Cart.findOne({ userId });
      if (!cart) {
        return res.status(404).json({
          success: false,
          message: 'Cart not found'
        });
      }

      cart.items = [];

      try {
        await cart.save();
        break;
      } catch (saveErr) {
        if (saveErr.name === 'VersionError' && attempt < MAX_RETRIES) {
          continue;
        }
        throw saveErr;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Cart cleared',
      data: []
    });
  } catch (error) {
    console.error('Clear cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to clear cart. Please try again.'
    });
  }
};

/**
 * Remove every cart line belonging to one service — used when the customer swaps their
 * selection for a service (a package for individual items, or vice versa). Done as a single
 * filter+save so multiple lines for the same service are removed atomically; looping individual
 * removeFromCart calls in parallel from the client would race, since each read-modify-save round
 * trip works off whatever cart state it happened to fetch, and a later save can silently undo an
 * earlier one.
 */
const removeServiceItems = async (req, res) => {
  try {
    const userId = req.user.id;
    const { serviceId } = req.params;

    // Cart.js now has optimisticConcurrency on, so a save() that races against another cart
    // mutation (e.g. this running right before an addToCart for a different service) throws
    // VersionError instead of silently overwriting it — retry re-reads and reapplies rather than
    // surfacing that as a hard failure to the customer.
    const MAX_RETRIES = 5;
    let cart = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      cart = await Cart.findOne({ userId });
      if (!cart) {
        return res.status(404).json({ success: false, message: 'Cart not found' });
      }

      cart.items = cart.items.filter((item) => {
        const itemServiceId = (item.serviceId && typeof item.serviceId === 'object')
          ? (item.serviceId._id || item.serviceId.id)
          : item.serviceId;
        return String(itemServiceId) !== String(serviceId);
      });

      try {
        await cart.save();
        break;
      } catch (saveErr) {
        if (saveErr.name === 'VersionError' && attempt < MAX_RETRIES) {
          continue;
        }
        throw saveErr;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Service items removed from cart',
      data: cart.items
    });
  } catch (error) {
    console.error('Remove service items error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove service items. Please try again.' });
  }
};

/**
 * Remove items by category
 */
const removeCategoryItems = async (req, res) => {
  try {
    const userId = req.user.id;
    const { category } = req.params;

    const MAX_RETRIES = 5;
    let cart = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      cart = await Cart.findOne({ userId });
      if (!cart) {
        return res.status(404).json({
          success: false,
          message: 'Cart not found'
        });
      }

      cart.items = cart.items.filter(item => item.category !== category);

      try {
        await cart.save();
        break;
      } catch (saveErr) {
        if (saveErr.name === 'VersionError' && attempt < MAX_RETRIES) {
          continue;
        }
        throw saveErr;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Category items removed from cart',
      data: cart.items
    });
  } catch (error) {
    console.error('Remove category items error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove category items. Please try again.'
    });
  }
};

module.exports = {
  getUserCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
  removeCategoryItems,
  removeServiceItems
};
