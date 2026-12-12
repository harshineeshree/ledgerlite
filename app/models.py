from __future__ import annotations

import datetime as dt

from pydantic import BaseModel


class ExpenseIn(BaseModel):
    amount: float
    category: str
    date: dt.date
    description: str = ""


class Expense(ExpenseIn):
    id: int


class Summary(BaseModel):
    month: str
    total: float
    by_category: dict[str, float]
