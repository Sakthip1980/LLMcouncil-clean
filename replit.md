# LLM Council - Replit Setup

## Project Overview

LLM Council is a web application that allows you to query multiple Large Language Models (LLMs) simultaneously and synthesize their responses into a comprehensive answer. Instead of asking a single AI, you get opinions from multiple models (GPT, Claude, Gemini, Grok, etc.) through OpenRouter, which then review each other's work before a "Chairman" model produces the final response.

**Current State**: Fully functional and running in Replit environment

**Last Updated**: March 6, 2026

## Architecture

### Tech Stack
- **Backend**: FastAPI (Python 3.10+) with async support
  - Port: 8000 (localhost)
  - API: OpenRouter for multi-model LLM access
  - Storage: JSON files in `data/conversations/`
  
- **Frontend**: React + Vite
  - Port: 5000 (exposed to web)
  - UI: React with markdown rendering
  - State: Local component state with conversation persistence

### How It Works

1. **Stage 1: First Opinions** - User query sent to all configured LLMs individually
2. **Stage 2: Review** - Each LLM reviews and ranks other models' responses (anonymized)
3. **Stage 3: Final Response** - Chairman LLM synthesizes all responses into final answer

## Project Structure

```
.
├── backend/
│   ├── main.py          # FastAPI server and endpoints
│   ├── config.py        # Configuration (models, API keys)
│   ├── council.py       # Core council logic (3-stage process)
│   ├── openrouter.py    # OpenRouter API client
│   └── storage.py       # Conversation persistence
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── ChatInterface.jsx  # Main chat view
│   │   │   ├── ModelSelector.jsx  # Model selection dropdowns
│   │   │   ├── CostDisplay.jsx    # Per-prompt cost display
│   │   │   ├── Sidebar.jsx        # Sidebar with credits
│   │   │   ├── Stage1.jsx         # Individual responses
│   │   │   ├── Stage2.jsx         # Peer rankings
│   │   │   └── Stage3.jsx         # Final synthesis
│   │   ├── api.js       # Backend API client
│   │   └── App.jsx      # Main application
│   ├── vite.config.js   # Vite configuration
│   └── package.json     # Node.js dependencies
├── pyproject.toml       # Python dependencies (uv)
└── replit.md           # This file
```

## Configuration

### Environment Variables

- **OPENROUTER_API_KEY** (secret): API key for OpenRouter
  - Get yours at: https://openrouter.ai/
  - Stored in Replit Secrets
  - Required for all LLM operations

### LLM Models

Models can be selected from the frontend UI via dropdown menus, or configured as defaults in `backend/config.py`:

```python
COUNCIL_MODELS = [
    "openai/gpt-5-mini",
    "google/gemini-2.5-flash",
    "anthropic/claude-haiku-4.5",
    "x-ai/grok-4.1-fast",
]

CHAIRMAN_MODEL = "x-ai/grok-4.1-fast"
```

The frontend model selector overrides these defaults when models are selected.

## Recent Changes

### March 6, 2026 - Responsive Design (Mobile/Tablet/Desktop)
- **Breakpoint at 1024px**: below this, sidebar becomes a slide-over overlay with backdrop; above it the sidebar is always visible
- Hamburger button (☰) added to the chat header — visible only on mobile/tablet (<1024px)
- Sidebar gains a close button (×) in its header — visible only on mobile/tablet
- Clicking a conversation on mobile closes the sidebar automatically
- Clicking the dark backdrop closes the sidebar
- `App.jsx` manages `sidebarOpen` state (initialized based on window width)
- All component CSS files updated with `@media` breakpoints for compact/fluid layouts on small screens: `ChatInterface.css`, `ModelSelector.css`, `Stage1/2/3.css`, `Sidebar.css`, `App.css`
- Message bubbles expand to full width on mobile; input padding reduced; model selector dropdowns stack vertically on small screens

### March 6, 2026 - Production Deployment Fix
- **Root cause fixed**: `npx serve` (used to serve the built frontend in production) has no proxy capability, so `/api` requests from the React app never reached FastAPI on port 8000
- **Solution**: FastAPI now serves the built React frontend directly via `StaticFiles` mount and a catch-all `/{full_path:path}` route in `backend/main.py`
- `run.sh` simplified to `PORT=5000 uv run python -m backend.main` — no separate frontend server needed
- `backend/main.py` reads port from `PORT` env var (defaults to 8000 for dev workflows)
- Installed `aiofiles` Python package (required by FastAPI static file serving)

### March 5, 2026 - Five New Features (File Uploads, Export, Dark Mode, Search, Streaming)
- **File Uploads & Multimodal**: Paperclip button + drag-and-drop file attachment in ChatInterface. Images (jpg/png/gif/webp), documents (pdf/txt/csv/md), max 10MB per file, max 5 files. Client-side base64 encoding with previews. Backend `_build_multimodal_content()` sends images as `image_url` content parts and text files as inline text to OpenRouter. Server-side validation on both streaming and non-streaming paths. Attachment metadata (name, mime_type, size) persisted in conversation JSON (base64 data NOT stored).
- **Export Conversations**: `GET /api/conversations/{id}/export` generates downloadable Markdown with title/date header, user messages, council responses, and collapsible Stage 1/2 details. Export button in chat header triggers file download.
- **Dark Mode**: CSS custom properties (variables) defined in `index.css` under `:root` (light) and `[data-theme="dark"]` (dark, Catppuccin Mocha-inspired). All 9 component CSS files refactored to use variables. Toggle button in sidebar header stores preference in localStorage.
- **Conversation Search**: Search input in sidebar filters conversations by title in real-time (client-side).
- **Streaming Responses**: `query_model_stream()` async generator in openrouter.py uses `stream: True` with httpx streaming. Stage 1 streams all models in parallel via `asyncio.Queue` yielding `stage1_token` SSE events. Stage 3 streams chairman via `stage3_token` events. Frontend shows blinking cursor during streaming. Stage 2 remains non-streaming.
- New dependency: `python-multipart` for file upload endpoint

### March 5, 2026 - Advanced Model Filtering & Sorting
- Added collapsible filter panel above model dropdowns in ModelSelector
- **Cost filters**: Max input and max output cost per 1M tokens (models with unknown pricing excluded from cost filters)
- **Provider filter**: Clickable provider chips (57 providers, top ones like OpenAI/Google/Anthropic prioritized)
- **Sort options**: Name A-Z, Latest release, Cost low-to-high, Cost high-to-low
- Filters apply to both council member and chairman dropdowns simultaneously
- Backend now returns provider, created timestamp, and context_length fields from OpenRouter API
- Price display shows input cost (blue) / output cost (orange) per model; unknown pricing shown as "N/A"
- Filter count badge and "Clear all" button for quick filter management

### December 1, 2025 - Replit Setup
- Configured Vite to run on port 5000 with 0.0.0.0 host for Replit
- Updated backend to use port 8000 with 0.0.0.0 binding for Replit
- Set up Vite proxy to route /api requests to localhost:8000
- Added `allowedHosts: true` to Vite config to bypass host verification
- Configured CORS to allow all origins for Replit proxy
- Set up workflows for both frontend and backend servers
- Configured deployment settings for VM deployment
- Added OPENROUTER_API_KEY to Replit Secrets

### December 2, 2025 - Multi-turn Conversation Support
- Enhanced backend to support continuing conversations
- Updated all 3 council stages to use conversation history as context
- Models now aware of previous questions and council answers in follow-ups
- Fixed frontend input box to always display (not just for first message)
- Users can now ask follow-up questions and the council will maintain context
- Placeholder text changes: "Ask your question..." -> "Ask a follow-up question..."

### March 5, 2026 - Model Selection, Credits & Cost Tracking
- Added frontend model selector dropdowns (council members + chairman)
- Multi-select for council members, single-select for chairman, both with search
- Added OpenRouter credits display in sidebar (remaining / limit with progress bar)
- Added per-prompt cost tracking showing total cost, tokens, and per-stage breakdown
- Backend captures usage data from OpenRouter API responses
- New API endpoints: GET /api/credits, GET /api/models
- Models list cached for 5 minutes to avoid repeated API calls
- Frontend components: ModelSelector.jsx, CostDisplay.jsx

## Development

### Running on Replit

Both workflows are configured and auto-start:
- **Frontend**: Vite dev server on port 5000 (webview)
- **Backend**: FastAPI on port 8000 (console)

### Running Locally on Windows

**Prerequisites:**
1. Install Python 3.10+ - https://www.python.org/downloads/
2. Install Node.js - https://nodejs.org/ (includes npm)

**Simple Setup - One Click Start:**

1. Create `.env` file in the project root folder with:
   ```
   OPENROUTER_API_KEY=your_api_key_here
   ```
   (Get your API key from https://openrouter.ai/)

2. Double-click `run.bat` in the project root
   - This starts the backend (port 8000) and frontend (port 5000) in separate windows
   - Automatically opens browser to http://localhost:5000

**Manual Setup (if needed):**

Terminal 1 - Backend:
```bash
uv run python -m backend.main
```

Terminal 2 - Frontend:
```bash
cd frontend
npm run dev
```

Then open http://localhost:5000 in your browser.

### Making Changes

1. Frontend changes auto-reload via Vite HMR
2. Backend requires workflow restart for changes
3. Configuration changes require restart of both services

## Deployment

The project is configured for VM deployment:
- **Build**: `bash build.sh` - Installs Node deps and compiles React frontend into `frontend/dist/`
- **Run**: `bash run.sh` - Starts FastAPI on port 5000 (`PORT=5000 uv run python -m backend.main`)
- FastAPI serves both the API (`/api/*`) and the built React frontend static files on **port 5000** — no separate frontend server needed in production
- Root `/` and all unmatched routes serve `frontend/dist/index.html` (SPA routing)
- `/assets/*` serves compiled JS/CSS via `StaticFiles` mount
- In dev, backend runs on port 8000 (Vite proxies `/api` to it); in production, both run on port 5000 together

## User Preferences

None specified yet.

## Notes

- This is a "vibe code" project - meant as a fun exploration tool
- Conversation data stored locally in `data/conversations/`
- All LLM requests go through OpenRouter API
- Costs depend on your OpenRouter usage and model selection
