const mongoose = require('mongoose');
const ConsultantProduct = require('../../models/ConsultantProduct');
const Category = require('../../models/Category');

// Admin CRUD for the IMAGE_CONSULTANT product catalog. Mirrors the shape/conventions of
// paintingController.js's product endpoints (getProducts/createProduct/etc.), simplified for a
// generic name+price+images[] catalog with no brand/spec fields.

exports.getProducts = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    // Interior catalog elements are managed in Image based -> Elements, not in this old list.
    const match = { isDeleted: false, isInteriorElement: { $ne: true } };

    if (req.query.categoryId) {
      match.categoryId = new mongoose.Types.ObjectId(req.query.categoryId);
    }
    if (req.query.search) {
      match.name = { $regex: req.query.search.trim(), $options: 'i' };
    }
    if (req.query.isActive !== undefined) {
      match.isActive = req.query.isActive === 'true' || req.query.isActive === true;
    }

    const [total, products] = await Promise.all([
      ConsultantProduct.countDocuments(match),
      ConsultantProduct.find(match)
        .sort({ displayOrder: 1, name: 1 })
        .skip(skip)
        .limit(limit)
    ]);

    res.status(200).json({
      success: true,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      data: products
    });
  } catch (error) {
    console.error('Error fetching consultant products:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch products', error: error.message });
  }
};

exports.getProductById = async (req, res) => {
  try {
    const product = await ConsultantProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    res.status(200).json({ success: true, data: product });
  } catch (error) {
    console.error('Error fetching consultant product:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch product', error: error.message });
  }
};

exports.createProduct = async (req, res) => {
  try {
    let {
      categoryId,
      name,
      description,
      price,
      mrp,
      features,
      images,
      elementCode,
      breadcrumb,
      badge,
      subtitle,
      priceUnit,
      deliveryNote,
      specifications,
      includedItems,
      accordions,
      disclaimer,
      isActive,
      displayOrder
    } = req.body;

    if (!categoryId) return res.status(400).json({ success: false, message: 'Category is required' });
    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Product name is required' });
    if (price !== undefined && parseFloat(price) < 0) {
      return res.status(400).json({ success: false, message: 'Price cannot be negative' });
    }

    const category = await Category.findById(categoryId);
    if (!category) return res.status(400).json({ success: false, message: 'Selected category does not exist' });

    const product = await ConsultantProduct.create({
      categoryId,
      name: name.trim(),
      description: description ? description.trim() : '',
      price: price !== undefined ? parseFloat(price) : 0,
      mrp: mrp !== undefined ? parseFloat(mrp) : 0,
      features: Array.isArray(features) ? features.map(f => typeof f === 'string' ? f.trim() : f) : [],
      images: Array.isArray(images) ? images : [],
      elementCode: elementCode ? String(elementCode).trim() : '',
      breadcrumb: breadcrumb ? String(breadcrumb).trim() : '',
      badge: badge ? String(badge).trim() : '',
      subtitle: subtitle ? String(subtitle).trim() : '',
      priceUnit: priceUnit ? String(priceUnit).trim() : 'piece',
      deliveryNote: deliveryNote !== undefined ? String(deliveryNote).trim() : 'Delivery & other charges included',
      specifications: Array.isArray(specifications) ? specifications.map(s => ({
        icon: s?.icon || 'box',
        iconUrl: s?.iconUrl || '',
        label: s?.label || '',
        value: s?.value || ''
      })) : [],
      includedItems: Array.isArray(includedItems) ? includedItems.map(i => String(i).trim()).filter(Boolean) : [],
      accordions: Array.isArray(accordions) ? accordions.map(a => ({
        title: a?.title || '',
        content: a?.content || ''
      })) : [],
      disclaimer: disclaimer !== undefined ? String(disclaimer).trim() : 'Actual product colour may vary slightly from screen and physical samples.',
      isActive: isActive !== undefined ? !!isActive : true,
      displayOrder: displayOrder !== undefined ? parseInt(displayOrder) : 0,
      createdBy: req.user?._id || null,
      updatedBy: req.user?._id || null
    });

    res.status(201).json({ success: true, message: 'Product created successfully', data: product });
  } catch (error) {
    console.error('Error creating consultant product:', error);
    res.status(500).json({ success: false, message: 'Failed to create product', error: error.message });
  }
};

exports.updateProduct = async (req, res) => {
  try {
    let {
      categoryId,
      name,
      description,
      price,
      mrp,
      features,
      images,
      elementCode,
      breadcrumb,
      badge,
      subtitle,
      priceUnit,
      deliveryNote,
      specifications,
      includedItems,
      accordions,
      disclaimer,
      isActive,
      displayOrder
    } = req.body;

    const existing = await ConsultantProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!existing) return res.status(404).json({ success: false, message: 'Product not found' });

    if (!categoryId) return res.status(400).json({ success: false, message: 'Category is required' });
    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Product name is required' });
    if (price !== undefined && parseFloat(price) < 0) {
      return res.status(400).json({ success: false, message: 'Price cannot be negative' });
    }

    if (categoryId.toString() !== existing.categoryId.toString()) {
      const category = await Category.findById(categoryId);
      if (!category) return res.status(400).json({ success: false, message: 'Selected category does not exist' });
    }

    const updateData = {
      categoryId,
      name: name.trim(),
      // Anything not sent keeps its stored value. Several screens now edit only part of a product
      // (the element designer sends design fields, the product form sends no price), so omitting
      // a field must never wipe it - price, description, photos and flags used to reset to empty/0.
      description: description !== undefined ? String(description || '').trim() : (existing.description || ''),
      price: price !== undefined ? parseFloat(price) : (existing.price || 0),
      mrp: mrp !== undefined ? parseFloat(mrp) : (existing.mrp || 0),
      features: Array.isArray(features) ? features.map(f => typeof f === 'string' ? f.trim() : f) : (existing.features || []),
      images: Array.isArray(images) ? images : (existing.images || []),
      elementCode: elementCode !== undefined ? String(elementCode).trim() : existing.elementCode,
      breadcrumb: breadcrumb !== undefined ? String(breadcrumb).trim() : existing.breadcrumb,
      badge: badge !== undefined ? String(badge).trim() : existing.badge,
      subtitle: subtitle !== undefined ? String(subtitle).trim() : existing.subtitle,
      priceUnit: priceUnit !== undefined ? String(priceUnit).trim() : existing.priceUnit || 'piece',
      deliveryNote: deliveryNote !== undefined ? String(deliveryNote).trim() : existing.deliveryNote,
      specifications: specifications !== undefined ? (Array.isArray(specifications) ? specifications.map(s => ({
        icon: s?.icon || 'box',
        iconUrl: s?.iconUrl || '',
        label: s?.label || '',
        value: s?.value || ''
      })) : []) : existing.specifications,
      includedItems: includedItems !== undefined ? (Array.isArray(includedItems) ? includedItems.map(i => String(i).trim()).filter(Boolean) : []) : existing.includedItems,
      accordions: accordions !== undefined ? (Array.isArray(accordions) ? accordions.map(a => ({
        title: a?.title || '',
        content: a?.content || ''
      })) : []) : existing.accordions,
      disclaimer: disclaimer !== undefined ? String(disclaimer).trim() : existing.disclaimer,
      isActive: isActive !== undefined ? !!isActive : (existing.isActive !== false),
      displayOrder: displayOrder !== undefined ? parseInt(displayOrder) : (existing.displayOrder || 0),
      updatedBy: req.user?._id || null
    };

    const product = await ConsultantProduct.findOneAndUpdate(
      { _id: req.params.id, isDeleted: false },
      updateData,
      { new: true, runValidators: true }
    );

    res.status(200).json({ success: true, message: 'Product updated successfully', data: product });
  } catch (error) {
    console.error('Error updating consultant product:', error);
    res.status(500).json({ success: false, message: 'Failed to update product', error: error.message });
  }
};

exports.updateProductStatus = async (req, res) => {
  try {
    const { isActive } = req.body;
    if (isActive === undefined || typeof isActive !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isActive must be a boolean' });
    }
    const product = await ConsultantProduct.findOneAndUpdate(
      { _id: req.params.id, isDeleted: false },
      { isActive, updatedBy: req.user?._id || null },
      { new: true }
    );
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    res.status(200).json({ success: true, message: 'Status updated successfully', data: product });
  } catch (error) {
    console.error('Error updating status:', error);
    res.status(500).json({ success: false, message: 'Failed to update status', error: error.message });
  }
};

exports.reorderProducts = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids)) {
      return res.status(400).json({ success: false, message: 'An array of product ids is required' });
    }
    const bulkOps = ids.map((id, index) => ({
      updateOne: {
        filter: { _id: id, isDeleted: false },
        update: { $set: { displayOrder: index, updatedBy: req.user?._id || null } }
      }
    }));
    await ConsultantProduct.bulkWrite(bulkOps);
    res.status(200).json({ success: true, message: 'Products reordered successfully' });
  } catch (error) {
    console.error('Error reordering consultant products:', error);
    res.status(500).json({ success: false, message: 'Failed to reorder products', error: error.message });
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const product = await ConsultantProduct.findOne({ _id: req.params.id, isDeleted: false });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    // Products referenced by a past booking's snapshot stay resolvable there regardless (Booking
    // stores name/price/image inline), so unlike PaintProduct there's no quotation-style hard
    // reference to check — soft-delete is always safe.
    product.isDeleted = true;
    product.isActive = false;
    product.updatedBy = req.user?._id || null;
    await product.save();

    res.status(200).json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Error deleting consultant product:', error);
    res.status(500).json({ success: false, message: 'Failed to delete product', error: error.message });
  }
};
