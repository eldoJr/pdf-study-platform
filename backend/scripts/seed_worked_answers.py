"""Seed the worked_books table from the static solutions data.

Run once (or re-run safely — it upserts by slug):
    cd backend && .venv/bin/python -m scripts.seed_worked_answers
"""
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.core.database import SessionLocal, engine
from app.core.schema import ensure_schema
from app import models  # noqa: registers tables
from app.models.worked_answers import WorkedBook

ensure_schema(engine)

AEM_CHAPTERS = [
    {
        "number": 1,
        "title": "First-Order ODEs",
        "sections": [
            {"number": "1.1", "title": "Basic Concepts. Modeling", "exercises": []},
            {"number": "1.2", "title": "Geometric Meaning of y′ = f(x, y). Direction Fields, Euler's Method", "exercises": []},
            {
                "number": "1.3",
                "title": "Separable ODEs. Modeling",
                "exercises": [
                    {
                        "id": "1.3-1", "number": 1,
                        "problem": "Solve the initial value problem y′ = x y², y(0) = 1.",
                        "steps": [
                            {"title": "Recognise the type", "text": "The right side is a product of a function of x and a function of y, so the equation is separable.", "math": "dy/dx = x · y²"},
                            {"title": "Separate the variables", "text": "Move every y to the left and every x to the right. This is allowed wherever y ≠ 0.", "math": "dy / y² = x dx"},
                            {"title": "Integrate both sides", "text": "Integrate each side with respect to its own variable and collect both constants into one.", "math": "−1/y = x²/2 + C"},
                            {"title": "Use the initial condition", "text": "Substitute x = 0 and y = 1 to find C.", "math": "−1/1 = 0 + C  ⇒  C = −1"},
                            {"title": "Solve for y", "text": "Put C back and solve the equation for y.", "math": "−1/y = x²/2 − 1  ⇒  y = 2 / (2 − x²)"},
                            {"title": "Check", "text": "Differentiate the answer and compare with x y².", "math": "y′ = 4x / (2 − x²)²  and  x y² = x · 4 / (2 − x²)²  ✓"},
                        ],
                        "result": "y = 2 / (2 − x²), valid for −√2 < x < √2",
                        "verified": False,
                    },
                    {
                        "id": "1.3-2", "number": 2,
                        "problem": "Find the solution of y′ = −2x y that satisfies y(0) = 3.",
                        "steps": [
                            {"title": "Separate the variables", "text": "Divide by y and multiply by dx.", "math": "dy / y = −2x dx"},
                            {"title": "Integrate", "text": "The left side gives a logarithm, the right side a power of x.", "math": "ln|y| = −x² + c"},
                            {"title": "Remove the logarithm", "text": "Exponentiate. The constant e^c and its sign combine into one constant C.", "math": "y = C e^(−x²)"},
                            {"title": "Apply y(0) = 3", "text": "At x = 0 the exponential equals 1.", "math": "3 = C · 1  ⇒  C = 3"},
                        ],
                        "result": "y = 3 e^(−x²)",
                        "verified": False,
                    },
                ],
            },
            {
                "number": "1.4",
                "title": "Exact ODEs. Integrating Factors",
                "exercises": [
                    {
                        "id": "1.4-1", "number": 1,
                        "problem": "Test for exactness and solve (2xy + 3) dx + (x² − 1) dy = 0.",
                        "steps": [
                            {"title": "Name M and N", "text": "Write the equation as M dx + N dy = 0.", "math": "M = 2xy + 3,  N = x² − 1"},
                            {"title": "Test for exactness", "text": "The equation is exact when ∂M/∂y equals ∂N/∂x.", "math": "∂M/∂y = 2x,  ∂N/∂x = 2x  ⇒  exact"},
                            {"title": "Integrate M with respect to x", "text": "This gives the potential function u, up to a function of y alone.", "math": "u = ∫(2xy + 3) dx = x²y + 3x + k(y)"},
                            {"title": "Find k(y)", "text": "Differentiate u with respect to y and set it equal to N.", "math": "x² + k′(y) = x² − 1  ⇒  k′ = −1  ⇒  k = −y"},
                            {"title": "Write the general solution", "text": "An exact equation is solved by u(x, y) = constant.", "math": "x²y + 3x − y = C"},
                        ],
                        "result": "x²y + 3x − y = C, or y = (C − 3x) / (x² − 1)",
                        "verified": False,
                    },
                ],
            },
            {
                "number": "1.5",
                "title": "Linear ODEs. Bernoulli Equation. Population Dynamics",
                "exercises": [
                    {
                        "id": "1.5-1", "number": 1,
                        "problem": "Solve the linear ODE y′ + y = eˣ with y(0) = 0.",
                        "steps": [
                            {"title": "Identify p and r", "text": "The standard form is y′ + p(x) y = r(x).", "math": "p = 1,  r = eˣ"},
                            {"title": "Find the integrating factor", "text": "Multiply by e^(∫p dx) so the left side becomes one derivative.", "math": "F = e^(∫1 dx) = eˣ"},
                            {"title": "Multiply through", "text": "The left side is now the derivative of the product y · eˣ.", "math": "(y eˣ)′ = e²ˣ"},
                            {"title": "Integrate", "text": "Integrate both sides and divide by eˣ.", "math": "y eˣ = e²ˣ/2 + C  ⇒  y = eˣ/2 + C e⁻ˣ"},
                            {"title": "Apply y(0) = 0", "text": "Substitute x = 0.", "math": "0 = 1/2 + C  ⇒  C = −1/2"},
                        ],
                        "result": "y = (eˣ − e⁻ˣ) / 2 = sinh x",
                        "verified": False,
                    },
                ],
            },
            {"number": "1.6", "title": "Orthogonal Trajectories", "exercises": []},
            {"number": "1.7", "title": "Existence and Uniqueness of Solutions", "exercises": []},
        ],
    },
    {
        "number": 2,
        "title": "Second-Order Linear ODEs",
        "sections": [
            {"number": "2.1", "title": "Homogeneous Linear ODEs of Second Order", "exercises": []},
            {
                "number": "2.2",
                "title": "Homogeneous Linear ODEs with Constant Coefficients",
                "exercises": [
                    {
                        "id": "2.2-1", "number": 1,
                        "problem": "Solve y″ − 5y′ + 6y = 0 with y(0) = 1, y′(0) = 0.",
                        "steps": [
                            {"title": "Write the characteristic equation", "text": "Try y = e^(λx). Each derivative brings down a factor λ.", "math": "λ² − 5λ + 6 = 0"},
                            {"title": "Find the roots", "text": "The quadratic factors into two distinct real roots.", "math": "(λ − 2)(λ − 3) = 0  ⇒  λ = 2, 3"},
                            {"title": "General solution", "text": "Two distinct real roots give two exponentials.", "math": "y = c₁ e²ˣ + c₂ e³ˣ"},
                            {"title": "Use both initial conditions", "text": "Set up one equation for y(0) and one for y′(0).", "math": "c₁ + c₂ = 1,   2c₁ + 3c₂ = 0"},
                            {"title": "Solve for the constants", "text": "Subtract twice the first equation from the second.", "math": "c₂ = −2,  c₁ = 3"},
                        ],
                        "result": "y = 3e²ˣ − 2e³ˣ",
                        "verified": False,
                    },
                    {
                        "id": "2.2-2", "number": 2,
                        "problem": "Solve y″ + 4y′ + 4y = 0 with y(0) = 2, y′(0) = −1.",
                        "steps": [
                            {"title": "Characteristic equation", "text": "Substitute y = e^(λx).", "math": "λ² + 4λ + 4 = (λ + 2)² = 0"},
                            {"title": "Double root", "text": "A repeated root λ = −2 needs a second solution x e^(−2x).", "math": "y = (c₁ + c₂x) e⁻²ˣ"},
                            {"title": "Apply y(0) = 2", "text": "At x = 0 only c₁ remains.", "math": "c₁ = 2"},
                            {"title": "Apply y′(0) = −1", "text": "Differentiate with the product rule, then set x = 0.", "math": "y′(0) = c₂ − 2c₁ = −1  ⇒  c₂ = 3"},
                        ],
                        "result": "y = (2 + 3x) e⁻²ˣ",
                        "verified": False,
                    },
                    {
                        "id": "2.2-3", "number": 3,
                        "problem": "Find the general solution of y″ + 2y′ + 5y = 0.",
                        "steps": [
                            {"title": "Characteristic equation", "text": "Substitute y = e^(λx).", "math": "λ² + 2λ + 5 = 0"},
                            {"title": "Complex roots", "text": "The discriminant is negative, so use the quadratic formula with i.", "math": "λ = (−2 ± √(4 − 20)) / 2 = −1 ± 2i"},
                            {"title": "Real form of the solution", "text": "Roots −a ± ωi give a decaying exponential times a cosine and a sine.", "math": "y = e⁻ˣ (A cos 2x + B sin 2x)"},
                        ],
                        "result": "y = e⁻ˣ (A cos 2x + B sin 2x)",
                        "verified": False,
                    },
                ],
            },
            {"number": "2.3", "title": "Differential Operators", "exercises": []},
            {"number": "2.4", "title": "Modeling of Free Oscillations of a Mass–Spring System", "exercises": []},
            {"number": "2.5", "title": "Euler–Cauchy Equations", "exercises": []},
        ],
    },
    {"number": 3, "title": "Higher Order Linear ODEs", "sections": []},
    {"number": 4, "title": "Systems of ODEs. Phase Plane. Qualitative Methods", "sections": []},
    {"number": 5, "title": "Series Solutions of ODEs. Special Functions", "sections": []},
    {
        "number": 6,
        "title": "Laplace Transforms",
        "sections": [
            {
                "number": "6.1",
                "title": "Laplace Transform. Linearity. First Shifting Theorem",
                "exercises": [
                    {
                        "id": "6.1-1", "number": 1,
                        "problem": "Find the Laplace transform of f(t) = 3t² − 2e⁴ᵗ.",
                        "steps": [
                            {"title": "Use linearity", "text": "The transform of a sum is the sum of the transforms, and constants come out.", "math": "ℒ{3t² − 2e⁴ᵗ} = 3ℒ{t²} − 2ℒ{e⁴ᵗ}"},
                            {"title": "Look up each transform", "text": "Use ℒ{tⁿ} = n!/sⁿ⁺¹ and ℒ{eᵃᵗ} = 1/(s − a).", "math": "ℒ{t²} = 2/s³,   ℒ{e⁴ᵗ} = 1/(s − 4)"},
                            {"title": "Combine", "text": "The result exists for s > 4.", "math": "3 · 2/s³ − 2/(s − 4)"},
                        ],
                        "result": "F(s) = 6/s³ − 2/(s − 4),  s > 4",
                        "verified": False,
                    },
                    {
                        "id": "6.1-2", "number": 2,
                        "problem": "Find ℒ{e⁻²ᵗ cos 3t}.",
                        "steps": [
                            {"title": "Start from the known transform", "text": "Without the exponential, the cosine transforms as follows.", "math": "ℒ{cos 3t} = s / (s² + 9)"},
                            {"title": "Apply the first shifting theorem", "text": "Multiplying by eᵃᵗ replaces s with s − a. Here a = −2, so s becomes s + 2.", "math": "ℒ{e⁻²ᵗ cos 3t} = (s + 2) / ((s + 2)² + 9)"},
                        ],
                        "result": "F(s) = (s + 2) / ((s + 2)² + 9)",
                        "verified": False,
                    },
                ],
            },
            {
                "number": "6.2",
                "title": "Transforms of Derivatives and Integrals. ODEs",
                "exercises": [
                    {
                        "id": "6.2-1", "number": 1,
                        "problem": "Solve y″ − 3y′ + 2y = 0, y(0) = 1, y′(0) = 0, using the Laplace transform.",
                        "steps": [
                            {"title": "Transform the derivatives", "text": "Use ℒ{y′} = sY − y(0) and ℒ{y″} = s²Y − s y(0) − y′(0).", "math": "(s²Y − s) − 3(sY − 1) + 2Y = 0"},
                            {"title": "Solve for Y", "text": "Collect the Y terms. This is the subsidiary equation.", "math": "Y (s² − 3s + 2) = s − 3  ⇒  Y = (s − 3) / ((s − 1)(s − 2))"},
                            {"title": "Partial fractions", "text": "Split Y into simple fractions using the cover-up rule.", "math": "Y = 2/(s − 1) − 1/(s − 2)"},
                            {"title": "Transform back", "text": "Each fraction 1/(s − a) comes from eᵃᵗ.", "math": "y = 2eᵗ − e²ᵗ"},
                            {"title": "Check", "text": "Both initial conditions hold.", "math": "y(0) = 2 − 1 = 1,   y′(0) = 2 − 2 = 0  ✓"},
                        ],
                        "result": "y(t) = 2eᵗ − e²ᵗ",
                        "verified": False,
                    },
                ],
            },
            {"number": "6.3", "title": "Unit Step Function. Second Shifting Theorem", "exercises": []},
        ],
    },
    {"number": 7, "title": "Linear Algebra: Matrices, Vectors, Determinants. Linear Systems", "sections": []},
    {"number": 8, "title": "Linear Algebra: Matrix Eigenvalue Problems", "sections": []},
]


def count_exercises(chapters: list) -> int:
    return sum(len(s.get("exercises", [])) for c in chapters for s in c.get("sections", []))


BOOKS = [
    {
        "slug": "advanced-engineering-mathematics-10th-edition",
        "subject": "Engineering",
        "title": "Advanced Engineering Mathematics",
        "edition": "10th Edition",
        "authors": "Erwin Kreyszig",
        "isbn": "9780470458365",
        "more_isbns": 0,
        "chapters": AEM_CHAPTERS,
    },
]

with SessionLocal() as db:
    for data in BOOKS:
        existing = db.query(WorkedBook).filter_by(slug=data["slug"]).first()
        chapters = data["chapters"]
        solutions_count = count_exercises(chapters)
        if existing:
            existing.subject = data["subject"]
            existing.title = data["title"]
            existing.edition = data["edition"]
            existing.authors = data["authors"]
            existing.isbn = data["isbn"]
            existing.more_isbns = data["more_isbns"]
            existing.chapters = chapters
            existing.solutions_count = solutions_count
            print(f"Updated: {data['slug']} ({solutions_count} exercises)")
        else:
            db.add(WorkedBook(
                slug=data["slug"],
                subject=data["subject"],
                title=data["title"],
                edition=data["edition"],
                authors=data["authors"],
                isbn=data["isbn"],
                more_isbns=data["more_isbns"],
                chapters=chapters,
                solutions_count=solutions_count,
            ))
            print(f"Inserted: {data['slug']} ({solutions_count} exercises)")
    db.commit()

print("Done.")
