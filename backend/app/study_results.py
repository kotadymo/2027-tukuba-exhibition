"""Aggregate only submitted, non-review pairs. Never copy free text into public output."""

import csv
import io
import json

LABELS = ("位置○ 理由○", "位置○ 理由×", "位置× 理由○", "位置× 理由×")


def aggregate(data):
    materials = {m["id"]: m for m in data["materials"]}
    rows = []
    for t in reversed(data["tasks"]):
        if t["simulated"] or t["state"] != "open":
            continue
        answers = [
            a
            for w in data["works"]
            if w["task"] == t["id"]
            for a in w["answers"]
            if not a["review"] and a["choice"] is not None and a["taps"]
        ]
        counts = [0] * 4
        high = 0
        for a in answers:
            wrong = a["choice"] != a["correct"]
            counts[2 * int(not a["taps"][0]["hit"]) + int(wrong)] += 1
            high += int(wrong and a.get("confidence") == "high")
        rows.append(
            [
                len(rows) + 1,
                materials[t["items"][0]]["purpose"],
                len(answers),
                *counts,
                high,
            ]
        )
    return rows


def write_results(z, data, anonymous=False):
    rows = aggregate(data)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "series",
            "purpose",
            "n",
            "both",
            "location_only",
            "reason_only",
            "neither",
            "high_confidence_reason_error",
        ]
    )
    writer.writerows(rows)
    z.writestr("quadrants.csv", out.getvalue().encode("utf-8-sig"))
    height = 60 + len(rows) * 48
    colors = ["#00695c", "#385da5", "#975100", "#a32941"]
    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="{height}" style="font:16px sans-serif;background:white">'
    ]
    for i, label in enumerate(LABELS):
        svg.append(
            f'<text x="{20 + i * 210}" y="26" fill="{colors[i]}">■ {label}</text>'
        )
    for idx, purpose, n, *values in rows:
        y = idx * 48
        svg.append(f'<text x="20" y="{y + 19}">{idx} / {purpose} (n={n})</text>')
        x = 210
        for count, color in zip(values[:4], colors):
            width = 650 * count / max(1, n)
            svg.append(
                f'<rect x="{x}" y="{y}" width="{width}" height="26" fill="{color}"><title>{count}</title></rect>'
            )
            x += width
    z.writestr("quadrants.svg", "".join(svg) + "</svg>")
    if not anonymous:
        tasks = [
            t
            for t in reversed(data["tasks"])
            if not t["simulated"] and t["state"] == "open"
        ]
        z.writestr(
            "conditions.json",
            json.dumps(
                [dict(t, series=i) for i, t in enumerate(tasks, 1)],
                ensure_ascii=False,
                indent=2,
            ),
        )
