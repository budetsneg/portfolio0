"""
Виртуальный РОП — скрипт автоматического разбора звонков отдела продаж недвижимости
через Gemini API (аудио -> транскрибация -> чек-лист РОПа -> разбор ошибок -> CRM-таблица).

Запуск:
    pip install google-genai pydantic
    set GEMINI_API_KEY=your_api_key
    python analyze_calls.py ./audio ./output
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


class TranscriptTurn(BaseModel):
    time: str = Field(description="Таймкод реплики в формате MM:SS")
    role: Literal["Менеджер", "Клиент"]
    speaker: str = Field(description="Имя спикера, если прозвучало в звонке")
    text: str = Field(description="Дословная расшифровка реплики")


class ChecklistItem(BaseModel):
    criterion: str = Field(description="Пункт чек-листа РОПа")
    status: Literal["pass", "partial", "fail"]
    quote: str = Field(description="Подтверждающая цитата или описание пропуска")
    comment: str = Field(description="Короткий комментарий РОПа")


class CrmCard(BaseModel):
    client_name: str = Field(description="Имя клиента")
    manager_name: str = Field(description="Имя менеджера")
    project: str = Field(description="Интересующий ЖК")
    unit_type: str = Field(description="Тип квартиры (1к, 2к, евро-2 и т.д.)")
    budget_rub: str = Field(description="Бюджет клиента или 'Не выявлен'")
    financing: str = Field(description="Ипотека / трейд-ин / наличные / 'Не выявлено'")
    key_needs: str = Field(description="Ключевые потребности и мотивы покупки")
    office_visit: str = Field(description="Статус приглашения/записи в офис продаж")
    lead_temp: Literal["Горячий", "Тёплый", "Холодный"]
    next_step: str = Field(description="Рекомендованный следующий шаг для менеджера")
    rop_score: int = Field(ge=0, le=100, description="Итоговая оценка звонка 0..100")


class CallAuditResult(BaseModel):
    call_title: str = Field(description="Короткий заголовок разбора звонка")
    duration_sec: float = Field(description="Длительность звонка в секундах")
    summary: str = Field(description="Краткое резюме разговора (2-3 предложения)")
    transcript: list[TranscriptTurn]
    checklist: list[ChecklistItem] = Field(
        description="Проверка по 5 пунктам: потребность, бюджет, ипотека/условия, ценность ЖК, приглашение в офис"
    )
    strengths: list[str] = Field(description="Что менеджер сделал хорошо")
    mistakes: list[str] = Field(description="Ключевые ошибки и зоны потери конверсии")
    coaching_tip: str = Field(description="Конкретная фраза/действие для исправления")
    crm_card: CrmCard


SYSTEM_PROMPT = """
Ты — строгий, но конструктивный руководитель отдела продаж (РОП) в премиальном девелопменте.
Прослушай запись входящего звонка клиента в отдел продаж и выполни полный аудит:
1. Выполни точную диаризацию и расшифровку реплик с таймкодами (Менеджер / Клиент).
2. Проверь звонок по обязательному чек-листу из 5 пунктов:
   - Приветствие и выявление потребности
   - Уточнение бюджета
   - Презентация ипотеки и условий покупки
   - Презентация ценности ЖК
   - Приглашение в офис продаж с фиксацией даты/времени
3. Выдели сильные стороны и критические ошибки (где теряется горячий лид).
4. Заполни структурированную карточку клиента для CRM строго по фактам из разговора.
   Ничего не додумывай: если бюджет или ипотека не уточнены — так и пиши «Не выявлен».
""".strip()


def analyze_call(client: genai.Client, audio_path: Path) -> CallAuditResult:
    uploaded = client.files.upload(file=str(audio_path))
    try:
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                uploaded,
                "Проанализируй этот звонок отдела продаж и верни структурированный JSON строго по схеме.",
            ],
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                temperature=0.1,
                response_mime_type="application/json",
                response_schema=CallAuditResult,
            ),
        )
        return CallAuditResult.model_validate_json(response.text)
    finally:
        client.files.delete(name=uploaded.name)


def export_crm_csv(results: list[tuple[str, CallAuditResult]], csv_path: Path) -> None:
    headers = [
        "Файл звонка",
        "Клиент",
        "Менеджер",
        "ЖК",
        "Запрос",
        "Бюджет",
        "Финансирование",
        "Потребности",
        "Визит в офис",
        "Температура лида",
        "Оценка РОПа",
        "Следующий шаг",
    ]
    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f, delimiter=";")
        writer.writerow(headers)
        for filename, audit in results:
            c = audit.crm_card
            writer.writerow([
                filename,
                c.client_name,
                c.manager_name,
                c.project,
                c.unit_type,
                c.budget_rub,
                c.financing,
                c.key_needs,
                c.office_visit,
                c.lead_temp,
                f"{c.rop_score}/100",
                c.next_step,
            ])


def main() -> None:
    audio_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("./audio")
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("./output")
    out_dir.mkdir(parents=True, exist_ok=True)

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Установите переменную окружения GEMINI_API_KEY")

    client = genai.Client(api_key=api_key)
    audio_files = sorted(p for p in audio_dir.iterdir() if p.suffix.lower() in {".wav", ".mp3", ".m4a", ".ogg"})

    all_results: list[tuple[str, CallAuditResult]] = []
    for audio_file in audio_files:
        print(f"Анализ звонка: {audio_file.name} ...")
        audit = analyze_call(client, audio_file)
        all_results.append((audio_file.name, audit))

    json_out = out_dir / "analysis_results.json"
    json_out.write_text(
        json.dumps([{"file": fn, **a.model_dump()} for fn, a in all_results], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    csv_out = out_dir / "crm_leads.csv"
    export_crm_csv(all_results, csv_out)
    print(f"Готово! JSON: {json_out} | CRM CSV: {csv_out}")


if __name__ == "__main__":
    main()
