const mongoose = require('mongoose');

// A normal Category (the box the customer taps — "Painting", "Home Painting - Indore" ...) that admin
// has made a PAINTING category, plus the property templates (1BHK, 2BHK ...) it offers. Admin can
// make as many painting categories as they like, each with its own templates, and put each in any
// combined box like every other category. The category's zones decide who can see/book it.
const paintingCategorySchema = new mongoose.Schema({
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, unique: true },
  templateIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PropertyTemplate' }],
  // Each property template is shown to customers as a normal Service card in this category; this maps
  // template -> that Service so its page can be designed with the standard Page Builder.
  services: [{ templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'PropertyTemplate' }, serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service' }, _id: false }]
}, { timestamps: true });

module.exports = mongoose.model('PaintingCategory', paintingCategorySchema);
