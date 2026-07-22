const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const Journal = require('../models/Journal');
const { analyzeEmotionalDistress, generateCopingSuggestions } = require('../services/graniteService');
const { performRiskAssessment } = require('../services/riskService');

// IMPORTANT: specific routes BEFORE /:id to avoid shadowing
// GET /api/journal/stats/weekly — must come before /:id
router.get('/stats/weekly', protect, async (req, res) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const entries = await Journal.find({
      user: req.user._id,
      createdAt: { $gte: sevenDaysAgo }
    }).select('mood moodScore aiAnalysis.stressLevel createdAt');

    const avgMoodScore = entries.length
      ? entries.reduce((sum, e) => sum + (e.moodScore || 5), 0) / entries.length
      : 5;

    const moodDistribution = entries.reduce((acc, e) => {
      const key = e.mood || 'neutral';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    res.json({ entries, avgMoodScore, moodDistribution, total: entries.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/journal — create entry
router.post('/', protect, [
  body('content').trim().isLength({ min: 10, max: 10000 }).withMessage('Content must be 10-10000 characters'),
  body('mood').optional().isIn(['very_happy', 'happy', 'neutral', 'sad', 'very_sad', 'anxious', 'angry', 'overwhelmed']),
  body('moodScore').optional().isInt({ min: 1, max: 10 }).withMessage('Mood score must be 1-10'),
  body('title').optional().trim().isLength({ max: 200 }),
  body('tags').optional().isArray()
], validate, async (req, res) => {
  try {
    const { title, content, mood, moodScore, tags } = req.body;
    const entry = await Journal.create({
      user: req.user._id,
      title: title || `Journal Entry – ${new Date().toLocaleDateString()}`,
      content,
      mood: mood || '',
      moodScore,
      tags: Array.isArray(tags) ? tags.filter(Boolean).slice(0, 10) : []
    });

    // Background AI analysis — never blocks the response
    setImmediate(async () => {
      try {
        const analysis = await analyzeEmotionalDistress(content);
        const suggestions = await generateCopingSuggestions(analysis);
        // Re-fetch to avoid overwriting with stale data
        const fresh = await Journal.findById(entry._id);
        if (fresh) {
          fresh.aiAnalysis = {
            emotions: [{ emotion: analysis.dominantEmotion || 'neutral', confidence: 0.8 }],
            stressLevel: analysis.stressLevel,
            sentiment: analysis.sentiment || 'neutral',
            riskLevel: analysis.riskLevel || 'low',
            summary: analysis.explanation || '',
            copingSuggestions: suggestions,
            analyzedAt: new Date()
          };
          await fresh.save();
        }
        await performRiskAssessment(req.user._id, content, 'journal', entry._id);
      } catch (e) {
        console.error('[Journal] AI analysis error:', e.message);
      }
    });

    res.status(201).json({ entry });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/journal — list entries (paginated)
router.get('/', protect, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);
    const skip = (page - 1) * limit;

    const [entries, total] = await Promise.all([
      Journal.find({ user: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('-__v'),
      Journal.countDocuments({ user: req.user._id })
    ]);

    res.json({ entries, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/journal/:id — single entry
router.get('/:id', protect, async (req, res) => {
  try {
    const entry = await Journal.findOne({ _id: req.params.id, user: req.user._id });
    if (!entry) return res.status(404).json({ error: 'Journal entry not found.' });
    res.json({ entry });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/journal/:id — update entry (whitelist fields)
router.put('/:id', protect, [
  body('content').optional().trim().isLength({ min: 10, max: 10000 }).withMessage('Content must be 10-10000 characters'),
  body('mood').optional().isIn(['very_happy', 'happy', 'neutral', 'sad', 'very_sad', 'anxious', 'angry', 'overwhelmed', '']),
  body('moodScore').optional().isInt({ min: 1, max: 10 }),
  body('title').optional().trim().isLength({ max: 200 })
], validate, async (req, res) => {
  try {
    // Whitelist updatable fields
    const allowed = ['title', 'content', 'mood', 'moodScore', 'tags'];
    const updates = {};
    allowed.forEach(field => {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    });

    const entry = await Journal.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!entry) return res.status(404).json({ error: 'Journal entry not found.' });
    res.json({ entry });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/journal/:id
router.delete('/:id', protect, async (req, res) => {
  try {
    const entry = await Journal.findOneAndDelete({ _id: req.params.id, user: req.user._id });
    if (!entry) return res.status(404).json({ error: 'Journal entry not found.' });
    res.json({ message: 'Journal entry deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
