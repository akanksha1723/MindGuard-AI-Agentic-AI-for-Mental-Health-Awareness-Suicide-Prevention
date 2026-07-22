const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const ChatSession = require('../models/ChatSession');
const { ragChat } = require('../services/ragService');
const { quickCrisisCheck, performRiskAssessment } = require('../services/riskService');

const CRISIS_RESOURCES = {
  message: "🚨 I'm very concerned about what you've shared. Please reach out for immediate help:",
  resources: [
    { name: 'National Suicide Prevention Lifeline (US)', contact: '988 or 1-800-273-8255', available: '24/7' },
    { name: 'Crisis Text Line', contact: 'Text HOME to 741741', available: '24/7' },
    { name: 'International Resources', contact: 'https://www.iasp.info/resources/Crisis_Centres/', available: '24/7' },
    { name: 'Emergency Services', contact: '911 (US) / 999 (UK) / 112 (EU)', available: '24/7' }
  ]
};

// POST /api/chat/session — create new session
router.post('/session', protect, async (req, res) => {
  try {
    const session = await ChatSession.create({
      user: req.user._id,
      sessionId: uuidv4(),
      messages: [],
      title: 'New Conversation'
    });
    res.status(201).json({ session });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/chat/sessions — list user sessions
router.get('/sessions', protect, async (req, res) => {
  try {
    const sessions = await ChatSession.find({ user: req.user._id })
      .select('sessionId title status createdAt updatedAt riskAssessment')
      .sort({ updatedAt: -1 })
      .limit(20);
    res.json({ sessions });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/chat/session/:sessionId — get session with messages
router.get('/session/:sessionId', protect, async (req, res) => {
  try {
    const session = await ChatSession.findOne({ sessionId: req.params.sessionId, user: req.user._id });
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    res.json({ session });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/chat/message — send message and get AI response
router.post('/message', protect, [
  body('sessionId').notEmpty().withMessage('Session ID required'),
  body('message').trim().isLength({ min: 1, max: 2000 }).withMessage('Message must be 1-2000 characters')
], validate, async (req, res) => {
  try {
    const { sessionId, message } = req.body;
    const session = await ChatSession.findOne({ sessionId, user: req.user._id });
    if (!session) return res.status(404).json({ error: 'Session not found.' });

    // Quick crisis check first
    const { crisisFound } = quickCrisisCheck(message);

    // Add user message
    session.messages.push({ role: 'user', content: message });

    // Generate AI response via RAG
    const recentMessages = session.messages.slice(-10); // last 10 for context
    const aiResponse = await ragChat(
      recentMessages.map(m => ({ role: m.role, content: m.content })),
      message
    );

    // Add AI response
    session.messages.push({
      role: 'assistant',
      content: crisisFound
        ? `${aiResponse}\n\n---\n${CRISIS_RESOURCES.message}`
        : aiResponse,
      metadata: { riskLevel: crisisFound ? 'critical' : 'low' }
    });

    // Update session title from first meaningful message
    if (session.messages.length === 2) {
      session.title = message.substring(0, 60) + (message.length > 60 ? '...' : '');
    }

    await session.save();

    // Background risk assessment (don't block response)
    performRiskAssessment(req.user._id, message, 'chat', session._id).catch(console.error);

    res.json({
      message: session.messages[session.messages.length - 1],
      crisisDetected: crisisFound,
      crisisResources: crisisFound ? CRISIS_RESOURCES : null
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/chat/session/:sessionId
router.delete('/session/:sessionId', protect, async (req, res) => {
  try {
    await ChatSession.findOneAndDelete({ sessionId: req.params.sessionId, user: req.user._id });
    res.json({ message: 'Session deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
