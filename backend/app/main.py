from fastapi import FastAPI

app = FastAPI(title="PDF Study Platform")


@app.get("/health")
def health():
    return {"status": "ok"}
