from app.services.chunker import normalise, split_page


def test_short_page_is_one_chunk():
    text = "The mitochondrion produces most of the cell's ATP."
    assert split_page(text) == [text]


def test_tiny_or_empty_pages_are_skipped():
    assert split_page("") == []
    assert split_page("   \n  ") == []
    assert split_page("12") == []


def test_long_page_is_split_within_size_and_keeps_all_words():
    sentences = [f"Sentence number {i} talks about topic {i} in some detail." for i in range(60)]
    chunks = split_page(" ".join(sentences), size=300, overlap=40)
    assert len(chunks) > 3
    assert all(len(c) <= 300 for c in chunks)
    joined = " ".join(chunks)
    assert all(f"number {i} " in joined for i in range(60))


def test_consecutive_chunks_overlap():
    sentences = [f"Fact {i} is a distinct statement about subject {i}." for i in range(40)]
    chunks = split_page(" ".join(sentences), size=250, overlap=60)
    for earlier, later in zip(chunks, chunks[1:]):
        shared = [w for w in earlier.split()[-6:] if w in later.split()[:12]]
        assert shared, "expected some text carried across the boundary"


def test_unbroken_text_is_hard_split_without_looping():
    chunks = split_page("x" * 5000, size=1000, overlap=100)
    assert len(chunks) >= 5 and all(len(c) <= 1000 for c in chunks)


def test_normalise_cleans_pdf_extraction_noise():
    assert normalise("exam-\nple   text\x00 here") == "example text here"
    assert normalise("a\n\n\n\nb") == "a\n\nb"
