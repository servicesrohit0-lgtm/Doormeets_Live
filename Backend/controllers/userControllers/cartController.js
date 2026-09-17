const Cart = require('../../models/Cart');
const Service = require('../../models/UserService');

/**
 * Get user's cart
 */
const getCart = async (req, res) => {
  try {
    const userId = req.user.id;

    let cart = await Cart.findOne({ userId }).populate('items.serviceId', 'title iconUrl basePrice discountPrice codAdvanceAmount codEnabled packages');

    if (!cart) {
      // Create empty cart if doesn't exist
      cart = await Cart.create({ userId, items: [] });
    }

    res.status(200).json({
      success: true,
      data: cart.items || []
    });
  } catch (error) {
    console.error('Get cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch cart'
    });
  }
};

/**
 * Add item to cart
 */
const addToCart = async (req, res) => {
  try {
    const userId = req.user.id;
    const { serviceId, title, category, price, unitPrice, serviceCount = 1, icon, description, categoryId, vendorId, sectionId, brandId, serviceType, workflow, selectedVariants, dynamicFields } = req.body;

    if (!title || !category || !price) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }

    let cart = await Cart.findOne({ userId });

    if (!cart) {
      cart = new Cart({ userId, items: [] });
    }

    // Check if item already exists
    const existingItemIndex = cart.items.findIndex(
      item => item.serviceId?.toString() === serviceId || item.title === title
    );

    if (existingItemIndex > -1) {
      // Update quantity
      cart.items[existingItemIndex].serviceCount += serviceCount;
      // A "Customized Items" add always resubmits the customer's WHOLE current selection (every
      // variant picked on the page right now, not just a delta) — see handleAdd in
      // PremiumServiceDetailPage. Matching this to an existing line by title only bumped the
      // count above and left the OLD selection sitting on the line, so re-picking a different
      // variant (or a different quantity of it) and clicking Add again silently kept showing
      // whatever was chosen the first time. The incoming payload is always the authoritative
      // "what's selected now" for these fields, so it always overwrites rather than merges.
      if (Array.isArray(selectedVariants)) {
        cart.items[existingItemIndex].selectedVariants = selectedVariants;
      }
      if (Array.isArray(dynamicFields)) {
        cart.items[existingItemIndex].dynamicFields = dynamicFields;
      }
      if (req.body.card) cart.items[existingItemIndex].card = req.body.card;
      if (price !== undefined) cart.items[existingItemIndex].price = price;
      if (unitPrice !== undefined) cart.items[existingItemIndex].unitPrice = unitPrice;
    } else {
      // Add new item
      cart.items.push({
        serviceId: serviceId || null,
        categoryId: categoryId || null,
        sectionId: sectionId || brandId || null, // Map either to sectionId
        brandId: brandId || sectionId || null,   // Also keep brandId if needed for frontend consistency
        title,
        description: description || '',
        icon: icon || '',
        category,
        price,
        unitPrice: unitPrice || price,
        serviceCount,
        vendorId: vendorId || null,
        serviceType: serviceType || 'package_base',
        workflow: workflow || null,
        // Variant identities + their display text. Both were previously dropped here because
        // this handler whitelists fields, so the server had no record of which variants the
        // customer picked — only the merged price.
        selectedVariants: Array.isArray(selectedVariants) ? selectedVariants : [],
        dynamicFields: Array.isArray(dynamicFields) ? dynamicFields : []
      });
    }

    await cart.save();

    res.status(200).json({
      success: true,
      data: cart.items,
      message: 'Item added to cart'
    });
  } catch (error) {
    console.error('Add to cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to add item to cart'
    });
  }
};

/**
 * Update cart item quantity
 */
const updateCartItem = async (req, res) => {
  try {
    const userId = req.user.id;
    const { itemId } = req.params;
    const { serviceCount } = req.body;

    if (!serviceCount || serviceCount < 1) {
      return res.status(400).json({
        success: false,
        message: 'Invalid quantity'
      });
    }

    const cart = await Cart.findOne({ userId });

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
    await cart.save();

    res.status(200).json({
      success: true,
      data: cart.items,
      message: 'Cart updated'
    });
  } catch (error) {
    console.error('Update cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update cart'
    });
  }
};

/**
 * Remove item from cart
 */
const removeCartItem = async (req, res) => {
  try {
    const userId = req.user.id;
    const { itemId } = req.params;

    const cart = await Cart.findOne({ userId });

    if (!cart) {
      return res.status(404).json({
        success: false,
        message: 'Cart not found'
      });
    }

    cart.items = cart.items.filter(item => item._id.toString() !== itemId);
    await cart.save();

    res.status(200).json({
      success: true,
      data: cart.items,
      message: 'Item removed from cart'
    });
  } catch (error) {
    console.error('Remove cart item error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove item'
    });
  }
};

/**
 * Remove all items from a category
 */
const removeCategoryItems = async (req, res) => {
  try {
    const userId = req.user.id;
    const { category } = req.params;

    const cart = await Cart.findOne({ userId });

    if (!cart) {
      return res.status(404).json({
        success: false,
        message: 'Cart not found'
      });
    }

    cart.items = cart.items.filter(item => item.category !== decodeURIComponent(category));
    await cart.save();

    res.status(200).json({
      success: true,
      data: cart.items,
      message: 'Category items removed'
    });
  } catch (error) {
    console.error('Remove category items error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to remove category items'
    });
  }
};

/**
 * Remove every cart line belonging to one service — used when the customer swaps their
 * selection for a service (a package for individual items, or vice versa) and the earlier
 * selection needs to go. Done as a single filter+save so multiple lines for the same service
 * (e.g. several sub-items) are removed atomically — looping individual removeCartItem calls in
 * parallel from the client would race, since each read-modify-save round trip is based on
 * whatever cart state it happened to fetch, and a later save can silently undo an earlier one.
 */
const removeServiceItems = async (req, res) => {
  try {
    const userId = req.user.id;
    const { serviceId } = req.params;

    const cart = await Cart.findOne({ userId });
    if (!cart) {
      return res.status(404).json({ success: false, message: 'Cart not found' });
    }

    cart.items = cart.items.filter((item) => {
      const itemServiceId = (item.serviceId && typeof item.serviceId === 'object')
        ? (item.serviceId._id || item.serviceId.id)
        : item.serviceId;
      return String(itemServiceId) !== String(serviceId);
    });
    await cart.save();

    res.status(200).json({
      success: true,
      data: cart.items,
      message: 'Service items removed'
    });
  } catch (error) {
    console.error('Remove service items error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove service items' });
  }
};

/**
 * Clear entire cart
 */
const clearCart = async (req, res) => {
  try {
    const userId = req.user.id;

    const cart = await Cart.findOne({ userId });

    if (!cart) {
      return res.status(404).json({
        success: false,
        message: 'Cart not found'
      });
    }

    cart.items = [];
    await cart.save();

    res.status(200).json({
      success: true,
      data: [],
      message: 'Cart cleared'
    });
  } catch (error) {
    console.error('Clear cart error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to clear cart'
    });
  }
};

module.exports = {
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  removeCategoryItems,
  removeServiceItems,
  clearCart
};
