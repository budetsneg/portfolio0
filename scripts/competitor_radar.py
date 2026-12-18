"""
AI-Радар конкурентов и Battlecards для отдела продаж застройщика.
Собирает актуальные прайсы, акции и отзывы по соседним ЖК -> через Gemini API
выявляет ценовые сдвиги и слабые места конкурентов -> обновляет матрицу рынка (CSV)
и генерирует готовые карточки аргументации (Battlecards) для менеджеров продаж.

Запуск:
    pip install google-genai pydantic
    set GEMINI_API_KEY=...
    python competitor_radar.py ./raw_snapshots.json ./market_snapshot.csv
"""

from __future__ import annotations

import csv
import json
import os
import sys
from pathlib import Path

from google import genai
from google.genai import types
from pydantic import BaseModel, Field


class CompetitorBattlecard(BaseModel):
    competitor_name: str
    avg_price_m2_rub: int
    delta_vs_alva_pct: float = Field(description="Разница цены за м² относительно ЖК «АЛЬВА» в %")
    active_promo: str = Field(description="Текущая акция / ипотечный оффер конкурента")
    detected_alert: str = Field(description="Ключевое изменение за последнюю неделю")
    buyer_pain_from_reviews: list[str] = Field(description="Реальные минусы из отзывов покупателей")
    alva_advantage: str = Field(description="Главный козырь ЖК «АЛЬВА» против этого конкурента")
    sales_reply_script: str = Field(description="Готовая фраза менеджера для отработки возражения на звонке")


class MarketDigest(BaseModel):
    week_summary: str
    competitors: list[CompetitorBattlecard]


SYSTEM_PROMPT = """
Ты — коммерческий аналитик и руководитель продуктового маркетинга девелопера ЖК «АЛЬВА» в Вологде
(7 этажей, песчаный клинкер, закрытый двор без машин, предчистовая white-box в цене, ориентир 120 000 ₽/м²).
Проанализируй выгрузку прайсов, акций и отзывов по новостройкам Вологды. Сформируй лаконичный отчёт
и практичные Battlecards для отдела продаж без агрессивного негатива — через факты и выгоду клиента.
""".strip()


def generate_market_digest(client: genai.Client, raw_data: dict) -> MarketDigest:
    resp = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=f"Сырые данные мониторинга конкурентов:\n{json.dumps(raw_data, ensure_ascii=False)}",
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            temperature=0.15,
            response_mime_type="application/json",
            response_schema=MarketDigest,
        ),
    )
    return MarketDigest.model_validate_json(resp.text)


def export_market_csv(digest: MarketDigest, csv_path: Path) -> None:
    headers = [
        "ЖК-конкурент",
        "Средняя цена/м² (₽)",
        "Разница vs АЛЬВА (%)",
        "Активная акция",
        "Сигнал недели",
        "Козырь ЖК «АЛЬВА»",
        "Фраза для менеджера",
    ]
    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(headers)
        for c in digest.competitors:
            w.writerow([
                c.competitor_name,
                c.avg_price_m2_rub,
                f"{c.delta_vs_alva_pct:+.1f}%",
                c.active_promo,
                c.detected_alert,
                c.alva_advantage,
                c.sales_reply_script,
            ])


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("./raw_snapshots.json")
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("./market_snapshot.csv")
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    raw = json.loads(src.read_text(encoding="utf-8"))
    digest = generate_market_digest(client, raw)
    export_market_csv(digest, out)
    print(f"Рыночный дайджест и Battlecards сохранены в {out}")


if __name__ == "__main__":
    main()
