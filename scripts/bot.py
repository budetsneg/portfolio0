"""
Telegram-бот для мгновенной сборки персонального КП из Google-таблицы.
Принимает текстовую или голосовую заметку менеджера после звонка ->
извлекает критерии через Gemini API -> фильтрует Google Sheets ->
возвращает 2-3 лучших лота с расчётом семейной ипотеки и аргументами под клиента.

Запуск:
    pip install -r requirements.txt
    set TELEGRAM_BOT_TOKEN=...
    set GEMINI_API_KEY=...
    set GOOGLE_SHEET_ID=...
    python bot.py
"""

from __future__ import annotations

import asyncio
import csv
import os
import tempfile
from pathlib import Path
from typing import Optional

import gspread
from aiogram import Bot, Dispatcher, F
from aiogram.filters import CommandStart
from aiogram.types import Message
from google import genai
from google.genai import types
from pydantic import BaseModel, Field


class ClientQuery(BaseModel):
    client_profile: str = Field(description="Короткий портрет клиента (например, семья с ребёнком)")
    max_budget_rub: Optional[int] = Field(None, description="Максимальный бюджет в рублях")
    needs_kitchen_living: bool = Field(False, description="Нужна ли просторная кухня-гостиная")
    needs_quiet_yard: bool = Field(False, description="Важен ли тихий двор без машин")
    family_mortgage: bool = Field(False, description="Рассматривают ли семейную ипотеку 6%")
    key_priorities: list[str] = Field(default_factory=list, description="Главные пожелания клиента")


def calc_monthly_payment(price_rub: int, down_pct: float = 0.20, annual_rate: float = 0.06, years: int = 30) -> int:
    loan = price_rub * (1.0 - down_pct)
    r = annual_rate / 12.0
    n = years * 12
    payment = loan * (r * (1 + r) ** n) / ((1 + r) ** n - 1)
    return int(round(payment, -2))


def load_apartments() -> list[dict]:
    """Читает актуальную базу квартир из Google Sheets (или локальный CSV-фоллбек для теста)."""
    sheet_id = os.environ.get("GOOGLE_SHEET_ID")
    creds_path = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON")
    if sheet_id and creds_path and Path(creds_path).exists():
        gc = gspread.service_account(filename=creds_path)
        return gc.open_by_key(sheet_id).sheet1.get_all_records()

    csv_path = Path(__file__).parent / "apartments_db.csv"
    with csv_path.open("r", encoding="utf-8") as f:
        return list(csv.DictReader(f, delimiter=";"))


def match_apartments(rows: list[dict], q: ClientQuery, limit: int = 3) -> list[dict]:
    scored: list[tuple[int, int, dict]] = []
    for row in rows:
        price = int(row["price_rub"])
        if q.max_budget_rub and price > int(q.max_budget_rub * 1.03):
            continue
        score = 0
        if q.needs_quiet_yard and str(row["quiet_yard"]).strip().lower() == "да":
            score += 40
        if q.needs_kitchen_living and float(row["kitchen_living_m2"]) >= 18.5:
            score += 35
        if q.family_mortgage and str(row["family_mortgage_6pct"]).strip().lower() == "да":
            score += 15
        if "евро-2" in str(row["rooms"]).lower() or "2-комн" in str(row["rooms"]).lower():
            score += 15
        scored.append((score, -price, row))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [row for _, _, row in scored[:limit]]


def extract_query(client: genai.Client, text_note: Optional[str] = None, audio_path: Optional[Path] = None) -> ClientQuery:
    contents: list = []
    uploaded = None
    try:
        if audio_path:
            uploaded = client.files.upload(file=str(audio_path))
            contents.append(uploaded)
            contents.append("Расшифруй голосовую заметку менеджера и извлеки параметры поиска квартиры.")
        else:
            contents.append(f"Извлеки параметры подбора квартиры из заметки менеджера:\n{text_note}")

        resp = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=contents,
            config=types.GenerateContentConfig(
                temperature=0.0,
                response_mime_type="application/json",
                response_schema=ClientQuery,
            ),
        )
        return ClientQuery.model_validate_json(resp.text)
    finally:
        if uploaded:
            client.files.delete(name=uploaded.name)


def build_personalized_kp(client: genai.Client, q: ClientQuery, lots: list[dict]) -> str:
    lots_text = "\n".join(
        f"- Лот №{r['lot_id']} ({r['building']}, эт. {r['floor']}): {r['rooms']}, {r['area_m2']} м², "
        f"кухня-гостиная {r['kitchen_living_m2']} м², вид: {r['view_type']}, цена {int(r['price_rub']):,} ₽, "
        f"платёж по семейной ипотеке 6% (ПВ 20%, 30 лет): ~{calc_monthly_payment(int(r['price_rub'])):,} ₽/мес. "
        f"Особенности: {r['highlight']}"
        for r in lots
    )
    prompt = f"""
Собери лаконичное, тёплое персональное коммерческое предложение (КП) в Telegram для отправки покупателю.
Портрет клиента: {q.client_profile}
Приоритеты: {", ".join(q.key_priorities)}
Подобранные квартиры из Google-таблицы:
{lots_text}

Требования:
- Без воды и клише, спокойный деловой тон премиального застройщика.
- Для каждого лота выдели 2-3 аргумента именно под запрос этой семьи.
- В конце добавь мягкое приглашение на просмотр в шоурум.
""".strip()
    resp = client.models.generate_content(model="gemini-2.5-flash", contents=prompt)
    return resp.text.strip()


async def main() -> None:
    bot = Bot(token=os.environ["TELEGRAM_BOT_TOKEN"])
    dp = Dispatcher()
    ai = genai.Client(api_key=os.environ["GEMINI_API_KEY"])

    @dp.message(CommandStart())
    async def on_start(msg: Message) -> None:
        await msg.answer(
            "Отправьте текстовую или голосовую заметку после звонка — я подберу 2–3 квартиры "
            "из Google-таблицы и соберу персональное КП за несколько секунд."
        )

    @dp.message(F.text | F.voice)
    async def on_manager_note(msg: Message) -> None:
        status = await msg.answer("Анализирую заметку и подбираю лоты в Google-таблице…")
        audio_path = None
        try:
            if msg.voice:
                tmp = Path(tempfile.gettempdir()) / f"{msg.voice.file_unique_id}.ogg"
                await bot.download(msg.voice, destination=tmp)
                audio_path = tmp

            query = extract_query(ai, text_note=msg.text, audio_path=audio_path)
            lots = match_apartments(load_apartments(), query, limit=3)
            if not lots:
                await status.edit_text("По заданным параметрам подходящих лотов не найдено — попробуйте расширить бюджет.")
                return

            kp_text = build_personalized_kp(ai, query, lots)
            await status.edit_text(kp_text)
        finally:
            if audio_path and audio_path.exists():
                audio_path.unlink(missing_ok=True)

    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
