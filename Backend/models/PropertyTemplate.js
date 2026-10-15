const mongoose = require('mongoose');

const roomLibrarySchema = new mongoose.Schema({
  code: { type: String, required: true },
  name: { type: String, required: true },
  type: { type: String, required: true } // Bed, Living, Kitchen, Toilet, Exterior, Custom
}, { _id: false });

const featureLibrarySchema = new mongoose.Schema({
  code: { type: String, required: true },
  name: { type: String, required: true },
  type: { type: String, required: true }, // checkbox, areaInput, dropdown, photoUpload
  formulaKey: { type: String, default: null } // RECTANGLE, WALL, ARCH, COLUMN, etc.
}, { _id: false });

const roomConfigSchema = new mongoose.Schema({
  name: { type: String, required: true },
  roomCode: { type: String, required: true },
  required: { type: Boolean, default: false },
  // What the vendor gets pre-filled for this line: `quantity` separate rooms of this kind
  // ("Bedroom" x2 -> Bedroom 1, Bedroom 2), each with `wallCount` walls to measure and a ceiling
  // line when `hasCeiling` is on.
  quantity: { type: Number, default: 1, min: 1 },
  wallCount: { type: Number, default: 4, min: 1 },
  hasCeiling: { type: Boolean, default: false },
  // BOTH = painted inside and outside (balcony, terrace...): the vendor gets an interior and an exterior area for it.
  scope: { type: String, enum: ['INTERIOR', 'EXTERIOR', 'BOTH'], default: 'INTERIOR' },
  features: [{
    featureCode: { type: String, required: true },
    enabled: { type: Boolean, default: false }
  }]
}, { _id: false });

const exteriorZoneSchema = new mongoose.Schema({
  name: { type: String, required: true },
  type: { type: String, required: true }, // Elevation, Compound, Balcony, Terrace, Garage
  supportsMeasurements: { type: Boolean, default: true }
}, { _id: false });

const propertyTemplateSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true
  },
  code: {
    type: String,
    required: true,
    unique: true
  },
  // The customer's property type this template is for (1BHK, 2BHK, 3BHK, Villa, Office ...). When a
  // vendor opens a consultation, the published template with the same property type is loaded.
  propertyType: {
    type: String,
    default: '',
    trim: true,
    index: true
  },
  description: {
    type: String,
    default: ''
  },
  category: {
    type: String,
    enum: ['Residential', 'Commercial', 'Industrial', 'Hospitality', 'Custom'],
    default: 'Residential'
  },
  status: {
    type: String,
    enum: ['DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED'],
    default: 'DRAFT'
  },
  displayOrder: {
    type: Number,
    default: 0
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  thumbnailUrl: {
    type: String,
    default: ''
  },
  // How THIS property's customer-facing details page looks (banner, headings, why-choose cards,
  // inclusions, steps, bottom bar). Whatever is left out falls back to the painting page defaults.
  pageDesign: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  defaultScope: {
    type: String,
    enum: ['INTERIOR', 'EXTERIOR', 'BOTH'],
    default: 'BOTH'
  },
  roomLibrary: {
    type: [roomLibrarySchema],
    default: []
  },
  featureLibrary: {
    type: [featureLibrarySchema],
    default: []
  },
  rooms: {
    type: [roomConfigSchema],
    default: []
  },
  exteriorZones: {
    type: [exteriorZoneSchema],
    default: []
  },
  version: {
    type: Number,
    default: 1
  },
  versions: [{
    version: { type: Number, required: true },
    rooms: [roomConfigSchema],
    exteriorZones: [exteriorZoneSchema],
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changeSummary: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

module.exports = mongoose.model('PropertyTemplate', propertyTemplateSchema);
