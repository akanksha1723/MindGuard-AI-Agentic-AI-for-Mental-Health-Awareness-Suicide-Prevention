const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const RiskAssessment = require('../models/RiskAssessment');
const MoodLog = require('../models/MoodLog');
const Journal = require('../models/Journal');
const { performRiskAssessment } = require('../services/riskService');

// GET /api/risk/latest — get latest risk assessment
router.get('/latest', protect, async (req, res) => {
  try {
    const assessment = await RiskAssessment.findOne({ user: req.user._id })
      .sort({ createdAt: -1 });
    res.json({ assessment });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/risk/history — risk assessment history
router.get('/history', protect, async (req, res) => {
  try {
    const assessments = await RiskAssessment.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('riskLevel scores urgency detectedPatterns createdAt source');
    res.json({ assessments });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/risk/analyze — on-demand combined analysis
router.post('/analyze', protect, async (req, res) => {
  try {
    // Gather recent data
    const [recentMoods, recentJournals] = await Promise.all([
      MoodLog.find({ user: req.user._id }).sort({ date: -1 }).limit(7),
      Journal.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(3)
    ]);

    // Build text summary for analysis
    const moodText = recentMoods.map(m => `Mood: ${m.mood} (${m.moodScore}/10). ${m.note || ''}`).join(' ');
    const journalText = recentJournals.map(j => j.content).join(' ').substring(0, 2000);
    const combinedText = `${moodText} ${journalText}`.trim() || 'No recent data available';

    const assessment = await performRiskAssessment(req.user._id, combinedText, 'combined');
    res.json({ assessment });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/risk/dashboard — risk summary for dashboard
router.get('/dashboard', protect, async (req, res) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const assessments = await RiskAssessment.find({
      user: req.user._id,
      createdAt: { $gte: thirtyDaysAgo }
    }).sort({ createdAt: -1 });

    const latest = assessments[0] || null;
    const riskTrend = assessments.slice(0, 7).map(a => ({
      date: a.createdAt.toISOString().split('T')[0],
      riskLevel: a.riskLevel,
      stressScore: a.scores?.stress || 0
    }));

    const riskDistribution = assessments.reduce((acc, a) => {
      acc[a.riskLevel] = (acc[a.riskLevel] || 0) + 1;
      return acc;
    }, {});

    res.json({ latest, riskTrend, riskDistribution, total: assessments.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
