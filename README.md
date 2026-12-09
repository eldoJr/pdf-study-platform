<div align="center">

# Lumina

**Turn your PDFs into a place to ask questions, review and practise.**

Upload a document, chat with it, and generate summaries, flashcards, quizzes and mock exams. Every answer cites the pages it came from.

![Angular](https://img.shields.io/badge/Angular-22-dd0031?logo=angular&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.128-009688?logo=fastapi&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.9%2B-3776ab?logo=python&logoColor=white)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-2.0-d71f00)
![NVIDIA NIM](https://img.shields.io/badge/AI-NVIDIA%20NIM-76b900?logo=nvidia&logoColor=white)

![Lumina dashboard](docs/screenshots/dashboard.png)

</div>

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [How it works](#how-it-works)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Deploying](#deploying)

## Features

| Area | What you get |
|---|---|
| **Chat with a PDF** | Ask questions next to the document. Answers are grounded in excerpts and cite pages like `[p. 14]`. Each citation is a link that scrolls the viewer to that page. |
| **Floating assistant** | A draggable, resizable assistant available on every page. Pick a document and ask from anywhere. |
| **Scanned PDFs (OCR)** | Pages with no text layer are read by a vision model. Progress shows as "Reading scanned pages: 34 of 86". |
| **Summaries** | Short or detailed, for the whole document or a page range, with sections, page references and key terms. |
| **Flashcards** | 5 to 30 cards per set. Progress is saved per card, and missed cards come back later in the round. |
| **Quizzes** | 5 to 20 multiple-choice and true or false questions. Answers stay on the server until you submit an attempt. |
| **Mock exams** | Build a timed practice test from your quizzes and flashcard sets, with a question bank and saved history. |
| **Challenges** | Turn a flashcard set into a game, starting with Match (pair every term with its definition against the clock). |
| **Worked answers** | Browse textbook exercises with step-by-step solutions and give feedback on each. |
| **Library and folders** | Documents, flashcards, quizzes, summaries and folders in one place, with sorting, filtering and folders you can share across the sidebar. |
| **Onboarding** | Username, subjects, goal and study frequency, saved step by step so a reload resumes where you stopped. |
| **Accessible by default** | Semantic HTML, keyboard focus states, `prefers-reduced-motion` support and status text next to every activity indicator. |

## Screenshots

| Study page | Library |
|---|---|
| ![Study page with chat](docs/screenshots/study-page.png) | ![Library](docs/screenshots/library.png) |

| Flashcards | Mock exam |
|---|---|
| ![Flashcard study](docs/screenshots/flashcards.png) | ![Mock exam](docs/screenshots/mock-exam.png) |

| Landing page |
|---|
| ![Landing page](docs/screenshots/landing.png) |

## Tech stack

**Frontend:** Angular 22 (standalone components, signals), TypeScript, SCSS, [pdf.js](https://mozilla.github.io/pdf.js/) (loaded only on the study page), [thinking-orbs](https://www.npmjs.com/package/thinking-orbs) engine for activity indicators.

**Backend:** FastAPI, SQLAlchemy 2, SQLite, Argon2 password hashing, JWT sessions in `HttpOnly` cookies, pypdf and pypdfium2 for text and page images, NumPy for vector search.

**AI:** NVIDIA NIM through an OpenAI-compatible endpoint (embeddings, reranking, chat and vision OCR).

## Getting started

### Prerequisites

- Python 3.9 or newer
- Node.js 22 or newer and npm
- An [NVIDIA API key](https://build.nvidia.com) for the AI features. Without one, uploads still work and documents stay "Not processed".

### 1. Backend

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cp .env.example .env     # then set SECRET_KEY and NVIDIA_API_KEY
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Generate a `SECRET_KEY`:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

### 2. Frontend

```bash
cd frontend
npm install
npx ng serve
```

Open <http://localhost:4200>. The dev server proxies `/api` to port 8000.

### 3. Check your AI setup (optional)

```bash
cd backend && .venv/bin/python -m scripts.nvidia_smoke
```

This checks your key against the real embedding, rerank and chat endpoints.

## Configuration

Set these in `backend/.env`.

| Variable | Default | Purpose |
|---|---|---|
| `SECRET_KEY` | none (required) | Signs session tokens. |
| `DATABASE_URL` | `sqlite:///./lumina.db` | Database connection string. |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS. |
| `NVIDIA_API_KEY` | empty | Enables embeddings, chat, reranking and OCR. |
| `NVIDIA_BASE_URL` | `https://integrate.api.nvidia.com/v1` | Point at a paid or self-hosted NIM. |
| `NVIDIA_REQUESTS_PER_MINUTE` | `35` | Per-process call cap. The free tier allows 40. `0` disables it. |
| `EMBED_MODEL` | `nvidia/nemotron-3.5-embed-1b` | Embedding model. |
| `RERANK_MODEL` | `nvidia/nemotron-3.5-rerank-1b` | Reranking model. |
| `CHAT_MODEL` | `nvidia/nemotron-3.5-lightning-30b-a3b` | Chat and study-material model. |
| `CHAT_DISABLE_THINKING` | `true` | Faster replies, and avoids empty answers from reasoning models. |
| `OCR_ENABLED` | `true` | Read scanned pages. |
| `OCR_MODEL` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Vision model for OCR. |
| `OCR_MAX_PAGES` | `200` | Scanned pages per document. |
| `OCR_CONCURRENCY` | `3` | Pages read in parallel. |
| `MAX_UPLOAD_MB` | `25` | Upload size limit. |
| `MAX_FOLDERS` | `50` | Folders per user. |
| `MIN_AGE_YEARS` | `13` | Minimum age at sign-up. |
| `GENERATION_CONTEXT_CHARS` | `24000` | Text sent to the model when generating study material. |

## How it works

### Processing a document

After upload, each PDF is processed in the background:

1. Text is extracted per page. Pages without a text layer are read by the vision model, and blank pages are skipped without an API call.
2. Text is split into chunks that never cross a page.
3. Chunks are embedded and stored in the `chunks` table. Vectors are searched with NumPy.

Status moves from `processing` to `ready`, or to `no_text` for unreadable scans or `failed` (retry with `POST /api/documents/{id}/process`).

### Answering a question

The model answers only from excerpts and cites `[p. N]`. How excerpts are chosen depends on the question (`scope`):

| Scope | When | Excerpts |
|---|---|---|
| `pages` | The question names pages ("explain page 5", "pages 3-4"). | The full text of those pages. |
| `overview` | "Summarize", "key terms", "main ideas". | An even sample of up to 14 chunks across the document. |
| `excerpts` | Everything else. | The 20 most similar chunks, reranked, top 5 kept. |

### Generating study material

Summaries, flashcards and quizzes are generated with the chat model. The model is asked for JSON, every item is validated, bad items are dropped, and a thin or malformed reply is retried once before returning a 502. Requests are synchronous and take about 5 to 15 seconds.

### Security

- Sessions are signed JWTs in `HttpOnly`, `SameSite=Lax` cookies.
- Documents and study material are private to their owner. Other users get 404.
- Uploads are checked by content (the `%PDF-` header and a successful parse), not by filename. Stored names are generated server-side.
- Date of birth is private and never returned by the API.

## API reference

All endpoints except auth and `GET /api/profile/options` need a signed-in session. Interactive docs are at <http://localhost:8000/docs> while the backend runs.

<details>
<summary><strong>Auth and account</strong></summary>

| Endpoint | Success | Errors |
|---|---|---|
| `POST /api/auth/signup` `{name, email, password}` | 201 + session cookie | 409 email taken, 422 invalid input |
| `POST /api/auth/login` `{email, password}` | 200 + session cookie | 401 wrong email or password |
| `GET /api/auth/me` | 200 current user | 401 not signed in |
| `POST /api/auth/logout` | 204, cookie cleared | |
| `PATCH /api/auth/me` | 200 updated name | |
| `POST /api/auth/password` | 204 | |
| `POST /api/auth/delete-account` | 204, removes documents, files and study material | |

</details>

<details>
<summary><strong>Documents and folders</strong></summary>

| Endpoint | Success | Errors |
|---|---|---|
| `POST /api/documents` (multipart `file`, optional `?folder_id=`) | 201 document | 413 over `MAX_UPLOAD_MB`, 422 not a readable, unencrypted PDF |
| `GET /api/documents` | 200 list, newest first | |
| `GET /api/documents/{id}` | 200 document | 404 |
| `GET /api/documents/{id}/file` | 200 the PDF, inline | 404 |
| `PATCH /api/documents/{id}` `{folder_id}` | 200 moved (or `null` to remove from a folder) | 404 |
| `POST /api/documents/{id}/process` | 202 re-run processing | 404 |
| `DELETE /api/documents/{id}` | 204, row and file removed | 404 |
| `GET/POST /api/folders`, `PATCH/DELETE /api/folders/{id}` | Names are 1 to 60 characters, unique per user | 409 duplicate |

</details>

<details>
<summary><strong>Chat</strong></summary>

`POST /api/documents/{id}/chat` with `{message, history}` returns `{answer, sources: [{page, text, score}], scope}`.

Errors: 409 not processed yet, 503 no API key, 502 NVIDIA unavailable.

</details>

<details>
<summary><strong>Study tools</strong></summary>

| Tool | Endpoints |
|---|---|
| Summaries | `POST /api/documents/{id}/summaries`, `GET/DELETE /api/summaries[/{id}]` |
| Flashcards | `POST /api/documents/{id}/flashcard-sets`, `GET /api/flashcard-sets[/{id}]`, `PATCH /api/flashcards/{id}`, `POST /api/flashcard-sets/{id}/reset` |
| Quizzes | `POST /api/documents/{id}/quizzes`, `GET /api/quizzes[/{id}]`, `POST /api/quizzes/{id}/attempts` |
| Practice tests | `POST/GET /api/practice-tests`, `PATCH/DELETE /api/practice-tests/{id}` |
| Challenges | `POST /api/flashcard-sets/{id}/challenges/{game}/results`, `GET .../challenges/{game}/best`, `POST/GET /api/flashcard-sets/{id}/match-results[/best]` |
| Worked answers | `GET /api/worked-answers/catalog`, `/subjects`, `/books/{slug}`, `/books/{slug}/exercises/{id}`, `POST .../feedback` |
| Dashboard | `GET /api/overview` |

</details>

<details>
<summary><strong>Profile and onboarding</strong></summary>

`GET /api/profile/options` (public), `GET/PATCH /api/profile`, `GET /api/profile/username-available`, `GET /api/profile/peers`.

The overview step shows "N other people are studying X" only when at least 10 other users picked that subject.

</details>

## Project structure

```text
.
├── backend/
│   ├── app/
│   │   ├── api/          # Routers: auth, documents, chat, study tools, profile
│   │   ├── core/         # Config, database, security, schema helper
│   │   ├── models/       # SQLAlchemy models
│   │   └── services/     # PDF processing, chunking, embeddings, RAG, generation
│   ├── scripts/          # nvidia_smoke.py, seed_worked_answers.py
│   └── tests/            # pytest suite
├── frontend/
│   └── src/app/          # Angular features: dashboard, library, pdf-viewer,
│                         # assistant, flashcards, quizzes, summaries, mock-exams,
│                         # challenges, worked-answers, onboarding, settings, shared
└── storage/              # Uploaded PDFs (git-ignored)
```

## Testing

```bash
cd backend
.venv/bin/python -m pytest
```

Build the frontend to check types and templates:

```bash
cd frontend
npx ng build
```

## Deploying

The free `build.nvidia.com` endpoint is a trial for prototyping: limited credits, about 40 requests per minute, no service guarantee, and models can be retired. For production:

- Point `NVIDIA_BASE_URL` (and `NVIDIA_RERANK_URL`) at a paid NVIDIA endpoint or a self-hosted NIM container serving the same models. No code changes are needed.
- Set `NVIDIA_REQUESTS_PER_MINUTE=0` if your endpoint has no cap.
- Set `COOKIE_SECURE=true` behind HTTPS.

Known limits when you scale beyond one server:

- Processing runs in the web process. A restart marks in-flight documents `failed` (they can be retried). Use a job queue such as RQ or Celery for several instances.
- The rate limiter is per process. With N workers, set `NVIDIA_REQUESTS_PER_MINUTE` to the cap divided by N.
- SQLite and local disk suit one server. Use Postgres (with pgvector) and object storage for several.
- Schema upgrades use a small add-column helper. Move to Alembic before bigger changes.

## Deploying to Vercel

Two Vercel projects from this repo, both linked to the same Git repository.

1. **API**: Root Directory `backend`. Vercel detects FastAPI from `app/main.py`. Environment variables:
   `SECRET_KEY` (32+ characters), `DATABASE_URL` (Postgres, e.g. Neon), `STORAGE_BACKEND=database`,
   `COOKIE_SECURE=true`, `MAX_UPLOAD_MB=4`, `NVIDIA_API_KEY`.
2. **Web**: Root Directory `frontend`. Before deploying, set the backend URL in `frontend/vercel.json` (the `/api` rewrite)
   with the API project's domain. The `/api/*` rewrite keeps the browser on one origin, so cookies work.

Limits on Vercel: request bodies are capped at 4.5 MB (so PDF uploads must be smaller), and document
processing runs after the response with a 300 second limit, so very large scanned PDFs may fail and need a retry.
