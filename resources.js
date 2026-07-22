const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const Resource = require('../models/Resource');

// GET /api/resources — list resources (optionally filtered)
router.get('/', protect, async (req, res) => {
  try {
    const { type, country, urgency, search } = req.query;
    const filter = { isActive: true };
    if (type) filter.type = type;
    if (country) filter.country = { $in: [country, 'Global'] };
    if (urgency) filter.urgencyLevel = { $in: [urgency, 'all'] };
    if (search) filter.$text = { $search: search };

    const resources = await Resource.find(filter).sort({ urgencyLevel: -1, isFree: -1 });
    res.json({ resources });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/resources/crisis — only crisis resources
router.get('/crisis', async (req, res) => {
  try {
    const resources = await Resource.find({ isActive: true, urgencyLevel: { $in: ['crisis', 'all'] } });
    res.json({ resources });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
