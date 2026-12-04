"""Live check of the NVIDIA integration. Run from backend/ with NVIDIA_API_KEY set in .env:

    .venv/bin/python -m scripts.nvidia_smoke

Calls the real embedding, rerank and chat models once each and prints what came back.
It never prints the API key.
"""
import sys

from app.services.nvidia_client import NotConfigured, NvidiaError, make_client

PASSAGES = [
    "The mitochondrion produces most of the cell's ATP through oxidative phosphorylation.",
    "The nucleus stores DNA and controls gene expression.",
    "Ribosomes assemble proteins from amino acids.",
]
QUESTION = "Which organelle makes the cell's energy?"


def step(name: str, fn):
    try:
        result = fn()
    except NvidiaError as e:
        print(f"FAIL  {name}: {e}")
        return None
    print(f"ok    {name}")
    return result


def main() -> int:
    try:
        client = make_client()
    except NotConfigured:
        print("NVIDIA_API_KEY is empty. Add it to backend/.env and run again.")
        return 2

    failures = 0

    vectors = step("embeddings (passage)", lambda: client.embed(PASSAGES, input_type="passage"))
    if vectors:
        print(f"      {len(vectors)} vectors, {len(vectors[0])} dimensions")
    failures += vectors is None

    query = step("embeddings (query)", lambda: client.embed([QUESTION], input_type="query"))
    if query and vectors:
        import numpy as np

        sims = np.asarray(vectors) @ np.asarray(query[0])
        print(f"      closest passage by embedding: {int(sims.argmax())} (expected 0)")
    failures += query is None

    ranked = step("rerank", lambda: client.rerank(QUESTION, PASSAGES))
    if ranked:
        print(f"      order best first: {[i for i, _ in ranked]} (expected to start with 0)")
    failures += ranked is None

    reply = step(
        "chat",
        lambda: client.chat(
            [
                {"role": "system", "content": "Answer in one short sentence."},
                {"role": "user", "content": f"Using this text: {PASSAGES[0]}\nQuestion: {QUESTION}"},
            ],
            max_tokens=200,
        ),
    )
    if reply is not None:
        print(f"      {reply[:200]!r}")
    failures += reply is None

    client.close()
    print("\nAll checks passed." if not failures else f"\n{failures} check(s) failed.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
