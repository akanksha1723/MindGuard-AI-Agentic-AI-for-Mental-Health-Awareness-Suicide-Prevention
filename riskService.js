const RiskAssessment = require('../models/RiskAssessment');
const Notification = require('../models/Notification');
const {
  analyzeEmotionalDistress,
  generateCopingSuggestions,
  getDefaultCopingSuggestions
} = require('./graniteService');

// ── Keyword lists ─────────────────────────────────────────────────────────────
const CRISIS_KEYWORDS = [
  'suicide', 'kill myself', 'end my life', 'want to die', 'better off dead',
  'self harm', 'hurt myself', 'cutting myself', 'no reason to live',
  "can't go on", 'goodbye forever', 'nobody would miss me', 'disappear forever',
  'end it all', 'take my own life'
];

const HIGH_RISK_KEYWORDS = [
  'hopeless', 'worthless', 'empty inside', 'nothing matters',
  "can't take it anymore", 'so alone', 'no one cares', 'hate myself',
  'burden to everyone', 'dark thoughts', 'feel like dying'
];

// ── Quick (synchronous) crisis check ─────────────────────────────────────────

/**
 * Keyword-based pre-filter. Zero latency – runs before any AI call.
 * @returns {{ crisisFound: boolean, highRiskFound: boolean }}
 */
const quickCrisisCheck = (text) => {
  if (!text || typeof text !== 'string') return { crisisFound: false, highRiskFound: false };
  const lower = text.toLowerCase();
  return {
    crisisFound: CRISIS_KEYWORDS.some(kw => lower.includes(kw)),
    highRiskFound: HIGH_RISK_KEYWORDS.some(kw => lower.includes(kw))
  };
};

// ── Full AI-powered risk assessment ──────────────────────────────────────────

/**
 * Persist a risk assessment document and (optionally) a user notification.
 * @param {string|object} userId - Mongoose ObjectId or string
 * @param {string}  text       - Raw user text to analyse
 * @param {string}  source     - 'chat' | 'journal' | 'mood' | 'combined'
 * @param {string|null} sourceId - ID of the source document
 */
const performRiskAssessment = async (
  userId,
  text,
  source = 'chat',
  sourceId = null
) => {
  try {
    const { crisisFound } = quickCrisisCheck(text);

    // Fast path: crisis keywords → skip waiting for AI
    if (crisisFound) {
      const assessment = await RiskAssessment.create({
        user: userId,
        source,
        sourceId: sourceId || undefined,
        riskLevel: 'critical',
        scores: {
          stress: 90,
          anxiety: 85,
          depression: 80,
          loneliness: 75,
          suicidalIdeation: 90
        },
        detectedPatterns: ['crisis-language', 'suicidal-ideation'],
        urgency: 'immediate',
        recommendations: [
          'Contact crisis helpline immediately (988 or text HOME to 741741)',
          'Reach out to a trusted person right now',
          'Go to the nearest emergency room if in immediate danger'
        ],
        crisisResourcesShown: true,
        aiExplanation:
          'Critical risk detected via keyword analysis. Immediate intervention recommended.'
      });

      // Crisis notification for the user
      await Notification.create({
        user: userId,
        title: '🚨 We\'re here for you',
        message:
          'You seem to be going through something very difficult. Please reach out — help is available 24/7. Call or text 988.',
        type: 'crisis',
        actionUrl: '/support'
      }).catch(() => {}); // Never let a notification failure break the flow

      return assessment;
    }

    // Slow path: full AI analysis
    let analysis;
    let suggestions;
    try {
      analysis = await analyzeEmotionalDistress(text);
      suggestions = await generateCopingSuggestions(analysis);
    } catch {
      // If AI fails, use safe defaults so we still save a record
      const { getDefaultAnalysis } = require('./graniteService');
      analysis = getDefaultAnalysis();
      suggestions = getDefaultCopingSuggestions();
    }

    // Never escalate 'critical' from AI into DB as-is; cap at 'high' (crisis path handles real critical)
    const riskLevel =
      analysis.riskLevel === 'critical' ? 'high' : (analysis.riskLevel || 'low');

    const assessment = await RiskAssessment.create({
      user: userId,
      source,
      sourceId: sourceId || undefined,
      riskLevel,
      scores: {
        stress: analysis.stressLevel ?? 0,
        anxiety: analysis.anxiety?.score ?? 0,
        depression: analysis.depression?.score ?? 0,
        loneliness: analysis.loneliness?.score ?? 0,
        suicidalIdeation: analysis.suicidalIdeation?.score ?? 0
      },
      detectedPatterns: Array.isArray(analysis.detectedPatterns)
        ? analysis.detectedPatterns
        : [],
      urgency: analysis.urgency || 'low',
      recommendations: Array.isArray(suggestions) ? suggestions : getDefaultCopingSuggestions(),
      aiExplanation: analysis.explanation || ''
    });

    // Notify user if moderate or higher
    if (['moderate', 'high'].includes(riskLevel)) {
      const isHigh = riskLevel === 'high';
      await Notification.create({
        user: userId,
        title: 'Mental Health Check-In',
        message: isHigh
          ? 'We noticed some signs of distress. Please consider reaching out to a professional today.'
          : "We noticed you might be going through a tough time. Remember, help is available.",
        type: 'wellness',
        actionUrl: '/support'
      }).catch(() => {});
    }

    return assessment;
  } catch (err) {
    // Log but never throw — risk assessment is background work
    console.error('[RiskService] performRiskAssessment failed:', err.message);
    return null;
  }
};

// ── Wellness score computation ────────────────────────────────────────────────

/**
 * Compute a 0-100 wellness score from a daily log object.
 */
const computeWellnessScore = (log) => {
  if (!log) return 0;

  const weights = {
    sleep: 0.20,
    water: 0.10,
    exercise: 0.20,
    meditation: 0.15,
    nutrition: 0.15,
    screenTime: 0.10,
    energy: 0.10
  };

  let score = 0;

  // Sleep: 7-9 h → 100, 6-7 → 70, 5-6 → 40, <5 → 20
  const h = log.sleep?.hours ?? 0;
  const sleepScore =
    h >= 7 && h <= 9 ? 100 : h >= 6 ? 70 : h >= 5 ? 40 : 20;
  score += sleepScore * weights.sleep;

  // Water: 8+ glasses → 100
  score += Math.min(((log.water ?? 0) / 8) * 100, 100) * weights.water;

  // Exercise: 30+ min → 100
  score += Math.min(((log.exercise?.duration ?? 0) / 30) * 100, 100) * weights.exercise;

  // Meditation
  score += (log.meditation?.done ? 100 : 0) * weights.meditation;

  // Nutrition
  score += (((log.nutrition?.healthyEating ?? 5) / 10) * 100) * weights.nutrition;

  // Screen time: ≤4 h → 100, penalty of 15 per extra hour, floor 10
  const st = log.screenTime ?? 0;
  const stScore = st <= 4 ? 100 : Math.max(100 - (st - 4) * 15, 10);
  score += stScore * weights.screenTime;

  // Energy level
  score += (((log.energyLevel ?? 5) / 10) * 100) * weights.energy;

  return Math.round(Math.min(Math.max(score, 0), 100));
};

module.exports = { performRiskAssessment, quickCrisisCheck, computeWellnessScore };
