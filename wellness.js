const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const WellnessLog = require('../models/WellnessLog');
const { computeWellnessScore } = require('../services/riskService');

// POST /api/wellness — log wellness data
router.post('/', protect, [
  body('date').isISO8601().withMessage('Valid date required')
], validate, async (req, res) => {
  try {
    const { date, sleep, water, exercise, screenTime, meditation, nutrition, energyLevel, stressLevel, notes } = req.body;
    const logDate = new Date(date);
    logDate.setHours(0, 0, 0, 0);

    const logData = { user: req.user._id, date: logDate, sleep, water, exercise, screenTime, meditation, nutrition, energyLevel, stressLevel, notes };
    logData.wellnessScore = computeWellnessScore(logData);

    // Upsert (one log per day per user)
    const log = await WellnessLog.findOneAndUpdate(
      { user: req.user._id, date: logDate },
      { $set: logData },
      { new: true, upsert: true }
    );

    res.status(201).json({ log });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/wellness — wellness logs
router.get('/', protect, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const logs = await WellnessLog.find({
      user: req.user._id,
      date: { $gte: since }
    }).sort({ date: -1 });

    const avgWellnessScore = logs.length
      ? Math.round(logs.reduce((s, l) => s + (l.wellnessScore || 0), 0) / logs.length)
      : 0;

    res.json({ logs, avgWellnessScore });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/wellness/today
router.get('/today', protect, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const log = await WellnessLog.findOne({ user: req.user._id, date: today });
    res.json({ log });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/wellness/summary — weekly summary
router.get('/summary', protect, async (req, res) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const logs = await WellnessLog.find({ user: req.user._id, date: { $gte: sevenDaysAgo } });

    const summary = {
      avgSleep: 0, avgWater: 0, avgExercise: 0, avgScreenTime: 0,
      meditationDays: 0, avgWellnessScore: 0, totalDays: logs.length
    };

    if (logs.length) {
      summary.avgSleep = (logs.reduce((s, l) => s + (l.sleep?.hours || 0), 0) / logs.length).toFixed(1);
      summary.avgWater = (logs.reduce((s, l) => s + (l.water || 0), 0) / logs.length).toFixed(1);
      summary.avgExercise = (logs.reduce((s, l) => s + (l.exercise?.duration || 0), 0) / logs.length).toFixed(0);
      summary.avgScreenTime = (logs.reduce((s, l) => s + (l.screenTime || 0), 0) / logs.length).toFixed(1);
      summary.meditationDays = logs.filter(l => l.meditation?.done).length;
      summary.avgWellnessScore = Math.round(logs.reduce((s, l) => s + (l.wellnessScore || 0), 0) / logs.length);
    }

    res.json({ summary, logs });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
