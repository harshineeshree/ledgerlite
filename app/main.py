"""HTTP API and the browser page. Run with: uvicorn --factory app.main:create_app"""

from __future__ import annotations

import mimetypes
import sqlite3
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.db import Database, from_cents, to_cents
from app.models import Expense, ExpenseIn, Summary

MONTH = r"^\d{4}-(0[1-9]|1[0-2])$"
STATIC_DIR = Path(__file__).parent / "static"

# Windows can map .js to text/plain in the registry; browsers refuse ES modules served that way.
mimetypes.add_type("text/javascript", ".js")


def _expense(row: sqlite3.Row) -> Expense:
    return Expense(
        id=row["id"],
        amount=from_cents(row["amount_cents"]),
        category=row["category"],
        date=row["date"],
        description=row["description"],
    )


def create_app(db_path: str = ":memory:") -> FastAPI:
    app = FastAPI(title="ledgerlite", version="0.1.0")
    db = Database(db_path)
    app.state.db = db
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")

    @app.post("/expenses", status_code=201)
    def create_expense(body: ExpenseIn) -> Expense:
        new_id = db.execute(
            "INSERT INTO expenses (amount_cents, category, date, description) VALUES (?, ?, ?, ?)",
            (to_cents(body.amount), body.category, body.date.isoformat(), body.description),
        )
        return Expense(id=new_id, **body.model_dump())

    @app.get("/expenses")
    def list_expenses(q: str | None = None) -> list[Expense]:
        if q is not None and q != "":
            rows = db.query(
                "SELECT * FROM expenses WHERE description LIKE ? ORDER BY id",
                (f"%{q}%",),
            )
        else:
            rows = db.query("SELECT * FROM expenses ORDER BY id")
        return [_expense(r) for r in rows]

    @app.get("/expenses/{expense_id}")
    def get_expense(expense_id: int) -> Expense:
        rows = db.query("SELECT * FROM expenses WHERE id = ?", (expense_id,))
        if not rows:
            raise HTTPException(status_code=404)
        return _expense(rows[0])

    @app.delete("/expenses/{expense_id}", status_code=204)
    def delete_expense(expense_id: int) -> Response:
        db.execute("DELETE FROM expenses WHERE id = ?", (expense_id,))
        return Response(status_code=204)

    @app.get("/categories")
    def categories() -> list[str]:
        return [r["category"] for r in db.query("SELECT DISTINCT category FROM expenses ORDER BY category")]

    @app.get("/summary")
    def summary(month: str = Query(pattern=MONTH)) -> Summary:
        rows = db.query(
            "SELECT category, SUM(amount_cents) AS cents FROM expenses "
            "WHERE substr(date, 1, 7) = ? GROUP BY category ORDER BY category",
            (month,),
        )
        return Summary(
            month=month,
            total=from_cents(sum(r["cents"] for r in rows)),
            by_category={r["category"]: from_cents(r["cents"]) for r in rows},
        )

    return app
