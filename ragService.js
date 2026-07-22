const fs = require('fs');
const path = require('path');
const { generateEmbedding, generateChatResponse } = require('./graniteService');

// Simple in-memory vector store.
// In production swap with Milvus / Pinecone / Redis VSS.
let vectorStore = [];
let indexingInProgress = false;

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Cosine similarity between two equal-length float arrays. */
const cosineSimilarity = (a, b) => {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom ? dot / denom : 0;
};

/** Split text into overlapping word-based chunks. */
const chunkText = (text, chunkSize = 400, overlap = 50) => {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  const step = Math.max(1, chunkSize - overlap);
  for (let i = 0; i < words.length; i += step) {
    const chunk = words.slice(i, i + chunkSize).join(' ');
    if (chunk.trim()) chunks.push(chunk);
    if (i + chunkSize >= words.length) break;
  }
  return chunks;
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Load and embed knowledge-base documents.
 * Called once at server start (via ragIndex.js script) or lazily on first request.
 */
const indexKnowledgeBase = async () => {
  if (indexingInProgress) return;
  indexingInProgress = true;

  // Resolve knowledge_base relative to this file's location
  const kbPath = path.resolve(__dirname, '../../rag/knowledge_base');

  if (!fs.existsSync(kbPath)) {
    console.warn('⚠️  RAG knowledge base directory not found. Skipping indexing.');
    indexingInProgress = false;
    return;
  }

  let files;
  try {
    files = fs.readdirSync(kbPath).filter(f => /\.(txt|md)$/i.test(f));
  } catch (err) {
    console.error('RAG: Cannot read knowledge base directory:', err.message);
    indexingInProgress = false;
    return;
  }

  if (files.length === 0) {
    console.warn('⚠️  No .txt/.md files found in knowledge base.');
    indexingInProgress = false;
    return;
  }

  console.log(`📚 RAG: Indexing ${files.length} document(s)…`);
  vectorStore = []; // reset before re-index

  for (const file of files) {
    try {
      const content = fs.readFileSync(path.join(kbPath, file), 'utf-8');
      const chunks = chunkText(content, 400, 50);

      for (let i = 0; i < chunks.length; i++) {
        const embedding = await generateEmbedding(chunks[i]);
        if (embedding) {
          vectorStore.push({ id: `${file}#${i}`, content: chunks[i], embedding, source: file });
        }
      }
    } catch (err) {
      console.error(`RAG: Error processing ${file}:`, err.message);
    }
  }

  console.log(`✅ RAG: ${vectorStore.length} chunks indexed.`);
  indexingInProgress = false;
};

/**
 * Retrieve the top-K most relevant context passages for a given query.
 * Returns an empty string if the vector store is empty or embeddings are unavailable.
 */
const retrieveContext = async (query, topK = 3) => {
  if (vectorStore.length === 0) return '';

  let queryEmbedding;
  try {
    queryEmbedding = await generateEmbedding(query);
  } catch {
    return '';
  }
  if (!queryEmbedding) return '';

  const scored = vectorStore
    .map(doc => ({ ...doc, score: cosineSimilarity(queryEmbedding, doc.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .filter(doc => doc.score > 0.4); // lower threshold for better recall

  if (scored.length === 0) return '';
  return scored.map(d => `[${d.source}]\n${d.content}`).join('\n\n---\n\n');
};

/**
 * RAG-augmented chat: inject relevant KB context into the last user message.
 */
const ragChat = async (messages, userQuery) => {
  // Avoid mutating the original array
  const msgs = messages.map(m => ({ ...m }));

  let context = '';
  try {
    context = await retrieveContext(userQuery);
  } catch {
    // context stays empty – the LLM will answer from its own knowledge
  }

  if (context && msgs.length > 0) {
    const last = msgs[msgs.length - 1];
    if (last.role === 'user') {
      last.content =
        `Relevant mental health information:\n${context}\n\n---\n\nUser message: ${last.content}`;
    }
  }

  return generateChatResponse(msgs);
};

/** How many chunks are currently indexed. */
const vectorStoreSize = () => vectorStore.length;

module.exports = { indexKnowledgeBase, retrieveContext, ragChat, vectorStoreSize };
