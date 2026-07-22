const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { protect, adminOnly } = require('../middleware/auth');
const validate = require('../middleware/validate');
const User = require('../models/User');
const Journal = require('../models/Journal');
const MoodLog = require('../models/MoodLog');
const ChatSession = require('../models/ChatSession');
const RiskAssessment = require('../models/RiskAssessment');
const Article = require('../models/Article');
const Resource = require('../models/Resource');

// All admin routes require auth + admin role
router.use(protect, adminOnly);

// ── Stats ─────────────────────────────────────────────────────────────────────

// GET /api/admin/stats
router.get('/stats', async (req, res) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      activeUsers,
      newUsersThisWeek,
      totalJournals,
      totalChats,
      criticalRisks,
      totalArticles,
      riskDistribution
    ] = await Promise.all([
      User.countDocuments({ role: 'user' }),
      User.countDocuments({ role: 'user', isActive: true, lastLogin: { $gte: thirtyDaysAgo } }),
      User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      Journal.countDocuments(),
      ChatSession.countDocuments(),
      RiskAssessment.countDocuments({ riskLevel: { $in: ['high', 'critical'] }, adminReviewed: false }),
      Article.countDocuments({ isPublished: true }),
      RiskAssessment.aggregate([{ $group: { _id: '$riskLevel', count: { $sum: 1 } } }])
    ]);

    res.json({
      totalUsers,
      activeUsers,
      newUsersThisWeek,
      totalJournals,
      totalChats,
      criticalRisks,
      totalArticles,
      riskDistribution: riskDistribution.reduce((acc, r) => {
        acc[r._id] = r.count;
        return acc;
      }, {})
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── Users ─────────────────────────────────────────────────────────────────────

// GET /api/admin/users
router.get('/users', async (req, res) => {
  try {
    const { page = 1, limit = 20, search, role } = req.query;
    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
    const parsedLimit = Math.min(parseInt(limit, 10) || 20, 100);

    const filter = {};
    if (search) {
      const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: safeSearch, $options: 'i' } },
        { email: { $regex: safeSearch, $options: 'i' } }
      ];
    }
    if (role) filter.role = role;

    const skip = (parsedPage - 1) * parsedLimit;
    const [users, total] = await Promise.all([
      User.find(filter)
        .select('-password -emailVerificationToken -passwordResetToken -emailVerificationExpires -passwordResetExpires')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parsedLimit),
      User.countDocuments(filter)
    ]);

    res.json({ users, total, page: parsedPage, pages: Math.ceil(total / parsedLimit) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/admin/users/:id/status
router.patch('/users/:id/status', [
  body('isActive').isBoolean().withMessage('isActive must be a boolean')
], validate, async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isActive: req.body.isActive },
      { new: true }
    ).select('-password');
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({
      user,
      message: `User ${req.body.isActive ? 'activated' : 'deactivated'}.`
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── Risk Alerts ───────────────────────────────────────────────────────────────

// GET /api/admin/risk-alerts
router.get('/risk-alerts', async (req, res) => {
  try {
    const alerts = await RiskAssessment.find({
      riskLevel: { $in: ['high', 'critical'] },
      adminReviewed: false
    })
      .populate('user', 'name email')  // only name + email — no passwords
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ alerts });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/admin/risk-alerts/:id/review
router.patch('/risk-alerts/:id/review', [
  body('adminNotes').optional().trim().isLength({ max: 1000 })
], validate, async (req, res) => {
  try {
    const alert = await RiskAssessment.findByIdAndUpdate(
      req.params.id,
      { adminReviewed: true, adminNotes: req.body.adminNotes || 'Reviewed' },
      { new: true }
    );
    if (!alert) return res.status(404).json({ error: 'Alert not found.' });
    res.json({ alert });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── Articles ──────────────────────────────────────────────────────────────────

// GET /api/admin/articles
router.get('/articles', async (req, res) => {
  try {
    const articles = await Article.find({}).sort({ createdAt: -1 });
    res.json({ articles });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/admin/articles
router.post('/articles', [
  body('title').trim().isLength({ min: 5, max: 200 }).withMessage('Title must be 5-200 chars'),
  body('content').isLength({ min: 100 }).withMessage('Content must be at least 100 chars'),
  body('category').isIn([
    'anxiety', 'depression', 'stress', 'burnout', 'self-care',
    'mindfulness', 'sleep', 'nutrition', 'exercise',
    'emotional-intelligence', 'general'
  ]).withMessage('Invalid category'),
  body('slug').trim().isLength({ min: 3 }).matches(/^[a-z0-9-]+$/).withMessage('Slug must be lowercase alphanumeric with hyphens')
], validate, async (req, res) => {
  try {
    const article = await Article.create(req.body);
    res.status(201).json({ article });
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ error: 'Slug already exists.' });
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/admin/articles/:id
router.put('/articles/:id', async (req, res) => {
  try {
    // Prevent changing slug to an existing one
    const update = { ...req.body, updatedAt: new Date() };
    const article = await Article.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!article) return res.status(404).json({ error: 'Article not found.' });
    res.json({ article });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/admin/articles/:id
router.delete('/articles/:id', async (req, res) => {
  try {
    const article = await Article.findByIdAndDelete(req.params.id);
    if (!article) return res.status(404).json({ error: 'Article not found.' });
    res.json({ message: 'Article deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── Resources ─────────────────────────────────────────────────────────────────

// POST /api/admin/resources
router.post('/resources', [
  body('name').trim().isLength({ min: 2, max: 200 }).withMessage('Name required'),
  body('type').isIn([
    'helpline', 'ngo', 'psychologist', 'counselor', 'community', 'app', 'website'
  ]).withMessage('Invalid type')
], validate, async (req, res) => {
  try {
    const resource = await Resource.create(req.body);
    res.status(201).json({ resource });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/admin/resources/:id
router.put('/resources/:id', async (req, res) => {
  try {
    const resource = await Resource.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    );
    if (!resource) return res.status(404).json({ error: 'Resource not found.' });
    res.json({ resource });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/admin/resources/:id
router.delete('/resources/:id', async (req, res) => {
  try {
    const resource = await Resource.findByIdAndDelete(req.params.id);
    if (!resource) return res.status(404).json({ error: 'Resource not found.' });
    res.json({ message: 'Resource deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
