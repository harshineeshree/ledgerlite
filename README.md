# ledgerlite

A tiny expense tracker API (FastAPI + SQLite), used as the target repository for
Forgeline benchmark runs.

```bash
pip install -r requirements.txt
pytest
uvicorn --factory app.main:create_app
```

Amounts are stored as integer cents. `create_app(db_path=":memory:")` builds an isolated app, so every test gets a fresh database.
