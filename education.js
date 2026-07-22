const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const Article = require('../models/Article');

// IMPORTANT: specific routes BEFORE parameterized routes to avoid
// `/categories/list` being captured by `/:slug`

// GET /api/education/categories/list — must come before /:slug
router.get('/categories/list', async (req, res) => {
  try {
    const categories = [
      'anxiety', 'depression', 'stress', 'burnout', 'self-care',
      'mindfulness', 'sleep', 'nutrition', 'exercise',
      'emotional-intelligence', 'general'
    ];
    const counts = await Promise.all(
      categories.map(async cat => ({
        category: cat,
        count: await Article.countDocuments({ category: cat, isPublished: true })
      }))
    );
    res.json({ categories: counts.filter(c => c.count > 0) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/education — list articles (public, no auth required)
router.get('/', async (req, res) => {
  try {
    const { category, search, limit = 12, page = 1 } = req.query;
    const parsedLimit = Math.min(parseInt(limit, 10) || 12, 50);
    const parsedPage = Math.max(parseInt(page, 10) || 1, 1);

    const filter = { isPublished: true };
    if (category && category !== 'all') filter.category = category;
    if (search) {
      // Sanitize regex to prevent ReDoS
      const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { title: { $regex: safeSearch, $options: 'i' } },
        { excerpt: { $regex: safeSearch, $options: 'i' } }
      ];
    }

    const skip = (parsedPage - 1) * parsedLimit;
    const [articles, total] = await Promise.all([
      Article.find(filter)
        .select('-content')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parsedLimit),
      Article.countDocuments(filter)
    ]);

    res.json({
      articles,
      total,
      page: parsedPage,
      pages: Math.ceil(total / parsedLimit)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/education/:slug — single article
router.get('/:slug', async (req, res) => {
  try {
    // Validate slug: only allow alphanumeric and hyphens
    const slug = req.params.slug;
    if (!/^[a-z0-9-]+$/i.test(slug)) {
      return res.status(400).json({ error: 'Invalid article slug.' });
    }

    const article = await Article.findOneAndUpdate(
      { slug: slug.toLowerCase(), isPublished: true },
      { $inc: { views: 1 } },
      { new: true }
    );
    if (!article) return res.status(404).json({ error: 'Article not found.' });
    res.json({ article });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
