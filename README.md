# ledgerlite

A tiny expense tracker API (FastAPI + SQLite), used as the target repository for
Forgeline benchmark runs.

```bash
pip install -r requirements.txt
pytest
uvicorn --factory app.main:create_app
```

Then open http://127.0.0.1:8000 for the web page: list, add and delete expenses, and see this
month's spending by category. The page is plain HTML, CSS and JavaScript in `app/static/`, served
by the same FastAPI app; there is no build step. The JSON API is documented at `/docs`.

`pytest` also runs the page's JavaScript unit tests (`tests/js/`) with Node's built-in test runner
when `node` is installed, and skips them otherwise. No npm packages are needed.

Amounts are stored as integer cents. `create_app(db_path=":memory:")` builds an isolated app, so every test gets a fresh database.
