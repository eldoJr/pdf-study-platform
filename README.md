# Lumina

Turn PDFs into a place to ask questions, review and practise.

- `frontend/`: Angular app (landing page, sign-up, sign-in, dashboard, documents)
- `backend/`: Python + FastAPI (auth API)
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

