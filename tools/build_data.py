#!/usr/bin/env python3
"""Build the portal's starting data from the course folder.

Reads  ~/Desktop/CSIR_NET_LSBT_Course/04_Admin/dashboard_course_data.json
       ~/Desktop/CSIR_NET_LSBT_Course/04_Admin/dashboard_backup/data/course/{progress,tasks}/*.json
Writes supabase/seed.sql   (paste into Supabase SQL Editor once, after schema.sql)
       js/demo-data.js     (preview mode data; no personal data, no answer keys)

Run: python3 tools/build_data.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
COURSE = Path.home() / "Desktop/CSIR_NET_LSBT_Course/04_Admin"
data = json.loads((COURSE / "dashboard_course_data.json").read_text())
backup = COURSE / "dashboard_backup/data/course"

progress = {}
for f in sorted((backup / "progress").glob("*.json")):
    d = json.loads(f.read_text())
    progress[f.stem] = d
tasks = []
for f in sorted((backup / "tasks").glob("*.json")):
    d = json.loads(f.read_text())
    tasks.append(d)


def q(v):
    if v is None or v == "":
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


sections = [dict(sec=s["Sec"], title=s["Title"], csir=s.get("CSIR"), teacher=s.get("Teacher"),
                 classes=s.get("Classes"), class_range=s.get("Range")) for s in data["sections"]]
classes = []
for c in data["classes"]:
    p = progress.get(c["Class"], {})
    classes.append(dict(code=c["Class"], week=c.get("Week"), week_of=c.get("WeekOf"), sec=c.get("Sec"),
                        topic=c["Topic"], csir=None if c.get("CSIR") in (None, "—") else c.get("CSIR"),
                        teacher=c.get("Teacher"), status=p.get("status", "Not started"), status_at=p.get("at")))
calendar = [dict(phase=k["Phase"], start_week=k.get("StartWeek"), end_week=k.get("EndWeek"),
                 from_date=k.get("From"), to_date=k.get("To"), what=k.get("What")) for k in data["calendar"]]
workbook = [dict(ch=w["Ch"], sec=w.get("Sec"), title=w["Title"], csir=w.get("CSIR"),
                 pyq_source=w.get("PYQSource")) for w in data["workbook"]]
not_covered = [dict(csir=n["CSIR"], topic=n["Topic"]) for n in data["notcovered"]]
task_rows = [dict(title=t["title"], owner=t.get("owner"), done=bool(t.get("done")), added_at=t.get("added"),
                  done_at=t.get("added") if t.get("done") else None) for t in tasks]


def inserts(table, rows):
    if not rows:
        return ""
    cols = list(rows[0].keys())
    vals = ",\n".join("(" + ", ".join(q(r[c]) for c in cols) + ")" for r in rows)
    return f"insert into public.{table} ({', '.join(cols)}) values\n{vals};\n\n"


sql = ["-- Starting data for csirnet.ankurx.in (made by tools/build_data.py). Run once, after schema.sql.\n",
       "begin;\n",
       inserts("sections", sections), inserts("classes", classes), inserts("calendar_phases", calendar),
       inserts("workbook", workbook), inserts("not_covered", not_covered), inserts("tasks", task_rows),
       "commit;\n"]
(HERE / "supabase/seed.sql").write_text("".join(sql))

# Preview data. Only files already open to everyone (Drive "anyone with link") get a link.
demo_docs = []
for d in data["documents"]:
    item = d["Item"]
    kind = ("Answer key" if "answer key" in item.lower() else
            "Class handout" if item[:1] == "C" and item[1:3].isdigit() else
            "Syllabus" if "syllabus" in item.lower() and "Official" not in item else
            "Reference" if d.get("Kind") == "Reference" else None)
    if not kind:
        continue
    demo_docs.append(dict(
        id=item, title=item, kind=kind,
        class_code=item[:3] if kind in ("Class handout", "Answer key") else None,
        audience="teachers" if kind == "Answer key" else "students",
        status=d.get("Status"), demo_link=d.get("Drive") if kind != "Answer key" else "",
        file_name=(d.get("Location") or "").split(" / ")[0].split("/")[-1].rsplit(".", 1)[0] + ".pdf"))

demo = dict(sections=sections, classes=classes, calendar_phases=[dict(id=i + 1, **k) for i, k in enumerate(calendar)],
            workbook=[dict(status="Not started", **w) for w in workbook],
            not_covered=[dict(id=i + 1, **n) for i, n in enumerate(not_covered)],
            tasks=[dict(id=i + 1, **t) for i, t in enumerate(task_rows)], documents=demo_docs)
js = "// Preview-mode data, made by tools/build_data.py. Not used once Supabase is connected.\nwindow.DEMO_DATA = " + \
     json.dumps(demo, ensure_ascii=False, indent=1).replace("<", "\\u003c") + ";\n"
(HERE / "js/demo-data.js").write_text(js)
print(f"seed.sql: {len(sections)} sections, {len(classes)} classes, {len(calendar)} phases, "
      f"{len(workbook)} workbook, {len(not_covered)} not covered, {len(task_rows)} tasks")
print(f"demo-data.js: {len(demo_docs)} documents")
