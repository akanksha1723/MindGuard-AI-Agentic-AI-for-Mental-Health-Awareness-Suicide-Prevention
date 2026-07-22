require('dotenv').config();
const { indexKnowledgeBase } = require('../services/ragService');
const connectDB = require('../config/database');

const run = async () => {
  // Connect so graniteService can initialise properly
  await connectDB();
  console.log('🔍 Starting RAG knowledge base indexing...');
  await indexKnowledgeBase();
  console.log('✅ RAG indexing complete!');
  process.exit(0);
};

run().catch(e => {
  console.error('❌ RAG indexing failed:', e.message);
  process.exit(1);
});
