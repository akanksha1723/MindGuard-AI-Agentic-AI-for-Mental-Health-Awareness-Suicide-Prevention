const {
  getWatsonxClient,
  GRANITE_MODEL_ID,
  GRANITE_EMBEDDING_MODEL,
  PROJECT_ID,
  isConfigured
} = require('../config/watsonx');

// ── System prompt ─────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are MindGuard AI, a compassionate and empathetic mental health support assistant. Your role is to:
- Listen actively and respond with empathy and care
- Provide emotional support without judgment
- Share evidence-based coping strategies and wellness tips
- Educate about mental health topics
- Detect signs of emotional distress and respond appropriately
- ALWAYS recommend professional help when needed
- In crisis situations, IMMEDIATELY provide emergency resources

IMPORTANT RULES:
- You are NOT a therapist or medical professional
- NEVER provide medical diagnoses
- ALWAYS maintain user privacy and dignity
- NEVER encourage harmful behavior
- If suicidal thoughts or self-harm are mentioned, ALWAYS provide crisis resources
- Remain calm, warm, and supportive at all times
- Keep responses concise (2-4 paragraphs) unless more detail is needed

Crisis resources to mention when needed:
- National Suicide Prevention Lifeline (US): 988 or 1-800-273-8255
- Crisis Text Line: Text HOME to 741741
- International: https://www.iasp.info/resources/Crisis_Centres/`;

// ── Fallback helpers ──────────────────────────────────────────────────────────
const getDefaultAnalysis = () => ({
  stressLevel: 30,
  anxiety: { level: 'low', score: 20 },
  depression: { level: 'low', score: 15 },
  loneliness: { score: 20 },
  suicidalIdeation: { detected: false, score: 0 },
  dominantEmotion: 'neutral',
  sentiment: 'neutral',
  urgency: 'low',
  riskLevel: 'low',
  detectedPatterns: [],
  explanation: 'AI analysis unavailable – using safe defaults'
});

const getDefaultCopingSuggestions = () => [
  'Try deep breathing: inhale for 4 counts, hold for 4, exhale for 6.',
  'Take a 10-minute walk outside to boost your mood naturally.',
  "Write in your journal about what you're feeling right now.",
  'Listen to calming music or practice a 5-minute meditation.',
  'Reach out to a trusted friend or family member today.'
];

// ── Helpers ───────────────────────────────────────────────────────────────────
/**
 * Safely call the Granite chat API.
 * Returns null on any error so callers can fall back gracefully.
 */
const callGranitechat = async (messages, params = {}) => {
  if (!isConfigured()) return null;
  try {
    const client = getWatsonxClient();
    const response = await client.textChat({
      modelId: GRANITE_MODEL_ID,
      projectId: PROJECT_ID,
      messages,
      parameters: {
        max_new_tokens: params.max_new_tokens ?? 512,
        temperature: params.temperature ?? 0.7,
        top_p: params.top_p ?? 0.9,
        repetition_penalty: params.repetition_penalty ?? 1.1
      }
    });
    return response?.result?.choices?.[0]?.message?.content ?? null;
  } catch (err) {
    console.error('[Granite] chat error:', err.message);
    return null;
  }
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Generate an empathetic chat response using IBM Granite.
 */
const generateChatResponse = async (messages, userContext = '') => {
  const systemContent =
    SYSTEM_PROMPT + (userContext ? `\n\nUser context: ${userContext}` : '');

  // Filter to only valid roles for the API (no metadata/system duplication)
  const sanitized = messages
    .filter(m => ['user', 'assistant'].includes(m.role))
    .map(m => ({ role: m.role, content: String(m.content).substring(0, 4000) }));

  const formattedMessages = [
    { role: 'system', content: systemContent },
    ...sanitized
  ];

  const result = await callGranitechat(formattedMessages, {
    max_new_tokens: 512,
    temperature: 0.7,
    top_p: 0.9,
    repetition_penalty: 1.1
  });

  return (
    result ??
    "I'm here to support you. I'm experiencing a brief technical issue, but please know you're not alone. If you're in crisis, please call 988 (US) or text HOME to 741741 immediately."
  );
};

/**
 * Analyze text for emotional distress. Returns a structured JSON object.
 */
const analyzeEmotionalDistress = async (text) => {
  if (!isConfigured()) return getDefaultAnalysis();

  const safeText = String(text).substring(0, 2000).replace(/"/g, "'");

  const prompt = `Analyze the following text for mental health indicators. Return ONLY a valid JSON object with exactly these fields:
{
  "stressLevel": <integer 0-100>,
  "anxiety": {"level": "<low|medium|high>", "score": <integer 0-100>},
  "depression": {"level": "<low|medium|high>", "score": <integer 0-100>},
  "loneliness": {"score": <integer 0-100>},
  "suicidalIdeation": {"detected": <true|false>, "score": <integer 0-100>},
  "dominantEmotion": "<emotion string>",
  "sentiment": "<positive|neutral|negative>",
  "urgency": "<low|moderate|high|immediate>",
  "riskLevel": "<low|moderate|high|critical>",
  "detectedPatterns": ["<pattern>"],
  "explanation": "<one sentence>"
}

Text: "${safeText}"`;

  const raw = await callGranitechat(
    [
      { role: 'system', content: 'You are a mental health NLP analyzer. Return ONLY valid JSON, nothing else.' },
      { role: 'user', content: prompt }
    ],
    { max_new_tokens: 400, temperature: 0.1 }
  );

  if (!raw) return getDefaultAnalysis();

  try {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      // Validate required numeric fields
      if (typeof parsed.stressLevel === 'number') return parsed;
    }
  } catch (parseErr) {
    console.error('[Granite] JSON parse error in analyzeEmotionalDistress:', parseErr.message);
  }
  return getDefaultAnalysis();
};

/**
 * Generate personalized coping suggestions based on an emotion profile.
 */
const generateCopingSuggestions = async (emotionProfile) => {
  if (!isConfigured()) return getDefaultCopingSuggestions();

  const safeProfile = JSON.stringify(emotionProfile).substring(0, 500);
  const prompt = `Based on this emotional profile: ${safeProfile}, suggest 5 specific, actionable coping strategies. Return ONLY a JSON array of strings. Each item should be 1-2 sentences.`;

  const raw = await callGranitechat(
    [
      { role: 'system', content: 'You are a mental health coach. Return only a JSON array of strings.' },
      { role: 'user', content: prompt }
    ],
    { max_new_tokens: 300, temperature: 0.7 }
  );

  if (!raw) return getDefaultCopingSuggestions();

  try {
    const match = raw.match(/\[[\s\S]*\]/);
    if (match) {
      const arr = JSON.parse(match[0]);
      if (Array.isArray(arr) && arr.length > 0) return arr;
    }
  } catch {
    // fall through
  }
  return getDefaultCopingSuggestions();
};

/**
 * Generate text embedding for RAG via IBM Slate.
 */
const generateEmbedding = async (text) => {
  if (!isConfigured()) return null;
  try {
    const client = getWatsonxClient();
    const response = await client.embedText({
      modelId: GRANITE_EMBEDDING_MODEL,
      projectId: PROJECT_ID,
      inputs: [String(text).substring(0, 512)]
    });
    return response?.result?.results?.[0]?.embedding ?? null;
  } catch (err) {
    console.error('[Granite] embedding error:', err.message);
    return null;
  }
};

module.exports = {
  generateChatResponse,
  analyzeEmotionalDistress,
  generateCopingSuggestions,
  generateEmbedding,
  getDefaultAnalysis,
  getDefaultCopingSuggestions,
  SYSTEM_PROMPT
};
