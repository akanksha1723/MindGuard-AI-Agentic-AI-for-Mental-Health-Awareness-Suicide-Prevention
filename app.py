"""
MindGuard AI  –  Python / FastAPI microservice
================================================
Provides AI-powered endpoints that complement the Node.js Express backend:

  POST /api/py/chat           – IBM Granite chat (RAG-augmented)
  POST /api/py/analyze        – Emotional-distress analysis (Granite)
  POST /api/py/suggest        – Coping-strategy suggestions (Granite)
  POST /api/py/embed          – Text embedding (IBM Slate)
  POST /api/py/crisis-check   – Keyword-based crisis pre-filter
  POST /api/py/wellness-score – Compute wellness score from a daily log
  GET  /api/py/health         – Health / readiness probe

Run locally:
    pip install -r requirements.txt
    uvicorn app:app --port 8000 --reload

Environment variables (mirror server/.env):
    WATSONX_API_KEY
    WATSONX_PROJECT_ID
    WATSONX_URL          (default: https://us-south.ml.cloud.ibm.com)
    GRANITE_MODEL_ID     (default: ibm/granite-13b-chat-v2)
    GRANITE_EMBEDDING_MODEL (default: ibm/slate-125m-english-rtrvr)
    RAG_KB_PATH          (default: rag/knowledge_base)
    ALLOWED_ORIGINS      (comma-separated, default: http://localhost:3000)

Disclaimer: This service is NOT a substitute for professional mental health care.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Bootstrap
# ---------------------------------------------------------------------------

load_dotenv(dotenv_path=Path(__file__).parent / "server" / ".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s – %(message)s",
)
logger = logging.getLogger("mindguard")

# ---------------------------------------------------------------------------
# watsonx.ai client
# ---------------------------------------------------------------------------

_WATSONX_URL = os.getenv("WATSONX_URL", "https://us-south.ml.cloud.ibm.com")
_API_KEY = os.getenv("WATSONX_API_KEY", "")
_PROJECT_ID = os.getenv("WATSONX_PROJECT_ID", "")
_GRANITE_MODEL = os.getenv("GRANITE_MODEL_ID", "ibm/granite-13b-chat-v2")
_EMBED_MODEL = os.getenv("GRANITE_EMBEDDING_MODEL", "ibm/slate-125m-english-rtrvr")


def _is_configured() -> bool:
    return bool(_API_KEY and _PROJECT_ID)


def _get_client():
    """Lazy-initialise the IBM watsonx.ai Python client."""
    if not _is_configured():
        raise RuntimeError("WATSONX_API_KEY and WATSONX_PROJECT_ID must be set.")
    try:
        from ibm_watsonx_ai import APIClient, Credentials  # type: ignore
        creds = Credentials(url=_WATSONX_URL, api_key=_API_KEY)
        return APIClient(credentials=creds, project_id=_PROJECT_ID)
    except ImportError as exc:
        raise RuntimeError(
            "ibm-watsonx-ai SDK not installed. Run: pip install ibm-watsonx-ai"
        ) from exc


# ---------------------------------------------------------------------------
# Crisis keyword lists (mirrors riskService.js)
# ---------------------------------------------------------------------------

_CRISIS_KEYWORDS: list[str] = [
    "suicide", "kill myself", "end my life", "want to die", "better off dead",
    "self harm", "hurt myself", "cutting myself", "no reason to live",
    "can't go on", "goodbye forever", "nobody would miss me", "disappear forever",
    "end it all", "take my own life",
]

_HIGH_RISK_KEYWORDS: list[str] = [
    "hopeless", "worthless", "empty inside", "nothing matters",
    "can't take it anymore", "so alone", "no one cares", "hate myself",
    "burden to everyone", "dark thoughts", "feel like dying",
]

_CRISIS_RESOURCES = {
    "message": "🚨 I'm very concerned about what you've shared. Please reach out for immediate help:",
    "resources": [
        {"name": "National Suicide Prevention Lifeline (US)", "contact": "988 or 1-800-273-8255", "available": "24/7"},
        {"name": "Crisis Text Line", "contact": "Text HOME to 741741", "available": "24/7"},
        {"name": "International Resources", "contact": "https://www.iasp.info/resources/Crisis_Centres/", "available": "24/7"},
        {"name": "Emergency Services", "contact": "911 (US) / 999 (UK) / 112 (EU)", "available": "24/7"},
    ],
}

# ---------------------------------------------------------------------------
# Granite system prompt (mirrors graniteService.js)
# ---------------------------------------------------------------------------

_SYSTEM_PROMPT = """You are MindGuard AI, a compassionate and empathetic mental health support assistant. Your role is to:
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
- International: https://www.iasp.info/resources/Crisis_Centres/"""

# ---------------------------------------------------------------------------
# Fallback helpers
# ---------------------------------------------------------------------------

def _default_analysis() -> dict[str, Any]:
    return {
        "stressLevel": 30,
        "anxiety": {"level": "low", "score": 20},
        "depression": {"level": "low", "score": 15},
        "loneliness": {"score": 20},
        "suicidalIdeation": {"detected": False, "score": 0},
        "dominantEmotion": "neutral",
        "sentiment": "neutral",
        "urgency": "low",
        "riskLevel": "low",
        "detectedPatterns": [],
        "explanation": "AI analysis unavailable – using safe defaults",
    }


def _default_suggestions() -> list[str]:
    return [
        "Try deep breathing: inhale for 4 counts, hold for 4, exhale for 6.",
        "Take a 10-minute walk outside to boost your mood naturally.",
        "Write in your journal about what you're feeling right now.",
        "Listen to calming music or practice a 5-minute meditation.",
        "Reach out to a trusted friend or family member today.",
    ]

# ---------------------------------------------------------------------------
# RAG – simple in-memory vector store
# ---------------------------------------------------------------------------

_vector_store: list[dict[str, Any]] = []


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    mag_a = math.sqrt(sum(x * x for x in a))
    mag_b = math.sqrt(sum(x * x for x in b))
    denom = mag_a * mag_b
    return dot / denom if denom else 0.0


def _chunk_text(text: str, chunk_size: int = 400, overlap: int = 50) -> list[str]:
    words = text.split()
    chunks: list[str] = []
    step = max(1, chunk_size - overlap)
    i = 0
    while i < len(words):
        chunk = " ".join(words[i : i + chunk_size])
        if chunk.strip():
            chunks.append(chunk)
        if i + chunk_size >= len(words):
            break
        i += step
    return chunks


async def _generate_embedding(text: str) -> list[float] | None:
    if not _is_configured():
        return None
    try:
        client = _get_client()
        from ibm_watsonx_ai.foundation_models import Embeddings  # type: ignore
        embeddings = Embeddings(
            model_id=_EMBED_MODEL,
            api_client=client,
        )
        result = embeddings.embed_documents([text[:512]])
        return result[0] if result else None
    except Exception as exc:
        logger.error("Embedding error: %s", exc)
        return None


async def _index_knowledge_base() -> None:
    """Load and embed knowledge-base documents into the in-memory vector store."""
    kb_path = Path(os.getenv("RAG_KB_PATH", "rag/knowledge_base"))
    if not kb_path.exists():
        logger.warning("RAG knowledge base directory not found: %s – skipping.", kb_path)
        return

    files = [f for f in kb_path.iterdir() if f.suffix.lower() in {".txt", ".md"}]
    if not files:
        logger.warning("No .txt/.md files found in knowledge base.")
        return

    logger.info("RAG: Indexing %d document(s)…", len(files))
    _vector_store.clear()

    for fp in files:
        try:
            content = fp.read_text(encoding="utf-8")
            chunks = _chunk_text(content, 400, 50)
            for idx, chunk in enumerate(chunks):
                embedding = await _generate_embedding(chunk)
                if embedding:
                    _vector_store.append(
                        {"id": f"{fp.name}#{idx}", "content": chunk, "embedding": embedding, "source": fp.name}
                    )
        except Exception as exc:
            logger.error("RAG: Error processing %s: %s", fp.name, exc)

    logger.info("RAG: %d chunks indexed.", len(_vector_store))


async def _retrieve_context(query: str, top_k: int = 3) -> str:
    if not _vector_store:
        return ""
    query_embedding = await _generate_embedding(query)
    if not query_embedding:
        return ""
    scored = sorted(
        [{"doc": d, "score": _cosine_similarity(query_embedding, d["embedding"])} for d in _vector_store],
        key=lambda x: x["score"],
        reverse=True,
    )
    relevant = [s for s in scored[:top_k] if s["score"] > 0.4]
    if not relevant:
        return ""
    return "\n\n---\n\n".join(f"[{s['doc']['source']}]\n{s['doc']['content']}" for s in relevant)

# ---------------------------------------------------------------------------
# Granite helpers
# ---------------------------------------------------------------------------

async def _call_granite_chat(messages: list[dict], *, max_new_tokens: int = 512, temperature: float = 0.7) -> str | None:
    if not _is_configured():
        return None
    try:
        client = _get_client()
        from ibm_watsonx_ai.foundation_models import ModelInference  # type: ignore
        model = ModelInference(model_id=_GRANITE_MODEL, api_client=client)
        response = model.chat(
            messages=messages,
            params={
                "max_new_tokens": max_new_tokens,
                "temperature": temperature,
                "top_p": 0.9,
                "repetition_penalty": 1.1,
            },
        )
        return response.get("choices", [{}])[0].get("message", {}).get("content")
    except Exception as exc:
        logger.error("Granite chat error: %s", exc)
        return None


async def _generate_chat_response(messages: list[dict], user_context: str = "") -> str:
    system_content = _SYSTEM_PROMPT + (f"\n\nUser context: {user_context}" if user_context else "")
    sanitized = [
        {"role": m["role"], "content": str(m["content"])[:4000]}
        for m in messages
        if m.get("role") in {"user", "assistant"}
    ]
    result = await _call_granite_chat(
        [{"role": "system", "content": system_content}, *sanitized],
        max_new_tokens=512,
        temperature=0.7,
    )
    return result or (
        "I'm here to support you. I'm experiencing a brief technical issue, but please know you're not alone. "
        "If you're in crisis, please call 988 (US) or text HOME to 741741 immediately."
    )


async def _analyze_emotional_distress(text: str) -> dict[str, Any]:
    if not _is_configured():
        return _default_analysis()

    safe_text = text[:2000].replace('"', "'")
    prompt = f"""Analyze the following text for mental health indicators. Return ONLY a valid JSON object with exactly these fields:
{{
  "stressLevel": <integer 0-100>,
  "anxiety": {{"level": "<low|medium|high>", "score": <integer 0-100>}},
  "depression": {{"level": "<low|medium|high>", "score": <integer 0-100>}},
  "loneliness": {{"score": <integer 0-100>}},
  "suicidalIdeation": {{"detected": <true|false>, "score": <integer 0-100>}},
  "dominantEmotion": "<emotion string>",
  "sentiment": "<positive|neutral|negative>",
  "urgency": "<low|moderate|high|immediate>",
  "riskLevel": "<low|moderate|high|critical>",
  "detectedPatterns": ["<pattern>"],
  "explanation": "<one sentence>"
}}

Text: "{safe_text}" """

    raw = await _call_granite_chat(
        [
            {"role": "system", "content": "You are a mental health NLP analyzer. Return ONLY valid JSON, nothing else."},
            {"role": "user", "content": prompt},
        ],
        max_new_tokens=400,
        temperature=0.1,
    )
    if not raw:
        return _default_analysis()

    match = re.search(r"\{[\s\S]*\}", raw)
    if match:
        try:
            parsed = json.loads(match.group())
            if isinstance(parsed.get("stressLevel"), (int, float)):
                return parsed
        except json.JSONDecodeError as exc:
            logger.error("JSON parse error in analyze: %s", exc)

    return _default_analysis()


async def _generate_coping_suggestions(emotion_profile: dict[str, Any]) -> list[str]:
    if not _is_configured():
        return _default_suggestions()

    safe_profile = json.dumps(emotion_profile)[:500]
    prompt = (
        f"Based on this emotional profile: {safe_profile}, suggest 5 specific, actionable coping strategies. "
        "Return ONLY a JSON array of strings. Each item should be 1-2 sentences."
    )
    raw = await _call_granite_chat(
        [
            {"role": "system", "content": "You are a mental health coach. Return only a JSON array of strings."},
            {"role": "user", "content": prompt},
        ],
        max_new_tokens=300,
        temperature=0.7,
    )
    if raw:
        match = re.search(r"\[[\s\S]*\]", raw)
        if match:
            try:
                arr = json.loads(match.group())
                if isinstance(arr, list) and arr:
                    return arr
            except json.JSONDecodeError:
                pass
    return _default_suggestions()

# ---------------------------------------------------------------------------
# Wellness score (mirrors riskService.js computeWellnessScore)
# ---------------------------------------------------------------------------

def _compute_wellness_score(log: dict[str, Any]) -> int:
    weights = dict(sleep=0.20, water=0.10, exercise=0.20, meditation=0.15,
                   nutrition=0.15, screen_time=0.10, energy=0.10)
    score = 0.0

    hours = (log.get("sleep") or {}).get("hours", 0)
    sleep_score = 100 if 7 <= hours <= 9 else 70 if hours >= 6 else 40 if hours >= 5 else 20
    score += sleep_score * weights["sleep"]

    score += min(((log.get("water", 0) / 8) * 100), 100) * weights["water"]

    exercise_min = (log.get("exercise") or {}).get("duration", 0)
    score += min(((exercise_min / 30) * 100), 100) * weights["exercise"]

    score += (100 if (log.get("meditation") or {}).get("done") else 0) * weights["meditation"]

    healthy_eating = (log.get("nutrition") or {}).get("healthyEating", 5)
    score += ((healthy_eating / 10) * 100) * weights["nutrition"]

    st = log.get("screenTime", 0)
    st_score = 100 if st <= 4 else max(100 - (st - 4) * 15, 10)
    score += st_score * weights["screen_time"]

    energy = log.get("energyLevel", 5)
    score += ((energy / 10) * 100) * weights["energy"]

    return int(min(max(round(score), 0), 100))

# ---------------------------------------------------------------------------
# App lifespan – index knowledge base on startup
# ---------------------------------------------------------------------------

@asynccontextmanager
async def _lifespan(app: FastAPI):  # noqa: ARG001
    logger.info("🧠 MindGuard AI Python service starting…")
    await _index_knowledge_base()
    logger.info("✅ MindGuard AI Python service ready.")
    yield
    logger.info("MindGuard AI Python service shutting down.")


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="MindGuard AI – Python Service",
    description="AI microservice powering IBM Granite chat, RAG, and mental health analytics.",
    version="1.0.0",
    docs_url="/api/py/docs",
    redoc_url="/api/py/redoc",
    lifespan=_lifespan,
)

_allowed_origins = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5000").split(",")
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

# ---------------------------------------------------------------------------
# Global error handler
# ---------------------------------------------------------------------------

@app.exception_handler(Exception)
async def _global_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled error on %s: %s", request.url.path, exc, exc_info=True)
    return JSONResponse(status_code=500, content={"error": "Internal server error."})

# ---------------------------------------------------------------------------
# Pydantic schemas
# ---------------------------------------------------------------------------

class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(user|assistant|system)$")
    content: str = Field(..., min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(..., min_length=1)
    user_context: str = Field(default="", max_length=500)
    use_rag: bool = Field(default=True)


class AnalyzeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)


class SuggestRequest(BaseModel):
    emotion_profile: dict[str, Any] = Field(default_factory=dict)


class EmbedRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)


class CrisisCheckRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)


class SleepLog(BaseModel):
    hours: float = Field(default=0.0, ge=0, le=24)


class ExerciseLog(BaseModel):
    duration: float = Field(default=0.0, ge=0)  # minutes


class MeditationLog(BaseModel):
    done: bool = False


class NutritionLog(BaseModel):
    healthyEating: float = Field(default=5.0, ge=0, le=10)


class WellnessLogRequest(BaseModel):
    sleep: SleepLog = Field(default_factory=SleepLog)
    water: float = Field(default=0.0, ge=0)           # glasses
    exercise: ExerciseLog = Field(default_factory=ExerciseLog)
    meditation: MeditationLog = Field(default_factory=MeditationLog)
    nutrition: NutritionLog = Field(default_factory=NutritionLog)
    screenTime: float = Field(default=0.0, ge=0)       # hours
    energyLevel: float = Field(default=5.0, ge=0, le=10)

# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.get("/api/py/health", tags=["System"])
async def health():
    """Readiness / liveness probe."""
    return {
        "status": "OK",
        "service": "MindGuard AI Python",
        "version": "1.0.0",
        "watsonx_configured": _is_configured(),
        "rag_chunks_indexed": len(_vector_store),
    }


@app.post("/api/py/chat", tags=["AI"])
async def chat(body: ChatRequest):
    """
    IBM Granite RAG-augmented chat.
    Optionally injects relevant mental-health knowledge-base context.
    Returns the AI reply and a crisis flag.
    """
    messages = [m.model_dump() for m in body.messages]
    user_query = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")

    # Crisis check
    lower = user_query.lower()
    crisis_found = any(kw in lower for kw in _CRISIS_KEYWORDS)
    high_risk_found = any(kw in lower for kw in _HIGH_RISK_KEYWORDS)

    if body.use_rag:
        context = await _retrieve_context(user_query)
        if context:
            for msg in reversed(messages):
                if msg["role"] == "user":
                    msg["content"] = (
                        f"Relevant mental health information:\n{context}\n\n---\n\nUser message: {msg['content']}"
                    )
                    break

    ai_reply = await _generate_chat_response(messages, body.user_context)

    if crisis_found:
        ai_reply = f"{ai_reply}\n\n---\n{_CRISIS_RESOURCES['message']}"

    return {
        "reply": ai_reply,
        "crisis_detected": crisis_found,
        "high_risk_detected": high_risk_found,
        "crisis_resources": _CRISIS_RESOURCES if crisis_found else None,
    }


@app.post("/api/py/analyze", tags=["AI"])
async def analyze(body: AnalyzeRequest):
    """
    Analyze text for emotional distress using IBM Granite.
    Returns a structured JSON object with risk scores.
    """
    analysis = await _analyze_emotional_distress(body.text)
    return {"analysis": analysis}


@app.post("/api/py/suggest", tags=["AI"])
async def suggest(body: SuggestRequest):
    """
    Generate 5 personalized coping suggestions from an emotion profile.
    """
    if not body.emotion_profile:
        return {"suggestions": _default_suggestions()}
    suggestions = await _generate_coping_suggestions(body.emotion_profile)
    return {"suggestions": suggestions}


@app.post("/api/py/embed", tags=["AI"])
async def embed(body: EmbedRequest):
    """
    Generate a text embedding using IBM Slate (watsonx.ai).
    """
    if not _is_configured():
        raise HTTPException(status_code=503, detail="watsonx.ai not configured.")
    embedding = await _generate_embedding(body.text)
    if embedding is None:
        raise HTTPException(status_code=502, detail="Embedding generation failed.")
    return {"embedding": embedding, "dimensions": len(embedding)}


@app.post("/api/py/crisis-check", tags=["Safety"])
async def crisis_check(body: CrisisCheckRequest):
    """
    Fast keyword-based crisis pre-filter. Zero-latency, no AI call.
    """
    lower = body.text.lower()
    crisis_found = any(kw in lower for kw in _CRISIS_KEYWORDS)
    high_risk_found = any(kw in lower for kw in _HIGH_RISK_KEYWORDS)
    return {
        "crisis_found": crisis_found,
        "high_risk_found": high_risk_found,
        "resources": _CRISIS_RESOURCES if crisis_found else None,
    }


@app.post("/api/py/wellness-score", tags=["Analytics"])
async def wellness_score(body: WellnessLogRequest):
    """
    Compute a 0-100 wellness score from a daily activity log.
    Algorithm mirrors the Node.js computeWellnessScore in riskService.js.
    """
    score = _compute_wellness_score(body.model_dump())
    level = "excellent" if score >= 80 else "good" if score >= 60 else "fair" if score >= 40 else "needs attention"
    return {"score": score, "level": level}
