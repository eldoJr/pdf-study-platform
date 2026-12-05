# Lumina

Turn PDFs into a place to ask questions, review and practise.

- `frontend/`: Angular app (landing page, sign-up, sign-in, dashboard, documents, PDF viewer with chat, summaries, flashcards, quizzes, settings)
- `backend/`: Python + FastAPI (auth, documents, AI chat over your PDFs)
- `storage/`: uploaded PDFs (`storage/uploads/<user id>/`, git-ignored)

## Run locally

Backend (Python 3.9+):

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env   # then set SECRET_KEY (see the comment inside)
.venv/bin/uvicorn app.main:app --reload --port 8000
.venv/bin/python -m pytest      # run the tests
```

Frontend:

```bash
cd frontend
npm install
npx ng serve                    # http://localhost:4200, /api is proxied to port 8000
```

## Auth API

| Endpoint | Success | Errors |
|---|---|---|
| `POST /api/auth/signup` `{name, email, password}` | 201 + session cookie | 409 email taken, 422 invalid input |
| `POST /api/auth/login` `{email, password}` | 200 + session cookie | 401 wrong email or password |
| `GET /api/auth/me` | 200 current user | 401 not signed in |
| `POST /api/auth/logout` | 204, cookie cleared | |

Sessions are a signed JWT in an `HttpOnly`, `SameSite=Lax` cookie. Set `COOKIE_SECURE=true` behind HTTPS.

## Documents API

All endpoints need a signed-in session. Documents are private to their owner (other users get 404).

| Endpoint | Success | Errors |
|---|---|---|
| `POST /api/documents` (multipart field `file`) | 201 document | 413 over `MAX_UPLOAD_MB` (25), 422 not a readable, unencrypted PDF |
| `GET /api/documents` | 200 list, newest first | |
| `GET /api/documents/{id}` | 200 document | 404 |
| `GET /api/documents/{id}/file` | 200 the PDF, inline | 404 |
| `DELETE /api/documents/{id}` | 204, row and file removed | 404 |

Uploads are checked by content (`%PDF-` header and a successful parse), not by filename or content type. Stored names are generated server-side.

## AI features (NVIDIA)

One `NVIDIA_API_KEY` in `backend/.env` powers everything. Without it, uploads still work and documents stay "Not processed".

| Job | Default model | Setting |
|---|---|---|
| Embeddings | `nvidia/nemotron-3.5-embed-1b` | `EMBED_MODEL` |
| Reranking | `nvidia/nemotron-3.5-rerank-1b` | `RERANK_MODEL` |
| Chat | `nvidia/nemotron-3.5-lightning-30b-a3b` | `CHAT_MODEL` |

After upload, each PDF is processed in the background: text is extracted per page (pages with no text layer are read with a vision model, see below), split into chunks that never cross a page, embedded, and stored (vectors live in the `chunks` table and are searched with NumPy). Status goes `processing` then `ready`, or `no_text` for scanned PDFs, or `failed` (retry with `POST /api/documents/{id}/process`).

`POST /api/documents/{id}/chat` with `{message, history}` returns `{answer, sources: [{page, text, score}], scope}`. The model answers only from excerpts, citing `[p. N]`. How the excerpts are chosen depends on the question (`scope`):

| scope | When | Excerpts |
|---|---|---|
| `pages` | the question names pages ("explain page 5", "pages 3-4") | the full text of those pages |
| `overview` | "summarize", "key terms", "main ideas", "what is this about" | an even sample of up to 14 chunks across the whole document |
| `excerpts` | everything else | the 20 chunks most similar to the question, reranked, top 5 kept |

The chat model is a reasoning model. `CHAT_DISABLE_THINKING=true` (default) turns thinking off, which is faster and avoids the model spending its whole token budget thinking and returning nothing. An empty reply is reported as an error, never shown as "not found". Errors: 409 not processed yet, 503 no API key, 502 NVIDIA unavailable.

Check your key and the real endpoints (embedding size, rerank order, chat):

```bash
cd backend && .venv/bin/python -m scripts.nvidia_smoke
```

## Study page

`/documents/:id` shows the PDF (rendered with pdf.js, loaded only on this page) next to the chat. Page citations like `[p. 14]` in answers are links that scroll the viewer to that page. On small screens a Document/Chat switch shows one pane at a time. Citations to pages that do not exist in the document are left as plain text.

## Scanned PDFs (OCR)

Pages with no selectable text (scans, photos, "compressed" PDFs made of images) are read by a vision-language model, `nvidia/nemotron-3.5-super-vl-120b-a12b`, through the same endpoint and key as chat. Only pages that need it are sent, blank paper is skipped without an API call, and the page text then goes through the normal chunk, embed and chat pipeline. Progress shows as "Reading scanned pages: 34 of 86". A document with no readable text can be re-run with **Read again**.

Measured on a degraded synthetic scan (rotated, blurred, noisy, heavy JPEG): the vision model recovered 100% of the words in about 2.6 s per page, a CPU OCR engine 68%. Thinking is off for OCR; turning it on added time and no accuracy.

| Setting | Default | Meaning |
|---|---|---|
| `OCR_ENABLED` | true | Read scanned pages. |
| `OCR_MODEL` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Any OpenAI-compatible vision model on your endpoint. |
| `OCR_MAX_PAGES` | 200 | Scanned pages per document; larger documents are refused up front. |
| `OCR_CONCURRENCY` | 3 | Pages read in parallel. |
| `NVIDIA_REQUESTS_PER_MINUTE` | 35 | Cap on calls from this server process. NVIDIA's free tier allows 40. `0` = no cap. |

Rate-limit (429) and server errors are retried with backoff, honouring `Retry-After`.

## Deploying

The free `build.nvidia.com` endpoint is a trial for prototyping: limited credits, about 40 requests per minute, no service guarantee, and models can be retired. For production, point `NVIDIA_BASE_URL` (and `NVIDIA_RERANK_URL`) at a paid NVIDIA endpoint or at a self-hosted NIM container serving the same models, set `NVIDIA_REQUESTS_PER_MINUTE=0` if it has no cap, and set `COOKIE_SECURE=true` behind HTTPS. No code changes are needed.

Known limits to plan for when you scale beyond one server:
- Processing runs in the web process. A restart marks in-flight documents "failed" (they can be retried). Use a job queue (RQ or Celery) when you run several instances.
- The rate limiter is per process. With N workers set `NVIDIA_REQUESTS_PER_MINUTE` to the cap divided by N.
- SQLite and local disk suit one server. Use Postgres (with pgvector for search) and object storage for several.
- Schema upgrades are a small add-column helper; move to Alembic before bigger changes.

## Study tools

Summaries, flashcards and quizzes are generated from a processed document with the chat model. Each can cover the whole document or a page range, and everything cites the pages it came from. Create them from the study page, or from each tool's own page.

| Tool | Endpoints | Notes |
|---|---|---|
| Summaries | `POST /api/documents/{id}/summaries`, `GET/DELETE /api/summaries[/{id}]` | `length`: `short` or `detailed`. Overview, sections with page references, key terms. |
| Flashcards | `POST /api/documents/{id}/flashcard-sets`, `GET /api/flashcard-sets[/{id}]`, `PATCH /api/flashcards/{id}`, `POST /api/flashcard-sets/{id}/reset` | 5 to 30 cards. Progress (known or not) is saved per card. Cards you miss come back later in the round. |
| Quizzes | `POST /api/documents/{id}/quizzes`, `GET /api/quizzes[/{id}]`, `POST /api/quizzes/{id}/attempts` | 5 to 20 questions, multiple choice and true or false. Answers are never sent until an attempt is submitted. Option order is shuffled on the server. |
| Dashboard | `GET /api/overview` | Totals for documents, cards known and average quiz score. |

Generation reads up to `GENERATION_CONTEXT_CHARS` (24,000) of the chosen pages, spread evenly when the range is longer. The model is asked for JSON (`response_format: json_object`), every item is validated, bad items are dropped, and a thin or malformed reply is retried once before returning a 502. Requests are synchronous and take about 5 to 15 seconds.

## Account

`PATCH /api/auth/me` (name), `POST /api/auth/password`, `POST /api/auth/delete-account`. Deleting an account removes its documents, files and all study material.


## Onboarding

After sign-up, users go through `/welcome`: username and date of birth, subjects, an overview screen, goal, and study frequency. Each step is saved as it is answered, so a reload resumes at the first unanswered step. Accounts that have not finished it are sent to `/welcome` by the route guard.

- `GET /api/profile/options` (public), `GET /api/profile`, `PATCH /api/profile`, `GET /api/profile/username-available`, `GET /api/profile/peers`.
- The overview screen shows "N other people are studying X" only when at least 10 other users picked that subject. Otherwise it shows copy about how Lumina helps, with no numbers.
- Date of birth is private and never returned by `/api/auth/me`. The minimum age is `MIN_AGE_YEARS` (default 13).

## Folders

Documents can be grouped into folders on the Documents page. A document is in at most one folder. Deleting a folder keeps its documents.

- `GET/POST /api/folders`, `PATCH/DELETE /api/folders/{id}`. Names are 1 to 60 characters and unique per user, ignoring case. The limit is `MAX_FOLDERS` (default 50).
- `PATCH /api/documents/{id}` with `{"folder_id": <id or null>}` moves a document. `POST /api/documents?folder_id=` uploads straight into a folder.
- A folder is opened with `/library?tab=documents&folder=<id>`.

## Your library

Documents, flashcards, quizzes, summaries and folders live on one page, `/library`, with the tab in the address (`?tab=documents|flashcards|quizzes|summaries|folders`). The old `/documents`, `/flashcards`, `/quizzes` and `/summaries` list URLs redirect to the matching tab. Detail pages such as `/documents/:id` are unchanged. The sidebar lists your folders and has a "New folder" link.
