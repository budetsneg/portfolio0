"""
AI-Дефектовка и передача ключей — прототип модуля технадзора для застройщика.
Фото дефекта с осмотра квартиры -> Gemini Vision API (Structured Outputs) ->
классификация по СП/ГОСТ -> автомаршрутизация подрядчику с SLA ->
готовая дефектная ведомость (CSV / наряд в Jira / Bitrix24 / Telegram подрядчика).

Запуск:
    pip install google-genai pydantic
    set GEMINI_API_KEY=...
    python defect_inspector.py ./photos/window_defect.jpg "Кв. 42, корпус 1"
"""

from __future__ import annotations

import csv
import json
import os
import sys
from pathlib import Path
from typing import Literal

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

CONTRACTOR_ROUTING = {
    "Остекление и профиль": ("ООО «НордОкна»", 48),
    "Отделка white-box": ("СК «Отделка-Премиум»", 72),
    "Фасад и примыкания": ("ООО «ФасадТехСтрой»", 24),
    "Инженерные сети": ("ООО «ИнжСтройСервис»", 24),
}


class DefectReport(BaseModel):
    category: Literal["Остекление и профиль", "Отделка white-box", "Фасад и примыкания", "Инженерные сети"]
    defect_title: str = Field(description="Краткая формулировка дефекта для акта осмотра")
    norm_reference: str = Field(description="Релевантный СП или ГОСТ (например, ГОСТ 30674-2023, СП 71.13330)")
    severity: Literal["Критично", "Средне", "Косметика"]
    blocks_handover: bool = Field(description="Блокирует ли дефект подписание акта приёма-передачи ключей")
    evidence: str = Field(description="Что именно зафиксировано на фото")
    remediation_steps: str = Field(description="Конкретный объём работ для наряда подрядчику")
    estimated_rework_hours: float = Field(description="Оценка трудоёмкости устранения в часах")


SYSTEM_PROMPT = """
Ты — ведущий инженер строительного контроля (технадзор) премиального жилого комплекса.
По фотографии осмотра квартиры перед выдачей ключей определи тип строительного дефекта,
оцени критичность (блокирует ли передачу ключей), укажи релевантный СП/ГОСТ и сформулируй
лаконичное техническое задание для наряда подрядчику. Без воды, строго по видимым фактам.
""".strip()


def inspect_photo(client: genai.Client, image_path: Path, unit_label: str) -> dict:
    uploaded = client.files.upload(file=str(image_path))
    try:
        resp = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                uploaded,
                f"Объект: {unit_label}. Зафиксируй дефект на фото и верни структурированный акт по схеме.",
            ],
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                temperature=0.1,
                response_mime_type="application/json",
                response_schema=DefectReport,
            ),
        )
        report = DefectReport.model_validate_json(resp.text)
        contractor, sla_hours = CONTRACTOR_ROUTING[report.category]
        return {
            "unit": unit_label,
            "photo": image_path.name,
            "contractor": contractor,
            "sla_hours": sla_hours,
            **report.model_dump(),
        }
    finally:
        client.files.delete(name=uploaded.name)


def append_defect_csv(record: dict, csv_path: Path) -> None:
    is_new = not csv_path.exists()
    headers = [
        "Квартира",
        "Категория",
        "Дефект",
        "Норматив",
        "Критичность",
        "Блокирует ключи",
        "Подрядчик",
        "SLA (ч)",
        "Работы по наряду",
    ]
    with csv_path.open("a", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        if is_new:
            w.writerow(headers)
        w.writerow([
            record["unit"],
            record["category"],
            record["defect_title"],
            record["norm_reference"],
            record["severity"],
            "Да" if record["blocks_handover"] else "Нет",
            record["contractor"],
            record["sla_hours"],
            record["remediation_steps"],
        ])


def main() -> None:
    if len(sys.argv) < 2:
        print("Использование: python defect_inspector.py <photo.jpg> [квартира]")
        sys.exit(1)
    photo = Path(sys.argv[1])
    unit = sys.argv[2] if len(sys.argv) > 2 else "ЖК «АЛЬВА», Кв. №42"
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    record = inspect_photo(client, photo, unit)
    print(json.dumps(record, ensure_ascii=False, indent=2))
    append_defect_csv(record, Path("defects_register.csv"))


if __name__ == "__main__":
    main()
