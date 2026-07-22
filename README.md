# MindGuard AI – Agentic AI for Mental Health Awareness & Suicide Prevention

> **Disclaimer:** MindGuard AI is not a replacement for professional medical advice, diagnosis, or treatment. Always seek the advice of a qualified mental health professional with any questions you may have.

## Overview

MindGuard AI is a modern, secure, and empathetic AI-powered web application that promotes mental health awareness, detects early signs of emotional distress, and connects users to appropriate support services. Built with IBM watsonx.ai, IBM Granite Models, RAG pipelines, and Agentic AI workflows.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React.js, Bootstrap 5, Chart.js |
| Backend | Node.js, Express.js |
| Database | MongoDB (Mongoose) |
| AI/ML | IBM watsonx.ai, IBM Granite Models, RAG |
| Workflows | IBM Langflow, IBM Orchestrate |
| Auth | JWT + bcryptjs |
| Deployment | IBM Cloud |

---

## Project Structure

```
mindguard-ai/
├── client/                   # React frontend
│   ├── public/
│   └── src/
│       ├── components/       # Reusable components
│       ├── pages/            # All pages
│       ├── context/          # Auth & App context
│       ├── hooks/            # Custom hooks
│       ├── services/         # API service calls
│       ├── utils/            # Helper utilities
│       └── styles/           # Global CSS
├── server/                   # Node.js backend
│   ├── config/               # DB & AI config
│   ├── controllers/          # Route controllers
│   ├── middleware/           # Auth, error handling
│   ├── models/               # MongoDB models
│   ├── routes/               # Express routes
│   ├── services/             # AI, RAG, email services
│   └── utils/                # Helpers
├── langflow/                 # IBM Langflow workflows
├── orchestrate/              # IBM Orchestrate agent config
├── rag/                      # RAG pipeline & knowledge base
├── docs/                     # API documentation
├── scripts/                  # Seed scripts & utilities
└── docker-compose.yml
```

---

## Quick Start

### Prerequisites
- Node.js >= 18
- MongoDB (local or Atlas)
- IBM Cloud account with watsonx.ai access

### 1. Clone & Install

```bash
git clone <repo-url>
cd mindguard-ai

# Install backend deps
cd server && npm install

# Install frontend deps
cd ../client && npm install
```

### 2. Configure Environment

```bash
# Server
cp server/.env.example server/.env
# Edit server/.env with your credentials

# Client
cp client/.env.example client/.env
```

### 3. Seed Database

```bash
cd server
npm run seed
```

### 4. Run Development

```bash
# From root
npm run dev   # starts both client and server concurrently
```

### 5. Access

- Frontend: http://localhost:3000
- Backend API: http://localhost:5000
- Admin Panel: http://localhost:3000/admin

---

## IBM watsonx.ai Setup

1. Create an IBM Cloud account at https://cloud.ibm.com
2. Provision a **watsonx.ai** instance
3. Create a project and note your **Project ID**
4. Generate an **API Key** from IAM
5. Add to `server/.env`:

```env
WATSONX_API_KEY=your_api_key
WATSONX_PROJECT_ID=your_project_id
WATSONX_URL=https://us-south.ml.cloud.ibm.com
GRANITE_MODEL_ID=ibm/granite-13b-chat-v2
```

---

## IBM Langflow Setup

1. Deploy Langflow on IBM Cloud (see `langflow/README.md`)
2. Import `langflow/mindguard_workflow.json`
3. Configure your watsonx.ai credentials in Langflow
4. Update `LANGFLOW_API_URL` in `.env`

---

## IBM Orchestrate Setup

See `orchestrate/README.md` for agent configuration steps.

---

## RAG Pipeline

The RAG pipeline uses a mental health knowledge base stored in `rag/knowledge_base/`. Documents are chunked, embedded via watsonx.ai, and stored in a vector store.

```bash
cd server
npm run rag:index   # Index knowledge base documents
```

---

## Deployment (IBM Cloud)

See `docs/DEPLOYMENT.md` for full IBM Cloud deployment guide.

---

## API Documentation

See `docs/API.md` for complete API reference.

---

## Testing

```bash
cd server
npm test             # Run backend tests

cd client
npm test             # Run frontend tests
```

---

## Security & Privacy

- All user data encrypted at rest and in transit
- JWT authentication with refresh tokens
- GDPR-compliant data handling
- Explainable AI — all predictions include confidence scores
- Users consent before any AI analysis
- No unnecessary data retention

---

## License

MIT License — see LICENSE file.

---

## Crisis Resources

If you or someone you know is in crisis:
- **National Suicide Prevention Lifeline (US):** 988 or 1-800-273-8255
- **Crisis Text Line:** Text HOME to 741741
- **International Association for Suicide Prevention:** https://www.iasp.info/resources/Crisis_Centres/
