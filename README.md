# Lumina

Turn PDFs into a place to ask questions, review and practise.

- `frontend/`: Angular app (landing page, sign-up, sign-in, dashboard, documents, PDF viewer with chat)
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

After upload, each PDF is processed in the background: text is extracted per page, split into chunks that never cross a page, embedded, and stored (vectors live in the `chunks` table and are searched with NumPy). Status goes `processing` then `ready`, or `no_text` for scanned PDFs, or `failed` (retry with `POST /api/documents/{id}/process`).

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

