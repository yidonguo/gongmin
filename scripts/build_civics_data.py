from __future__ import annotations

import json
import re
from pathlib import Path

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[1]
ENGLISH_PDF = ROOT / "uscis-civics-128.pdf"
CHINESE_PDF = ROOT / "chinese-civics-128.pdf"
OUTPUT_PATH = ROOT / "src" / "data" / "civicsData.json"

SECTION_TRANSLATIONS = {
    "AMERICAN GOVERNMENT": "美国政府",
    "A: Principles of American Government": "A: 美国政府的原理",
    "B: System of Government": "B: 政府制度",
    "C: Rights and Responsibilities": "C: 权利与责任",
    "AMERICAN HISTORY": "美国历史",
    "A: Colonial Period and Independence": "A: 殖民时期与独立",
    "B: 1800s": "B: 19世纪",
    "C: Recent American History and Other Important Historical Information": "C: 近代美国历史与其他重要历史信息",
    "SYMBOLS AND HOLIDAYS": "象征与节日",
    "A: Symbols": "A: 象征",
    "B: Holidays": "B: 节日",
}

CHINESE_OVERRIDES = {
    7: {"answers": ["二十七条（27）"]},
    8: {"question": "《独立宣言》有什么重要性？"},
    21: {"answers": ["一百名（100）"]},
    22: {"answers": ["六年（6年）"]},
    23: {
        "question": "您所在州现任的一位联邦参议员是谁？",
        "answers": [
            "答案因州而异。[哥伦比亚特区居民和美国领地居民应回答：华盛顿特区或其所居住领地没有美国参议员。]"
        ]
    },
    24: {"answers": ["四百三十五名（435）"]},
    25: {"answers": ["两年（2年）"]},
    27: {"answers": ["两名（2名）"]},
    29: {
        "answers": [
            "答案因居住选区而异。[美国领地居民可提供该领地无投票权代表或驻地专员的姓名；也可回答该领地在国会中没有有投票权的众议员。]"
        ]
    },
    30: {
        "question": "现任众议院议长的名字是什么？",
        "answers": ["请访问 uscis.gov/citizenship/testupdates 查看现任众议院议长姓名。"],
    },
    38: {
        "question": "现任美国总统的名字是什么？",
        "answers": ["请访问 uscis.gov/citizenship/testupdates 查看现任美国总统姓名。"],
    },
    39: {
        "question": "现任美国副总统的名字是什么？",
        "answers": ["请访问 uscis.gov/citizenship/testupdates 查看现任美国副总统姓名。"],
    },
    57: {
        "answers": ["请访问 uscis.gov/citizenship/testupdates 查看现任美国首席大法官姓名。"]
    },
    61: {
        "answers": [
            "答案因州而异。[哥伦比亚特区居民应回答：华盛顿特区没有州长。]"
        ]
    },
    62: {
        "question": "您所在州的首府是什么？",
        "answers": [
            "答案因州而异。[哥伦比亚特区居民应回答：华盛顿特区不是州，因此没有州首府。美国领地居民应回答其居住领地的首府。]"
        ]
    },
    63: {
        "question": "《美国宪法》中有四项关于谁可以投票的修正案。描述其中一项。",
        "answers": [
            "18岁及以上的公民可以投票。",
            "投票不需要缴纳人头税。",
            "任何公民都可以投票。（女性和男性都可以投票。）",
            "任何种族的男性公民都可以投票。",
        ],
    },
    83: {
        "question": "《联邦党人文集》支持通过美国宪法。说出其中一位作者。"
    },
    88: {
        "answers": [
            "“宪法之父”",
            "美国第四任总统",
            "1812年战争期间的总统",
            "《联邦党人文集》的作者之一",
        ]
    },
    91: {
        "answers": ["1812年战争", "美国与墨西哥战争", "美国内战", "美西战争"]
    },
    118: {
        "answers": [
            "灯泡",
            "汽车（汽车、内燃机）",
            "摩天大楼",
            "飞机",
            "装配线",
            "登月",
            "集成电路（IC）",
        ]
    },
    126: {
        "answers": [
            "元旦",
            "马丁·路德·金纪念日",
            "总统日（华盛顿诞辰）",
            "阵亡将士纪念日",
            "六月节",
            "独立日",
            "劳动节",
            "哥伦布日",
            "退伍军人节",
            "感恩节",
            "圣诞节",
        ]
    },
}

HEADER_TOKENS = [
    "128CivicsQuestionsandAnswers(2025version)",
    "128道公民问题及答案（2025年版）",
    "CivicsQuestionsandAnswers(2025version)道公民问题及答案（年版）",
    "CivicsQuestionsandAnswers(2025version)",
    "道公民问题及答案（年版）",
]

TRAILING_MARKERS = [
    "AMERICANHISTORY",
    "SYMBOLSANDHOLIDAYS",
    "A:ColonialPeriodandIndependence",
    "B:1800s",
    "C:RecentAmericanHistoryandOtherImportantHistoricalInformation",
    "A:Symbols",
    "B:Holidays",
    "A:殖民时期与独立",
    "B:年代",
    "C:近代美国历史与其他重要历史信息",
    "A:象征",
    "B:节日",
    "C:RightsandResponsibilities",
    "C:权利与责任",
]


def normalize_english_text(text: str) -> str:
    return (
        text.replace("Deﬁnes", "Defines")
        .replace("identiﬁes", "identifies")
        .replace("ﬁ", "fi")
    )


def clean_value(text: str) -> str:
    text = text.replace("”", "”").replace("“", "“")
    text = text.replace("《", "《").replace("》", "》")
    text = re.sub(r"\s+", " ", text).strip()
    text = text.replace(" *", " *")
    text = text.replace("？*", "？")
    text = text.replace("*", "").strip()
    return text


def extract_english_questions(path: Path) -> list[dict]:
    text = normalize_english_text(
        "\n".join((page.extract_text() or "") for page in PdfReader(path).pages)
    )
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    items = []
    category = ""
    section = ""
    current = None
    skip_prefixes = (
        "Listed below",
        "These questions",
        "test is",
        "questions.",
        "On the civics test",
        "Although USCIS",
        "65/20 Special Consideration",
        "If you are 65",
        "the civics test in",
        "the 20 civics",
        "60%) correctly",
        "applicants are encouraged",
        "naturalization interview",
    )

    def finish_current() -> None:
        nonlocal current
        if not current:
            return
        question = clean_value(current["question"])
        if question.endswith("*"):
            question = question[:-1].rstrip()
            current["special"] = True
        current["question"] = question
        current["answers"] = [clean_value(answer) for answer in current["answers"] if answer]
        items.append(current)
        current = None

    for line in lines:
        if (
            not line
            or re.fullmatch(r"\d+ of \d+", line)
            or line == "uscis.gov/citizenship"
            or line.startswith("M-1778")
            or line.startswith(skip_prefixes)
        ):
            continue

        if re.fullmatch(r"[A-Z][A-Z ]+", line):
            finish_current()
            category = line
            continue

        if re.match(r"^[A-Z]: ", line):
            finish_current()
            section = line
            continue

        match = re.match(r"^(\d+)\.\s*(.*)$", line)
        if match:
            finish_current()
            current = {
                "id": int(match.group(1)),
                "question": match.group(2),
                "answers": [],
                "special": False,
                "category_en": category,
                "section_en": section,
            }
            continue

        if current is None:
            continue

        if line == "*":
            current["special"] = True
        elif line.startswith("•"):
            current["answers"].append(line[1:].strip())
        elif current["answers"]:
            current["answers"][-1] += line
        else:
            current["question"] += f" {line}"

    finish_current()
    return items


def clean_chinese_stream(path: Path) -> str:
    parts = []
    for page in PdfReader(path).pages:
        lines = []
        for raw_line in (page.extract_text() or "").splitlines():
            line = " ".join(raw_line.split())
            if not line or re.fullmatch(r"\d+", line):
                continue
            lines.append(line)
        parts.append("".join(lines))

    text = normalize_english_text("".join(parts)).replace("年", "年")
    text = re.sub(r"\s+", "", text)
    for token in HEADER_TOKENS:
        text = text.replace(token, "")
    return text


def extract_chinese_questions(path: Path) -> dict[int, dict]:
    text = clean_chinese_stream(path)
    english_starts = []
    seen = set()

    for match in re.finditer(r"(\d+)\.(?=[A-Za-z(])", text):
        item_id = int(match.group(1))
        if 1 <= item_id <= 128 and item_id not in seen:
            english_starts.append((item_id, match.start()))
            seen.add(item_id)

    items: dict[int, dict] = {}
    for index, (item_id, start) in enumerate(english_starts):
        end = english_starts[index + 1][1] if index + 1 < len(english_starts) else len(text)
        segment = text[start:end]
        chinese_start = re.search(r"[\u4e00-\u9fff]", segment)
        if not chinese_start:
            continue

        chinese_segment = segment[chinese_start.start() :]
        for marker in TRAILING_MARKERS:
            chinese_segment = chinese_segment.split(marker, 1)[0]

        chinese_segment = re.sub(r"^[^\u4e00-\u9fff《“”]*", "", chinese_segment)
        parts = [part for part in chinese_segment.split("●") if part]
        question = clean_value(parts[0]) if parts else ""
        answers = [clean_value(answer) for answer in parts[1:]]
        items[item_id] = {"question": question, "answers": answers}

    for item_id, overrides in CHINESE_OVERRIDES.items():
        items.setdefault(item_id, {})
        items[item_id].update(overrides)

    return items


def main() -> None:
    english_items = extract_english_questions(ENGLISH_PDF)
    chinese_items = extract_chinese_questions(CHINESE_PDF)

    if len(english_items) != 128 or len(chinese_items) != 128:
        raise SystemExit(
            f"Unexpected data size: english={len(english_items)}, chinese={len(chinese_items)}"
        )

    merged = []
    for item in english_items:
        chinese = chinese_items[item["id"]]
        answer_translations = chinese["answers"]
        if len(answer_translations) != len(item["answers"]):
            if len(answer_translations) < len(item["answers"]):
                answer_translations = answer_translations + [""] * (
                    len(item["answers"]) - len(answer_translations)
                )
            else:
                answer_translations = answer_translations[: len(item["answers"])]

        merged.append(
            {
                "id": item["id"],
                "special": item["special"],
                "category": {
                    "en": item["category_en"],
                    "zh": SECTION_TRANSLATIONS[item["category_en"]],
                },
                "section": {
                    "en": item["section_en"],
                    "zh": SECTION_TRANSLATIONS[item["section_en"]],
                },
                "question": {
                    "en": item["question"],
                    "zh": clean_value(chinese["question"]),
                },
                "answers": [
                    {"en": answer, "zh": answer_translations[index]}
                    for index, answer in enumerate(item["answers"])
                ],
                "is_dynamic": any(
                    phrase in " ".join(item["answers"])
                    for phrase in ("Visit uscis.gov/citizenship/testupdates", "Answers will vary.")
                ),
            }
        )

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n")
    print(f"Wrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
