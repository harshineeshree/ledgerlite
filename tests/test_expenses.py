from fastapi.testclient import TestClient

from app.main import create_app


def test_create_returns_201_with_an_id(client):
    r = client.post(
        "/expenses", json={"amount": 12.5, "category": "Food", "date": "2026-01-05", "description": "lunch"}
    )
    assert r.status_code == 201 and isinstance(r.json()["id"], int)


def test_create_echoes_fields(add):
    e = add(amount=12.5, category="Food", date="2026-01-05", description="lunch")
    assert (e["amount"], e["category"], e["date"], e["description"]) == (12.5, "Food", "2026-01-05", "lunch")


def test_description_defaults_to_empty(client):
    r = client.post("/expenses", json={"amount": 3, "category": "Food", "date": "2026-01-05"})
    assert r.json()["description"] == ""


def test_create_rejects_a_bad_date(client):
    r = client.post("/expenses", json={"amount": 3, "category": "Food", "date": "05/01/2026"})
    assert r.status_code == 422


def test_create_requires_a_category(client):
    assert client.post("/expenses", json={"amount": 3, "date": "2026-01-05"}).status_code == 422


def test_list_is_empty_at_first(client):
    assert client.get("/expenses").json() == []


def test_list_returns_expenses_in_creation_order(client, add):
    ids = [add(amount=a)["id"] for a in (5, 1, 3)]
    assert [e["id"] for e in client.get("/expenses").json()] == ids


def test_get_by_id(client, add):
    e = add(amount=7.25, description="taxi", category="Transport")
    got = client.get(f"/expenses/{e['id']}").json()
    assert (got["id"], got["amount"], got["category"]) == (e["id"], 7.25, "Transport")


def test_get_missing_is_404(client):
    assert client.get("/expenses/999").status_code == 404


def test_delete_returns_204_and_removes(client, add):
    e = add()
    assert client.delete(f"/expenses/{e['id']}").status_code == 204
    assert client.get(f"/expenses/{e['id']}").status_code == 404
    assert client.get("/expenses").json() == []


def test_categories_are_distinct_and_sorted(client, add):
    for c in ("Transport", "Food", "Rent", "Food"):
        add(category=c)
    assert client.get("/categories").json() == ["Food", "Rent", "Transport"]


def test_categories_empty(client):
    assert client.get("/categories").json() == []


def test_summary_totals_one_month(client, add):
    add(amount=10, date="2026-01-01")
    add(amount=5.5, date="2026-01-31")
    s = client.get("/summary", params={"month": "2026-01"}).json()
    assert (s["month"], s["total"]) == ("2026-01", 15.5)


def test_summary_groups_by_category(client, add):
    add(amount=10, category="Food")
    add(amount=2.5, category="Food")
    add(amount=4, category="Transport")
    assert client.get("/summary", params={"month": "2026-01"}).json()["by_category"] == {"Food": 12.5, "Transport": 4.0}


def test_summary_ignores_other_months(client, add):
    add(amount=10, date="2025-12-31")
    add(amount=1, date="2026-02-01")
    add(amount=3, date="2026-01-10")
    assert client.get("/summary", params={"month": "2026-01"}).json()["total"] == 3.0


def test_summary_of_an_empty_month_is_zero(client):
    s = client.get("/summary", params={"month": "2030-06"}).json()
    assert (s["total"], s["by_category"]) == (0.0, {})


def test_summary_rejects_a_bad_month(client):
    assert client.get("/summary", params={"month": "2026-13"}).status_code == 422
    assert client.get("/summary", params={"month": "Jan"}).status_code == 422


def test_amounts_add_up_to_the_cent(client, add):
    add(amount=0.1)
    add(amount=0.2)
    assert client.get("/summary", params={"month": "2026-01"}).json()["total"] == 0.3


def test_apps_do_not_share_data(add):
    add()
    assert TestClient(create_app()).get("/expenses").json() == []


def test_file_database_persists_across_apps(tmp_path):
    db = str(tmp_path / "ledger.db")
    first = TestClient(create_app(db))
    first.post("/expenses", json={"amount": 9, "category": "Food", "date": "2026-01-05"})
    assert [e["amount"] for e in TestClient(create_app(db)).get("/expenses").json()] == [9.0]


def test_ac1_percent_and_underscore_literal(client, add):
    add(description="50% off lunch")
    add(description="500 rupees")
    add(description="50 percent")
    
    res = client.get("/expenses", params={"q": "50%"}).json()
    descriptions = [e["description"] for e in res]
    assert descriptions == ["50% off lunch"]

    add(description="a_b")
    add(description="axb")
    add(description="a-b")

    res2 = client.get("/expenses", params={"q": "a_b"}).json()
    descriptions2 = [e["description"] for e in res2]
    assert descriptions2 == ["a_b"]


def test_ac2_case_insensitive_all_letters(client, add):
    add(description="café")
    res1 = client.get("/expenses", params={"q": "CAFÉ"}).json()
    assert len(res1) == 1
    assert res1[0]["description"] == "café"

    add(description="CAFÉ AU LAIT")
    res2 = client.get("/expenses", params={"q": "café"}).json()
    descriptions2 = [e["description"] for e in res2]
    assert "CAFÉ AU LAIT" in descriptions2

    add(description="über")
    res3 = client.get("/expenses", params={"q": "ÜBER"}).json()
    assert len(res3) == 1
    assert res3[0]["description"] == "über"


def test_ac3_existing_behaviour_unchanged(client, add):
    add(description="Lunch")
    res_lower = client.get("/expenses", params={"q": "lunch"}).json()
    assert len(res_lower) == 1
    assert res_lower[0]["description"] == "Lunch"

    res_upper = client.get("/expenses", params={"q": "LUNCH"}).json()
    assert len(res_upper) == 1
    assert res_upper[0]["description"] == "Lunch"

    # No q returns every expense
    add(description="Taxi")
    add(description="Rent")
    all_expenses = client.get("/expenses").json()
    assert len(all_expenses) == 3
    assert [e["description"] for e in all_expenses] == ["Lunch", "Taxi", "Rent"]

    # q matching nothing returns empty list with status 200
    res_none = client.get("/expenses", params={"q": "nonexistent12345"})
    assert res_none.status_code == 200
    assert res_none.json() == []










