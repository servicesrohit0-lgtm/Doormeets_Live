const HelpCategory = require('../../models/HelpCategory');

// ── Admin ──

const getAllHelpCategories = async (req, res) => {
  try {
    const categories = await HelpCategory.find().sort({ order: 1, createdAt: 1 });
    res.status(200).json({ success: true, categories });
  } catch (error) {
    console.error('Error fetching help categories:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch help categories' });
  }
};

const createHelpCategory = async (req, res) => {
  try {
    const { title, icon, color, questions, order, isActive } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Title is required' });
    }

    const category = await HelpCategory.create({
      title: title.trim(),
      icon,
      color,
      questions: Array.isArray(questions) ? questions.filter(q => q.q?.trim() && q.a?.trim()) : [],
      order: Number.isFinite(order) ? order : 0,
      isActive: isActive !== undefined ? isActive : true
    });

    res.status(201).json({ success: true, category });
  } catch (error) {
    console.error('Error creating help category:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to create help category' });
  }
};

const updateHelpCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, icon, color, questions, order, isActive } = req.body;

    const category = await HelpCategory.findById(id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Help category not found' });
    }

    if (title !== undefined) category.title = title.trim();
    if (icon !== undefined) category.icon = icon;
    if (color !== undefined) category.color = color;
    if (questions !== undefined) {
      category.questions = Array.isArray(questions) ? questions.filter(q => q.q?.trim() && q.a?.trim()) : [];
    }
    if (order !== undefined) category.order = order;
    if (isActive !== undefined) category.isActive = isActive;

    await category.save();
    res.status(200).json({ success: true, category });
  } catch (error) {
    console.error('Error updating help category:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to update help category' });
  }
};

const deleteHelpCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const category = await HelpCategory.findByIdAndDelete(id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Help category not found' });
    }
    res.status(200).json({ success: true, message: 'Help category deleted' });
  } catch (error) {
    console.error('Error deleting help category:', error);
    res.status(500).json({ success: false, message: 'Failed to delete help category' });
  }
};

// ── Public ──

const getPublicHelpCategories = async (req, res) => {
  try {
    const categories = await HelpCategory.find({ isActive: true })
      .sort({ order: 1, createdAt: 1 })
      .select('title icon color questions order');
    res.status(200).json({ success: true, categories });
  } catch (error) {
    console.error('Error fetching public help categories:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch help categories' });
  }
};

module.exports = {
  getAllHelpCategories,
  createHelpCategory,
  updateHelpCategory,
  deleteHelpCategory,
  getPublicHelpCategories
};
