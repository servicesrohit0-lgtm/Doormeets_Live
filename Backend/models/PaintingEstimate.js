const mongoose = require('mongoose');

// The "Get an estimate" setup of ONE painting service (2BHK, 3BHK ...). What the customer sees before
// booking the consultation: groups of options ("Paint type", "Damage / seepage") with a photo, a finish tag
// and an approximate ₹ price per zone. The prices are only an indication shown on the page — the real bill
// is the vendor's quotation after the survey (area x brand rate, see PaintBrand / paintingSimpleCalculator).
const optionSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  tag: { type: String, default: '', trim: true },          // small label on the card, e.g. "Slightly smooth"
  description: { type: String, default: '', trim: true },
  imageUrl: { type: String, default: '' },
  // approximate price of this option per zone; a zone with no row does not get this option
  prices: [{ zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone', required: true }, price: { type: Number, min: 0, default: 0 }, _id: false }],
  isDefault: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  // optional link to the brand/tier the vendor quote starts with when the customer picked this option
  brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaintBrand', default: null },
  tierId: { type: mongoose.Schema.Types.ObjectId, default: null }
}, { _id: true });

const groupSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },     // "Select paint type"
  required: { type: Boolean, default: true },              // customer must pick (a default option is pre-selected)
  multiple: { type: Boolean, default: false },             // false = pick one, true = pick any
  options: [optionSchema]
}, { _id: true });

// A room the vendor measures during the survey (pre-fills his form). Same shape the vendor form expects.
const roomSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  roomCode: { type: String, default: 'ROOM', trim: true },
  quantity: { type: Number, default: 1, min: 1 },
  wallCount: { type: Number, default: 4, min: 1 },
  hasCeiling: { type: Boolean, default: true },
  scope: { type: String, enum: ['INTERIOR', 'EXTERIOR', 'BOTH'], default: 'INTERIOR' }
}, { _id: false });

const paintingEstimateSchema = new mongoose.Schema({
  serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true, unique: true },
  areaSqft: { type: Number, default: 0, min: 0 },          // typical size, shown as "approx for ~1000 sq ft"
  durationHours: { type: Number, default: 0, min: 0 },     // "18 hrs" on the card
  groups: [groupSchema],
  rooms: [roomSchema]
}, { timestamps: true });

module.exports = mongoose.model('PaintingEstimate', paintingEstimateSchema);
