const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const MoodLog = require('../models/MoodLog');

// POST /api/mood — log mood
router.post('/', protect, [
  body('mood').isIn(['very_happy', 'happy', 'neutral', 'sad', 'very_sad', 'anxious', 'angry', 'overwhelmed']).withMessage('Invalid mood'),
  body('moodScore').isInt({ min: 1, max: 10 }).withMessage('Mood score must be 1-10'),
  body('energy').optional().isInt({ min: 1, max: 10 }),
  body('anxiety').optional().isInt({ min: 1, max: 10 })
], validate, async (req, res) => {
  try {
    const { mood, moodScore, energy, anxiety, note, triggers, activities } = req.body;
    const log = await MoodLog.create({
      user: req.user._id,
      mood, moodScore, energy, anxiety, note, triggers, activities
    });
    res.status(201).json({ log });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/mood — get mood logs with date range
router.get('/', protect, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const logs = await MoodLog.find({
      user: req.user._id,
      date: { $gte: since }
    }).sort({ date: -1 });

    // Build chart data
    const chartData = logs.map(l => ({
      date: l.date.toISOString().split('T')[0],
      moodScore: l.moodScore,
      mood: l.mood,
      energy: l.energy
    }));

    // Trend analysis
    const avgScore = logs.length ? logs.reduce((s, l) => s + l.moodScore, 0) / logs.length : 5;
    const trend = logs.length >= 2
      ? (logs[0].moodScore > logs[logs.length - 1].moodScore ? 'improving' : 'declining')
      : 'stable';

    res.json({ logs, chartData, avgScore: avgScore.toFixed(1), trend, total: logs.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/mood/today — today's mood
router.get('/today', protect, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const log = await MoodLog.findOne({ user: req.user._id, date: { $gte: today } }).sort({ date: -1 });
    res.json({ log });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/mood/stats — mood statistics
router.get('/stats', protect, async (req, res) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const logs = await MoodLog.find({ user: req.user._id, date: { $gte: thirtyDaysAgo } });

    const moodFrequency = logs.reduce((acc, l) => {
      acc[l.mood] = (acc[l.mood] || 0) + 1;
      return acc;
    }, {});

    const weeklyAvg = {};
    logs.forEach(l => {
      const week = Math.floor((Date.now() - l.date) / (7 * 24 * 60 * 60 * 1000));
      if (!weeklyAvg[week]) weeklyAvg[week] = { sum: 0, count: 0 };
      weeklyAvg[week].sum += l.moodScore;
      weeklyAvg[week].count++;
    });

    res.json({ moodFrequency, weeklyAvg, total: logs.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
