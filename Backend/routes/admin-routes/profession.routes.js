const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { isAdmin, canZoneEdit, canZoneDelete } = require('../../middleware/roleMiddleware');
const {
  getAllProfessions,
  getProfessionById,
  createProfession,
  updateProfession,
  deleteProfession
} = require('../../controllers/adminControllers/professionController');

router.get('/', authenticate, isAdmin, getAllProfessions);
router.get('/:id', authenticate, isAdmin, getProfessionById);
router.post('/', authenticate, isAdmin, canZoneEdit, createProfession);
router.put('/:id', authenticate, isAdmin, canZoneEdit, updateProfession);
router.delete('/:id', authenticate, isAdmin, canZoneDelete, deleteProfession);

module.exports = router;
